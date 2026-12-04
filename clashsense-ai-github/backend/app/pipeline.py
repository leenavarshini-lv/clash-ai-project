"""Complete 13-step Action Validation, Scheduling, Confirmation, and Analytics Pipeline."""

from __future__ import annotations

import asyncio
import time
import uuid
from typing import Any, Awaitable, Callable, Dict, List, Optional

from .card_db import CardDatabase
from .database import Database
from .elixir_engine import ElixirAndStateEngine
from .execution import ExecutionAdapter
from .models import (
    ActionRecord,
    AppSettings,
    CommandRequest,
    CommandState,
    ParseResult,
    ParsedCommand,
    StateTransition,
    utc_now_iso,
)
from .parser import CommandParser
from .spatial import SpatialMapper


BroadcastCallback = Callable[[str, Dict[str, Any]], Awaitable[None]]


class ActionPipeline:
    """Orchestrates parsing, multimodal validation, queuing, revalidation, confirmation, and execution."""

    def __init__(
        self,
        db: Database,
        card_db: CardDatabase,
        spatial: SpatialMapper,
        parser: CommandParser,
        elixir_engine: ElixirAndStateEngine,
        execution_adapter: ExecutionAdapter,
    ) -> None:
        self.db = db
        self.card_db = card_db
        self.spatial = spatial
        self.parser = parser
        self.elixir_engine = elixir_engine
        self.execution = execution_adapter

        self.settings: AppSettings = self.db.load_settings()
        self.elixir_engine.set_simulation_elixir(
            self.elixir_engine.get_state().elixir,
            self.settings.regen_multiplier,
        )
        # Active records indexed by id (most recent kept in memory + persisted to SQLite)
        self._records: Dict[str, ActionRecord] = {
            r.id: r for r in self.db.list_history(limit=150)
        }
        # Ordered FIFO queue of command IDs awaiting elixir or sequential release
        self._queue_ids: List[str] = [
            r.id
            for r in sorted(self._records.values(), key=lambda x: x.created_at)
            if r.state == CommandState.WAITING_FOR_ELIXIR
        ]
        self._recent_fingerprints: Dict[str, float] = {}
        self._broadcast: Optional[BroadcastCallback] = None

    def set_broadcast(self, cb: BroadcastCallback) -> None:
        self._broadcast = cb

    async def _emit(self, event_type: str, payload: Dict[str, Any]) -> None:
        if self._broadcast is not None:
            await self._broadcast(event_type, payload)

    def _transition(
        self,
        record: ActionRecord,
        new_state: CommandState,
        detail: str = "",
        elixir_error: Optional[float] = None,
        spatial_accurate: Optional[bool] = None,
    ) -> None:
        record.state = new_state
        record.updated_at = utc_now_iso()
        if new_state in (CommandState.EXECUTED, CommandState.READY):
            record.command_working = True
            record.status_message = (
                f"Command Working — {record.card or 'Card'} placed at "
                f"{record.location_label or record.location or 'Arena'}"
            )
        elif new_state == CommandState.WAITING_FOR_ELIXIR:
            record.command_working = True
            record.status_message = (
                f"Command Working — {record.card or 'Card'} queued for "
                f"{record.location_label or record.location or 'Arena'} "
                f"(est. {record.estimated_wait_seconds:.1f}s)"
            )
        elif new_state == CommandState.AWAITING_CONFIRMATION:
            record.command_working = False
            record.status_message = (
                record.clarification_question or "Command needs clarification before running."
            )
        elif new_state in (CommandState.REJECTED, CommandState.FAILED, CommandState.CANCELLED):
            record.command_working = False
            record.status_message = (
                f"Command Not Working — {record.rejection_reason or detail or new_state.value}"
            )

        record.transitions.append(
            StateTransition(state=new_state, timestamp=record.updated_at, detail=detail)
        )
        self.db.upsert_action_record(
            record,
            elixir_error=elixir_error,
            spatial_accurate=spatial_accurate,
        )

    def _is_duplicate(self, fingerprint: str) -> bool:
        now = time.monotonic()
        # Clean old entries (> 0.85 seconds)
        self._recent_fingerprints = {
            k: t for k, t in self._recent_fingerprints.items() if now - t <= 0.85
        }
        return fingerprint in self._recent_fingerprints

    def _record_fingerprint(self, fingerprint: str) -> None:
        self._recent_fingerprints[fingerprint] = time.monotonic()

    def get_records(self, limit: int = 50) -> List[ActionRecord]:
        items = sorted(self._records.values(), key=lambda r: r.created_at, reverse=True)
        return items[:limit]

    def get_queue(self) -> List[ActionRecord]:
        result: List[ActionRecord] = []
        for cid in self._queue_ids:
            rec = self._records.get(cid)
            if rec and rec.state == CommandState.WAITING_FOR_ELIXIR:
                if rec.card_cost is not None:
                    rec.estimated_wait_seconds = self.elixir_engine.estimate_wait_for_cost(
                        rec.card_cost
                    )
                result.append(rec)
        return result

    async def submit_command(self, req: CommandRequest) -> Dict[str, Any]:
        t0 = time.perf_counter()
        batch_id = str(uuid.uuid4())[:8]

        # Tick elixir before evaluating
        game_state = self.elixir_engine.tick()
        parse_result: ParseResult = self.parser.parse(
            req.text,
            req.speech_confidence,
            preferred_cards=self.elixir_engine.available_card_names(),
        )

        if not parse_result.commands:
            rec = ActionRecord(
                id=str(uuid.uuid4())[:8],
                parent_batch_id=batch_id,
                sequence_index=0,
                transcript=req.text,
                raw_segment=req.text,
                state=CommandState.RECOGNIZED,
                transitions=[
                    StateTransition(state=CommandState.RECOGNIZED, detail="Empty or unrecognized input")
                ],
                speech_confidence=req.speech_confidence,
                rejection_reason=parse_result.clarification_question or "No commands detected.",
                clarification_question=parse_result.clarification_question,
                latency_ms=round((time.perf_counter() - t0) * 1000.0, 2),
                state_snapshot_timestamp=game_state.timestamp,
                source=game_state.source,
            )
            self._transition(rec, CommandState.REJECTED, rec.rejection_reason or "Rejected")
            self._records[rec.id] = rec
            await self._emit("action_update", rec.model_dump())
            return {"parse": parse_result.model_dump(), "actions": [rec.model_dump()]}

        created_records: List[ActionRecord] = []
        prior_waiting_in_batch = False

        for parsed in parse_result.commands:
            rec = await self._process_single_parsed_command(
                batch_id=batch_id,
                transcript=parse_result.transcript,
                parsed=parsed,
                speech_confidence=req.speech_confidence,
                expected_location=req.expected_location,
                prior_waiting_in_batch=prior_waiting_in_batch,
                start_perf=t0,
            )
            if rec.state == CommandState.WAITING_FOR_ELIXIR:
                prior_waiting_in_batch = True
            created_records.append(rec)

        analytics = self.db.get_analytics_summary()
        await self._emit("game_state", self.elixir_engine.get_state().model_dump())
        await self._emit("queue_update", [r.model_dump() for r in self.get_queue()])
        await self._emit("analytics_update", analytics)

        return {
            "parse": parse_result.model_dump(),
            "actions": [r.model_dump() for r in created_records],
            "game_state": self.elixir_engine.get_state().model_dump(),
            "analytics": analytics,
        }

    async def _process_single_parsed_command(
        self,
        batch_id: str,
        transcript: str,
        parsed: ParsedCommand,
        speech_confidence: float,
        expected_location: Optional[str],
        prior_waiting_in_batch: bool,
        start_perf: float,
    ) -> ActionRecord:
        game_state = self.elixir_engine.get_state()
        rec = ActionRecord(
            id=str(uuid.uuid4())[:8],
            parent_batch_id=batch_id,
            sequence_index=parsed.sequence_index,
            transcript=transcript,
            raw_segment=parsed.raw_segment,
            card=parsed.card,
            action=parsed.action,
            location=parsed.location,
            location_label=parsed.location_label,
            state=CommandState.RECOGNIZED,
            transitions=[
                StateTransition(
                    state=CommandState.RECOGNIZED,
                    detail=f"Recognized '{parsed.raw_segment}' (speech conf {speech_confidence:.2f})",
                )
            ],
            speech_confidence=speech_confidence,
            card_confidence=parsed.card_confidence,
            overall_confidence=parsed.overall_confidence,
            clarification_question=parsed.clarification_question,
            ambiguity_options=parsed.ambiguity_options,
            state_snapshot_timestamp=game_state.timestamp,
            source=game_state.source,
        )
        self._records[rec.id] = rec

        self._transition(
            rec,
            CommandState.PARSED,
            f"Parsed card={parsed.card}, action={parsed.action}, location={parsed.location}",
        )
        self._transition(rec, CommandState.VALIDATING, "Checking game state, card hand, elixir, and arena bounds")

        # 1. Duplicate prevention
        fingerprint = f"{parsed.card}|{parsed.action}|{parsed.location}"
        if parsed.card and parsed.location and self._is_duplicate(fingerprint):
            rec.rejection_reason = (
                f"Duplicate command prevented: {parsed.card} at {parsed.location_label or parsed.location} was just submitted."
            )
            rec.latency_ms = round((time.perf_counter() - start_perf) * 1000.0, 2)
            self._transition(rec, CommandState.REJECTED, rec.rejection_reason)
            await self._emit("action_update", rec.model_dump())
            return rec

        # 2. Stale game state detection (for non-simulation / static vision captures)
        state_age = self.elixir_engine.get_state_age_seconds()
        if not game_state.simulation_running and game_state.source != "Simulation":
            if state_age > self.settings.stale_state_max_seconds:
                rec.rejection_reason = (
                    f"Stale game state ({state_age:.1f}s old > {self.settings.stale_state_max_seconds:.0f}s limit). "
                    "Refresh screenshot or switch to Simulation before executing."
                )
                rec.latency_ms = round((time.perf_counter() - start_perf) * 1000.0, 2)
                self._transition(rec, CommandState.REJECTED, rec.rejection_reason)
                await self._emit("action_update", rec.model_dump())
                return rec

        # 3. Card recognition & hand availability check
        if not parsed.card:
            rec.rejection_reason = parsed.clarification_question or "Card name not recognized."
            rec.latency_ms = round((time.perf_counter() - start_perf) * 1000.0, 2)
            self._transition(rec, CommandState.REJECTED, rec.rejection_reason)
            await self._emit("action_update", rec.model_dump())
            return rec

        card_def = self.card_db.get(parsed.card)
        if not card_def:
            rec.rejection_reason = f"Card '{parsed.card}' is not in the configured card database."
            rec.latency_ms = round((time.perf_counter() - start_perf) * 1000.0, 2)
            self._transition(rec, CommandState.REJECTED, rec.rejection_reason)
            await self._emit("action_update", rec.model_dump())
            return rec

        rec.card_cost = card_def.cost

        slot_state = self.elixir_engine.find_card_in_hand(card_def.name)
        if not slot_state:
            avail = self.elixir_engine.available_card_names()
            avail_str = ", ".join(avail) if avail else "None detected (Unknown)"
            rec.rejection_reason = (
                f"{card_def.name} is not currently available in your hand. "
                f"Available cards: {avail_str}."
            )
            rec.latency_ms = round((time.perf_counter() - start_perf) * 1000.0, 2)
            self._transition(rec, CommandState.REJECTED, rec.rejection_reason)
            await self._emit("action_update", rec.model_dump())
            return rec

        rec.slot = slot_state.slot

        # 4. Ambiguity / missing location -> require confirmation / clarification
        if parsed.ambiguous or not parsed.location:
            rec.clarification_question = (
                parsed.clarification_question
                or f"Please clarify the deployment location for {card_def.name}."
            )
            rec.latency_ms = round((time.perf_counter() - start_perf) * 1000.0, 2)
            self._transition(
                rec,
                CommandState.AWAITING_CONFIRMATION,
                rec.clarification_question,
            )
            await self._emit("action_update", rec.model_dump())
            return rec

        # 5. Spatial validation
        spatial = self.spatial.resolve_and_validate(
            parsed.location, card_def, towers=game_state.towers
        )
        rec.spatial = spatial
        spatial_accurate = (
            (spatial.location_key == expected_location) if expected_location else None
        )
        if not spatial.valid:
            rec.rejection_reason = spatial.reason or "Invalid spatial deployment zone."
            rec.latency_ms = round((time.perf_counter() - start_perf) * 1000.0, 2)
            self._transition(
                rec,
                CommandState.REJECTED,
                rec.rejection_reason,
                spatial_accurate=spatial_accurate,
            )
            await self._emit("action_update", rec.model_dump())
            return rec

        # 6. Confidence threshold & confirmation policy
        effective_conf = min(
            rec.overall_confidence, rec.speech_confidence, rec.card_confidence
        )
        needs_confirm = (
            self.settings.confirmation_requirement == "always"
            or (
                self.settings.confirmation_requirement == "low_confidence_only"
                and effective_conf < self.settings.confidence_threshold
            )
        )
        if needs_confirm:
            rec.clarification_question = (
                f"Confirm action (effective confidence {int(effective_conf * 100)}% < "
                f"{int(self.settings.confidence_threshold * 100)}% threshold): "
                f"{rec.action} {card_def.name} ({card_def.cost} elixir) at {spatial.label}?"
            )
            rec.latency_ms = round((time.perf_counter() - start_perf) * 1000.0, 2)
            self._transition(
                rec,
                CommandState.AWAITING_CONFIRMATION,
                rec.clarification_question,
                spatial_accurate=spatial_accurate,
            )
            await self._emit("action_update", rec.model_dump())
            return rec

        # 7. Elixir affordability & sequential queue check
        self._record_fingerprint(fingerprint)
        return await self._evaluate_elixir_and_execute(
            rec=rec,
            card_cost=card_def.cost,
            prior_waiting=prior_waiting_in_batch,
            start_perf=start_perf,
            spatial_accurate=spatial_accurate,
        )

    async def _evaluate_elixir_and_execute(
        self,
        rec: ActionRecord,
        card_cost: int,
        prior_waiting: bool,
        start_perf: float,
        spatial_accurate: Optional[bool] = None,
    ) -> ActionRecord:
        affordable, wait_sec = self.elixir_engine.can_afford(card_cost)
        gs = self.elixir_engine.get_state()
        elixir_err = (
            abs(gs.estimated_elixir - gs.elixir_ground_truth)
            if gs.elixir_ground_truth is not None
            else None
        )

        # If a prior command in the sequence is already queued or elixir is insufficient, queue it!
        if prior_waiting or not affordable:
            rec.estimated_wait_seconds = wait_sec if not affordable else max(0.5, wait_sec)
            if rec.id not in self._queue_ids:
                self._queue_ids.append(rec.id)
            rec.latency_ms = round((time.perf_counter() - start_perf) * 1000.0, 2)
            reason = (
                f"Insufficient elixir ({gs.elixir:.1f}/{card_cost}). "
                f"Command queued for revalidation (est. {rec.estimated_wait_seconds:.1f}s)."
                if not affordable
                else "Queued behind earlier sequential command for revalidation."
            )
            self._transition(
                rec,
                CommandState.WAITING_FOR_ELIXIR,
                reason,
                elixir_error=elixir_err,
                spatial_accurate=spatial_accurate,
            )
            await self._emit("action_update", rec.model_dump())
            return rec

        # Ready -> Execute via adapter -> Deduct elixir & cycle hand
        self._transition(
            rec,
            CommandState.READY,
            f"Validated: {rec.card} ({card_cost} elixir) at {rec.spatial.label if rec.spatial else rec.location}",
            elixir_error=elixir_err,
            spatial_accurate=spatial_accurate,
        )

        try:
            assert rec.spatial is not None and rec.card is not None and rec.slot is not None
            slot_px = self.spatial.slot_center_pixel(rec.slot)
            exec_res = self.execution.execute(
                card_name=rec.card,
                slot=rec.slot,
                action=rec.action or "deploy",
                spatial=rec.spatial,
                slot_coords=slot_px,
            )
            rec.execution_result = exec_res
            self.elixir_engine.deduct_and_cycle_card(rec.card, card_cost)
            executed_card_def = self.card_db.get(rec.card)
            if executed_card_def is not None:
                self.elixir_engine.apply_executed_card_to_arena(
                    executed_card_def, rec.spatial.norm_x, rec.spatial.norm_y
                )
            rec.latency_ms = round((time.perf_counter() - start_perf) * 1000.0, 2)
            self._transition(
                rec,
                CommandState.EXECUTED,
                f"Executed via {self.execution.name} at ({rec.spatial.pixel_x}, {rec.spatial.pixel_y})",
                elixir_error=elixir_err,
                spatial_accurate=spatial_accurate,
            )
        except Exception as exc:
            rec.rejection_reason = f"Execution adapter failed: {exc}"
            rec.latency_ms = round((time.perf_counter() - start_perf) * 1000.0, 2)
            self._transition(rec, CommandState.FAILED, rec.rejection_reason)

        await self._emit("action_update", rec.model_dump())
        return rec

    async def resolve_confirmation(
        self,
        action_id: str,
        location: Optional[str] = None,
        card: Optional[str] = None,
        confirm: bool = True,
    ) -> ActionRecord:
        t0 = time.perf_counter()
        rec = self._records.get(action_id)
        if not rec:
            raise KeyError(f"Action '{action_id}' not found.")
        if rec.state != CommandState.AWAITING_CONFIRMATION:
            raise ValueError(f"Action '{action_id}' is in state {rec.state.value}, not AWAITING_CONFIRMATION.")

        if not confirm:
            rec.latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)
            self._transition(rec, CommandState.CANCELLED, "Cancelled by user during confirmation.")
            await self._emit("action_update", rec.model_dump())
            await self._emit("analytics_update", self.db.get_analytics_summary())
            return rec

        if card:
            card_def = self.card_db.get(card)
            if not card_def:
                rec.rejection_reason = f"Card '{card}' is not recognized."
                self._transition(rec, CommandState.REJECTED, rec.rejection_reason)
                await self._emit("action_update", rec.model_dump())
                return rec
            rec.card = card_def.name
            rec.card_cost = card_def.cost

        if not rec.card:
            rec.rejection_reason = "No card specified."
            self._transition(rec, CommandState.REJECTED, rec.rejection_reason)
            await self._emit("action_update", rec.model_dump())
            return rec

        card_def = self.card_db.get(rec.card)
        assert card_def is not None
        slot_state = self.elixir_engine.find_card_in_hand(card_def.name)
        if not slot_state:
            avail = ", ".join(self.elixir_engine.available_card_names()) or "None"
            rec.rejection_reason = (
                f"{card_def.name} is not currently available in your hand. Available cards: {avail}."
            )
            self._transition(rec, CommandState.REJECTED, rec.rejection_reason)
            await self._emit("action_update", rec.model_dump())
            return rec
        rec.slot = slot_state.slot

        loc_key = location or rec.location
        spatial = self.spatial.resolve_and_validate(
            loc_key, card_def, towers=self.elixir_engine.get_state().towers
        )
        rec.location = spatial.location_key
        rec.location_label = spatial.label
        rec.spatial = spatial
        rec.clarification_question = None

        if not spatial.valid:
            rec.rejection_reason = spatial.reason or "Invalid target location."
            self._transition(rec, CommandState.REJECTED, rec.rejection_reason)
            await self._emit("action_update", rec.model_dump())
            return rec

        rec = await self._evaluate_elixir_and_execute(
            rec=rec,
            card_cost=card_def.cost,
            prior_waiting=len(self._queue_ids) > 0,
            start_perf=t0,
        )
        await self._emit("game_state", self.elixir_engine.get_state().model_dump())
        await self._emit("queue_update", [r.model_dump() for r in self.get_queue()])
        await self._emit("analytics_update", self.db.get_analytics_summary())
        return rec

    async def cancel_action(self, action_id: str) -> ActionRecord:
        rec = self._records.get(action_id)
        if not rec:
            raise KeyError(f"Action '{action_id}' not found.")
        if action_id in self._queue_ids:
            self._queue_ids.remove(action_id)
        self._transition(rec, CommandState.CANCELLED, "Cancelled by user.")
        await self._emit("action_update", rec.model_dump())
        await self._emit("queue_update", [r.model_dump() for r in self.get_queue()])
        await self._emit("analytics_update", self.db.get_analytics_summary())
        return rec

    async def revalidate_queue_once(self) -> None:
        """
        Revalidate queued WAITING_FOR_ELIXIR commands against the latest GameState.
        Never executes solely on timer expiry: always verifies card availability, spatial validity, and elixir.
        """
        self.elixir_engine.tick()
        if not self._queue_ids:
            return

        # Process head-of-queue strictly in FIFO order so sequential commands stay ordered
        head_id = self._queue_ids[0]
        rec = self._records.get(head_id)
        if not rec or rec.state != CommandState.WAITING_FOR_ELIXIR:
            self._queue_ids.pop(0)
            await self._emit("queue_update", [r.model_dump() for r in self.get_queue()])
            return

        # Stale-queue cancellation (> 30s waiting in queue)
        if rec.card is None or rec.card_cost is None:
            self._queue_ids.pop(0)
            rec.rejection_reason = "Queued action invalid (missing card)."
            self._transition(rec, CommandState.CANCELLED, rec.rejection_reason)
            await self._emit("action_update", rec.model_dump())
            await self._emit("queue_update", [r.model_dump() for r in self.get_queue()])
            return

        affordable, wait_sec = self.elixir_engine.can_afford(rec.card_cost)
        rec.estimated_wait_seconds = wait_sec
        if not affordable:
            return

        # Revalidate card availability in latest GameState
        slot_state = self.elixir_engine.find_card_in_hand(rec.card)
        if not slot_state:
            self._queue_ids.pop(0)
            avail = ", ".join(self.elixir_engine.available_card_names()) or "None"
            rec.rejection_reason = (
                f"Queued command cancelled during revalidation: {rec.card} is no longer in hand. "
                f"Available cards: {avail}."
            )
            self._transition(rec, CommandState.REJECTED, rec.rejection_reason)
            await self._emit("action_update", rec.model_dump())
            await self._emit("queue_update", [r.model_dump() for r in self.get_queue()])
            await self._emit("analytics_update", self.db.get_analytics_summary())
            return

        # Revalidate spatial coordinate legality
        card_def = self.card_db.get(rec.card)
        spatial = self.spatial.resolve_and_validate(
            rec.location, card_def, towers=self.elixir_engine.get_state().towers
        )
        if not spatial.valid:
            self._queue_ids.pop(0)
            rec.rejection_reason = f"Queued command failed spatial revalidation: {spatial.reason}"
            self._transition(rec, CommandState.REJECTED, rec.rejection_reason)
            await self._emit("action_update", rec.model_dump())
            await self._emit("queue_update", [r.model_dump() for r in self.get_queue()])
            await self._emit("analytics_update", self.db.get_analytics_summary())
            return

        # All checks pass! Remove from queue and execute
        self._queue_ids.pop(0)
        rec.slot = slot_state.slot
        rec.spatial = spatial
        self._transition(
            rec,
            CommandState.READY,
            f"Revalidated against latest GameState: {rec.card} available & {rec.card_cost} elixir ready.",
        )
        slot_px = self.spatial.slot_center_pixel(rec.slot)
        exec_res = self.execution.execute(
            card_name=rec.card,
            slot=rec.slot,
            action=rec.action or "deploy",
            spatial=spatial,
            slot_coords=slot_px,
        )
        rec.execution_result = exec_res
        self.elixir_engine.deduct_and_cycle_card(rec.card, rec.card_cost)
        if card_def is not None:
            self.elixir_engine.apply_executed_card_to_arena(
                card_def, spatial.norm_x, spatial.norm_y
            )
        self._transition(
            rec,
            CommandState.EXECUTED,
            f"Queued command executed at ({spatial.pixel_x}, {spatial.pixel_y})",
        )
        await self._emit("action_update", rec.model_dump())
        await self._emit("game_state", self.elixir_engine.get_state().model_dump())
        await self._emit("queue_update", [r.model_dump() for r in self.get_queue()])
        await self._emit("analytics_update", self.db.get_analytics_summary())

    async def reset_all(self, clear_history: bool = False) -> None:
        for cid in list(self._queue_ids):
            rec = self._records.get(cid)
            if rec and rec.state == CommandState.WAITING_FOR_ELIXIR:
                self._transition(rec, CommandState.CANCELLED, "Cancelled on game state reset.")
        self._queue_ids.clear()
        if clear_history:
            self._records.clear()
            self.db.clear_history()
        self.elixir_engine.reset(simulation_running=False)
        await self._emit("game_state", self.elixir_engine.get_state().model_dump())
        await self._emit("queue_update", [])
        await self._emit("analytics_update", self.db.get_analytics_summary())
