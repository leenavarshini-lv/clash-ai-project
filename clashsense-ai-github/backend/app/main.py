"""FastAPI + WebSocket entrypoint for ClashSense AI."""

from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Dict, List, Optional, Set

from fastapi import FastAPI, File, Form, HTTPException, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from .card_db import CardDatabase
from .database import Database
from .elixir_engine import ElixirAndStateEngine
from .execution import ExecutionAdapterManager
from .models import (
    AppSettings,
    ClarificationResolutionRequest,
    CommandRequest,
    CustomLocationInput,
    InputSource,
    SimulationElixirUpdate,
    SimulationHandUpdate,
    TowerUpdateRequest,
    VoiceAliasInput,
)
from .parser import CommandParser
from .pipeline import ActionPipeline
from .scenarios import get_scenario, list_scenarios
from .spatial import SpatialMapper
from .speech import SpeechEngine
from .vision import VisionPipeline

BASE_DIR = Path(__file__).resolve().parent.parent
DB_PATH = BASE_DIR / "clashsense.db"
TEMPLATES_DIR = BASE_DIR / "templates"


class ConnectionManager:
    def __init__(self) -> None:
        self.active: Set[WebSocket] = set()

    async def connect(self, ws: WebSocket) -> None:
        await ws.accept()
        self.active.add(ws)

    def disconnect(self, ws: WebSocket) -> None:
        self.active.discard(ws)

    async def broadcast(self, event_type: str, payload: Dict[str, Any] | List[Any]) -> None:
        if not self.active:
            return
        message = {"type": event_type, "payload": payload}
        dead: List[WebSocket] = []
        for ws in list(self.active):
            try:
                await ws.send_json(message)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.active.discard(ws)


class CalibrationUpdateBody(BaseModel):
    screen_width: Optional[int] = None
    screen_height: Optional[int] = None
    calibrated: Optional[bool] = None
    calibration_mode: Optional[str] = None
    arena_bounds: Optional[Dict[str, float]] = None


class SpatialPreviewBody(BaseModel):
    location: str
    card_name: Optional[str] = None


class TestFrameBody(BaseModel):
    register_templates: bool = True
    cards: Optional[List[str]] = None
    elixir: Optional[float] = None


class ExecutionModeBody(BaseModel):
    mode: str


class ClashSenseRuntime:
    def __init__(self, db_path: Path = DB_PATH, templates_dir: Path = TEMPLATES_DIR) -> None:
        self.db = Database(db_path)
        aliases = self.db.load_aliases()
        self.card_db = CardDatabase(custom_aliases=aliases)
        saved_cal = self.db.load_calibration()
        self.spatial = SpatialMapper(calibration=saved_cal)
        self.parser = CommandParser(self.card_db, self.spatial)
        self.elixir_engine = ElixirAndStateEngine(self.card_db)
        self.execution = ExecutionAdapterManager()
        self.vision = VisionPipeline(templates_dir=templates_dir, card_db=self.card_db)
        self.speech = SpeechEngine()
        self.pipeline = ActionPipeline(
            db=self.db,
            card_db=self.card_db,
            spatial=self.spatial,
            parser=self.parser,
            elixir_engine=self.elixir_engine,
            execution_adapter=self.execution,
        )
        self.ws_manager = ConnectionManager()
        self.pipeline.set_broadcast(self.ws_manager.broadcast)
        self.last_vision_result: Optional[Dict[str, Any]] = None
        self.speech.set_preferred_model(self.pipeline.settings.speech_model)


def create_app(db_path: Path = DB_PATH, templates_dir: Path = TEMPLATES_DIR) -> FastAPI:
    runtime = ClashSenseRuntime(db_path=db_path, templates_dir=templates_dir)

    async def scheduler_loop() -> None:
        tick_counter = 0
        while True:
            try:
                # 20 Hz fixed-rate RTS game loop tick (50ms)
                await asyncio.sleep(0.05)
                tick_counter += 1
                await runtime.pipeline.revalidate_queue_once()
                if runtime.elixir_engine.get_state().simulation_running and tick_counter % 2 == 0:
                    await runtime.ws_manager.broadcast(
                        "game_state", runtime.elixir_engine.get_state().model_dump()
                    )
                    queue = [r.model_dump() for r in runtime.pipeline.get_queue()]
                    await runtime.ws_manager.broadcast("queue_update", queue)
            except asyncio.CancelledError:
                break
            except Exception:
                await asyncio.sleep(0.5)

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        task = asyncio.create_task(scheduler_loop())
        try:
            yield
        finally:
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass

    app = FastAPI(title="ClashSense AI API", version="1.0.0", lifespan=lifespan)
    app.state.runtime = runtime

    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.get("/api/health")
    async def health() -> Dict[str, Any]:
        gs = runtime.elixir_engine.get_state()
        return {
            "status": "ok",
            "ai_engine": "ready",
            "operating_mode": gs.source,
            "simulation_running": gs.simulation_running,
            "speech": runtime.speech.get_status(),
            "vision": {
                "opencv_ready": True,
                "calibrated": runtime.spatial.calibration.calibrated,
                "registered_templates": runtime.vision.list_templates(),
                "last_source": runtime.last_vision_result["source"]
                if runtime.last_vision_result
                else gs.source,
            },
            "execution_adapter": runtime.execution.status(),
        }

    @app.get("/api/state")
    async def get_full_state() -> Dict[str, Any]:
        gs = runtime.elixir_engine.tick()
        return {
            "game_state": gs.model_dump(),
            "settings": runtime.pipeline.settings.model_dump(),
            "calibration": runtime.spatial.calibration.model_dump(),
            "queue": [r.model_dump() for r in runtime.pipeline.get_queue()],
            "history": [r.model_dump() for r in runtime.pipeline.get_records(limit=50)],
            "analytics": runtime.db.get_analytics_summary(),
            "cards_catalog": [c.model_dump() for c in runtime.card_db.list_cards()],
            "aliases": runtime.card_db.get_aliases(),
            "speech": runtime.speech.get_status(),
            "execution_adapter": runtime.execution.status(),
            "templates": runtime.vision.list_templates(),
            "last_vision": runtime.last_vision_result,
            "scenarios": [s.model_dump() for s in list_scenarios()],
        }

    @app.get("/api/scenarios")
    async def get_scenarios() -> Dict[str, Any]:
        return {"scenarios": [s.model_dump() for s in list_scenarios()]}

    @app.post("/api/scenarios/{scenario_id}/load")
    async def load_scenario(
        scenario_id: str,
        start_simulation: bool = True,
        auto_run: bool = False,
    ) -> Dict[str, Any]:
        try:
            scenario = get_scenario(scenario_id)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

        await runtime.pipeline.reset_all(clear_history=False)
        runtime.elixir_engine.set_simulation_hand(scenario.hand)
        runtime.elixir_engine.set_simulation_elixir(
            scenario.elixir, scenario.regen_multiplier
        )
        runtime.elixir_engine.set_units(scenario.units)
        runtime.pipeline.settings.regen_multiplier = scenario.regen_multiplier
        runtime.db.save_settings(runtime.pipeline.settings)
        if start_simulation:
            runtime.elixir_engine.set_simulation_running(True)

        await runtime.ws_manager.broadcast(
            "game_state", runtime.elixir_engine.get_state().model_dump()
        )

        command_result = None
        if auto_run:
            command_result = await runtime.pipeline.submit_command(
                CommandRequest(text=scenario.suggested_command, speech_confidence=0.96)
            )

        return {
            "scenario": scenario.model_dump(),
            "game_state": runtime.elixir_engine.get_state().model_dump(),
            "command_result": command_result,
        }

    @app.post("/api/simulation/start")
    async def start_simulation() -> Dict[str, Any]:
        gs = runtime.elixir_engine.set_simulation_running(True)
        await runtime.ws_manager.broadcast("game_state", gs.model_dump())
        return {"game_state": gs.model_dump()}

    @app.post("/api/match/start")
    async def start_live_match() -> Dict[str, Any]:
        gs = runtime.elixir_engine.start_live_match()
        await runtime.ws_manager.broadcast("game_state", gs.model_dump())
        return {"game_state": gs.model_dump()}

    @app.post("/api/match/resume")
    async def resume_live_match() -> Dict[str, Any]:
        gs = runtime.elixir_engine.resume_simulation_mode()
        await runtime.ws_manager.broadcast("game_state", gs.model_dump())
        return {"game_state": gs.model_dump()}

    @app.post("/api/simulation/stop")
    async def stop_simulation() -> Dict[str, Any]:
        gs = runtime.elixir_engine.set_simulation_running(False)
        await runtime.ws_manager.broadcast("game_state", gs.model_dump())
        return {"game_state": gs.model_dump()}

    @app.post("/api/simulation/reset")
    async def reset_simulation(clear_history: bool = False) -> Dict[str, Any]:
        await runtime.pipeline.reset_all(clear_history=clear_history)
        return {
            "game_state": runtime.elixir_engine.get_state().model_dump(),
            "queue": [],
            "analytics": runtime.db.get_analytics_summary(),
        }

    @app.post("/api/simulation/hand")
    async def update_simulation_hand(body: SimulationHandUpdate) -> Dict[str, Any]:
        gs = runtime.elixir_engine.set_simulation_hand(body.slots)
        await runtime.ws_manager.broadcast("game_state", gs.model_dump())
        return {"game_state": gs.model_dump()}

    @app.post("/api/simulation/elixir")
    async def update_simulation_elixir(body: SimulationElixirUpdate) -> Dict[str, Any]:
        gs = runtime.elixir_engine.set_simulation_elixir(body.elixir, body.regen_multiplier)
        if body.regen_multiplier is not None:
            runtime.pipeline.settings.regen_multiplier = body.regen_multiplier
            runtime.db.save_settings(runtime.pipeline.settings)
        await runtime.pipeline.revalidate_queue_once()
        await runtime.ws_manager.broadcast("game_state", runtime.elixir_engine.get_state().model_dump())
        await runtime.ws_manager.broadcast(
            "queue_update", [r.model_dump() for r in runtime.pipeline.get_queue()]
        )
        return {"game_state": runtime.elixir_engine.get_state().model_dump()}

    @app.post("/api/simulation/towers")
    async def update_simulation_towers(body: TowerUpdateRequest) -> Dict[str, Any]:
        gs = runtime.elixir_engine.set_towers(
            enemy_left_broken=body.enemy_left_broken,
            enemy_right_broken=body.enemy_right_broken,
            enemy_king_broken=body.enemy_king_broken,
        )
        await runtime.pipeline.revalidate_queue_once()
        await runtime.ws_manager.broadcast("game_state", gs.model_dump())
        return {"game_state": runtime.elixir_engine.get_state().model_dump()}

    @app.post("/api/commands")
    async def submit_command(body: CommandRequest) -> Dict[str, Any]:
        return await runtime.pipeline.submit_command(body)

    @app.get("/api/commands")
    async def list_commands(limit: int = 50) -> Dict[str, Any]:
        return {
            "history": [r.model_dump() for r in runtime.pipeline.get_records(limit=limit)],
            "queue": [r.model_dump() for r in runtime.pipeline.get_queue()],
        }

    @app.post("/api/commands/{action_id}/resolve")
    async def resolve_command(
        action_id: str, body: ClarificationResolutionRequest
    ) -> Dict[str, Any]:
        try:
            rec = await runtime.pipeline.resolve_confirmation(
                action_id=action_id,
                location=body.location,
                card=body.card,
                confirm=body.confirm,
            )
            return {"action": rec.model_dump(), "game_state": runtime.elixir_engine.get_state().model_dump()}
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.post("/api/commands/{action_id}/cancel")
    async def cancel_command(action_id: str) -> Dict[str, Any]:
        try:
            rec = await runtime.pipeline.cancel_action(action_id)
            return {"action": rec.model_dump()}
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @app.post("/api/vision/analyze")
    async def analyze_screenshot(
        file: UploadFile = File(...),
        source_mode: str = Form("uploaded"),
    ) -> Dict[str, Any]:
        raw = await file.read()
        source = (
            InputSource.LIVE_DETECTION
            if source_mode == "live"
            else InputSource.UPLOADED_SCREENSHOT
        )
        try:
            analysis, card_states = runtime.vision.analyze_image(
                raw, runtime.spatial.calibration, source=source
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        gs = runtime.elixir_engine.apply_vision_state(
            source=analysis.source,
            elixir_estimate=analysis.elixir_estimate,
            slots=card_states,
            calibrated=analysis.calibrated,
            screen_width=analysis.image_width,
            screen_height=analysis.image_height,
        )
        runtime.spatial.update_calibration(
            screen_width=analysis.image_width,
            screen_height=analysis.image_height,
        )
        runtime.last_vision_result = analysis.model_dump()
        await runtime.ws_manager.broadcast("vision_update", runtime.last_vision_result)
        await runtime.ws_manager.broadcast("game_state", gs.model_dump())
        return {"vision": runtime.last_vision_result, "game_state": gs.model_dump()}

    @app.post("/api/vision/test-frame")
    async def analyze_synthetic_test_frame(body: TestFrameBody) -> Dict[str, Any]:
        gs = runtime.elixir_engine.get_state()
        cards = body.cards or [s.name for s in gs.cards]
        elixir = body.elixir if body.elixir is not None else gs.elixir
        frame_bytes = runtime.vision.render_synthetic_test_frame(
            calibration=runtime.spatial.calibration,
            card_names=cards,
            elixir=elixir,
            register_test_templates=body.register_templates,
        )
        analysis, card_states = runtime.vision.analyze_image(
            frame_bytes,
            runtime.spatial.calibration,
            source=InputSource.UPLOADED_SCREENSHOT,
        )
        analysis.notes.insert(
            0,
            "Processed calibrated synthetic test screenshot through OpenCV ROI, HSV elixir, and template-matching pipeline.",
        )
        new_gs = runtime.elixir_engine.apply_vision_state(
            source=analysis.source,
            elixir_estimate=analysis.elixir_estimate,
            slots=card_states,
            calibrated=analysis.calibrated,
            screen_width=analysis.image_width,
            screen_height=analysis.image_height,
        )
        runtime.last_vision_result = analysis.model_dump()
        await runtime.ws_manager.broadcast("vision_update", runtime.last_vision_result)
        await runtime.ws_manager.broadcast("game_state", new_gs.model_dump())
        return {
            "vision": runtime.last_vision_result,
            "game_state": new_gs.model_dump(),
            "templates": runtime.vision.list_templates(),
        }

    @app.post("/api/vision/register-template")
    async def register_template(
        file: UploadFile = File(...),
        slot: int = Form(...),
        card_name: str = Form(...),
    ) -> Dict[str, Any]:
        raw = await file.read()
        try:
            res = runtime.vision.register_template_from_slot(
                raw, slot_index=slot, card_name=card_name, calibration=runtime.spatial.calibration
            )
            return {**res, "templates": runtime.vision.list_templates()}
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.get("/api/vision/templates")
    async def list_templates() -> Dict[str, Any]:
        return {"templates": runtime.vision.list_templates()}

    @app.post("/api/vision/adb-capture")
    async def adb_capture_frame() -> Dict[str, Any]:
        try:
            raw = runtime.execution.adb.capture_screenshot()
            analysis, card_states = runtime.vision.analyze_image(
                raw, runtime.spatial.calibration, source=InputSource.LIVE_DETECTION
            )
        except Exception as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        gs = runtime.elixir_engine.apply_vision_state(
            source=analysis.source,
            elixir_estimate=analysis.elixir_estimate,
            slots=card_states,
            calibrated=analysis.calibrated,
            screen_width=analysis.image_width,
            screen_height=analysis.image_height,
        )
        runtime.spatial.update_calibration(
            screen_width=analysis.image_width,
            screen_height=analysis.image_height,
        )
        runtime.last_vision_result = analysis.model_dump()
        await runtime.ws_manager.broadcast("vision_update", runtime.last_vision_result)
        await runtime.ws_manager.broadcast("game_state", gs.model_dump())
        return {"vision": runtime.last_vision_result, "game_state": gs.model_dump()}

    @app.get("/api/execution/status")
    async def get_execution_status() -> Dict[str, Any]:
        return {"execution_adapter": runtime.execution.status()}

    @app.post("/api/execution/mode")
    async def set_execution_mode(body: ExecutionModeBody) -> Dict[str, Any]:
        try:
            st = runtime.execution.set_mode(body.mode)
            await runtime.ws_manager.broadcast("execution_update", st)
            return {"execution_adapter": st}
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.post("/api/speech/transcribe")
    async def transcribe_audio(file: UploadFile = File(...)) -> Dict[str, Any]:
        raw = await file.read()
        return runtime.speech.transcribe_bytes(raw, filename=file.filename or "audio.wav")

    @app.post("/api/spatial/preview")
    async def preview_spatial(body: SpatialPreviewBody) -> Dict[str, Any]:
        card_def = runtime.card_db.get(body.card_name) if body.card_name else None
        key, label, conf, ambiguous, options, clarification = (
            runtime.spatial.match_location_text(body.location)
        )
        if key is None and body.location in runtime.spatial.get_locations():
            key = body.location
        spatial = runtime.spatial.resolve_and_validate(
            key, card_def, towers=runtime.elixir_engine.get_state().towers
        )
        return {
            "matched_key": key,
            "matched_label": label,
            "confidence": conf,
            "ambiguous": ambiguous,
            "options": options,
            "clarification_question": clarification,
            "spatial": spatial.model_dump(),
        }

    @app.post("/api/spatial/calibration")
    async def update_calibration(body: CalibrationUpdateBody) -> Dict[str, Any]:
        cal = runtime.spatial.update_calibration(
            screen_width=body.screen_width,
            screen_height=body.screen_height,
            calibrated=body.calibrated,
            calibration_mode=body.calibration_mode,
            arena_bounds=body.arena_bounds,
        )
        runtime.db.save_calibration(cal)
        gs = runtime.elixir_engine.get_state()
        gs.arena.screen_width = cal.screen_width
        gs.arena.screen_height = cal.screen_height
        gs.arena.calibrated = cal.calibrated
        gs.arena.calibration_mode = cal.calibration_mode
        await runtime.ws_manager.broadcast("game_state", gs.model_dump())
        return {"calibration": cal.model_dump()}

    @app.post("/api/spatial/calibration/reset")
    async def reset_calibration() -> Dict[str, Any]:
        cal = runtime.spatial.reset_to_simulated_default()
        runtime.db.save_calibration(cal)
        return {"calibration": cal.model_dump()}

    @app.post("/api/spatial/locations")
    async def add_custom_location(body: CustomLocationInput) -> Dict[str, Any]:
        entry = runtime.spatial.set_custom_location(body)
        runtime.db.save_calibration(runtime.spatial.calibration)
        return {"location": entry, "calibration": runtime.spatial.calibration.model_dump()}

    @app.put("/api/settings")
    async def update_settings(body: AppSettings) -> Dict[str, Any]:
        runtime.pipeline.settings = body
        runtime.db.save_settings(body)
        runtime.speech.set_preferred_model(body.speech_model)
        runtime.elixir_engine.set_simulation_elixir(
            runtime.elixir_engine.get_state().elixir,
            body.regen_multiplier,
        )
        return {"settings": body.model_dump()}

    @app.post("/api/aliases")
    async def add_voice_alias(body: VoiceAliasInput) -> Dict[str, Any]:
        ok = runtime.card_db.set_alias(body.alias, body.target_card)
        if not ok:
            raise HTTPException(
                status_code=400, detail=f"Unknown target card '{body.target_card}'."
            )
        runtime.db.save_alias(body.alias, body.target_card)
        return {"aliases": runtime.card_db.get_aliases()}

    @app.delete("/api/aliases/{alias}")
    async def delete_voice_alias(alias: str) -> Dict[str, Any]:
        runtime.card_db.remove_alias(alias)
        runtime.db.delete_alias(alias)
        return {"aliases": runtime.card_db.get_aliases()}

    @app.get("/api/analytics")
    async def get_analytics() -> Dict[str, Any]:
        return runtime.db.get_analytics_summary()

    @app.delete("/api/analytics/history")
    async def clear_history() -> Dict[str, Any]:
        await runtime.pipeline.reset_all(clear_history=True)
        return {"ok": True, "analytics": runtime.db.get_analytics_summary()}

    @app.websocket("/ws")
    async def websocket_endpoint(ws: WebSocket) -> None:
        await runtime.ws_manager.connect(ws)
        try:
            await ws.send_json(
                {
                    "type": "init",
                    "payload": {
                        "game_state": runtime.elixir_engine.get_state().model_dump(),
                        "queue": [r.model_dump() for r in runtime.pipeline.get_queue()],
                        "analytics": runtime.db.get_analytics_summary(),
                    },
                }
            )
            while True:
                # Keep connection alive; ignore client pings
                await ws.receive_text()
        except WebSocketDisconnect:
            runtime.ws_manager.disconnect(ws)
        except Exception:
            runtime.ws_manager.disconnect(ws)

    frontend_dist = BASE_DIR.parent / "frontend" / "dist"
    if frontend_dist.exists():
        assets_dir = frontend_dist / "assets"
        if assets_dir.exists():
            app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

        @app.get("/")
        async def serve_frontend_root():
            return FileResponse(str(frontend_dist / "index.html"))

        @app.get("/{full_path:path}")
        async def serve_frontend_spa(full_path: str):
            if full_path.startswith("api/") or full_path == "ws":
                raise HTTPException(status_code=404, detail="Not Found")
            candidate = frontend_dist / full_path
            if candidate.is_file():
                return FileResponse(str(candidate))
            return FileResponse(str(frontend_dist / "index.html"))

    return app


app = create_app()
