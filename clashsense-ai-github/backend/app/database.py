"""SQLite persistence layer for ClashSense AI history, settings, aliases, calibration, and analytics."""

from __future__ import annotations

import json
import sqlite3
from pathlib import Path
from typing import Any, Dict, List, Optional

from .models import ActionRecord, AppSettings, CalibrationConfig


class Database:
    """Thread-safe SQLite wrapper for settings, calibration, aliases, and command history."""

    def __init__(self, db_path: str | Path) -> None:
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_schema()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.db_path), check_same_thread=False)
        conn.row_factory = sqlite3.Row
        return conn

    def _init_schema(self) -> None:
        with self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS settings (
                    key TEXT PRIMARY KEY,
                    value_json TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS voice_aliases (
                    alias TEXT PRIMARY KEY,
                    target_card TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS command_history (
                    id TEXT PRIMARY KEY,
                    parent_batch_id TEXT NOT NULL,
                    sequence_index INTEGER NOT NULL,
                    transcript TEXT NOT NULL,
                    card TEXT,
                    action TEXT,
                    location TEXT,
                    state TEXT NOT NULL,
                    speech_confidence REAL NOT NULL,
                    card_confidence REAL NOT NULL,
                    overall_confidence REAL NOT NULL,
                    latency_ms REAL NOT NULL,
                    rejection_reason TEXT,
                    source TEXT NOT NULL,
                    elixir_error REAL,
                    spatial_accurate INTEGER,
                    record_json TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                """
            )

    def load_settings(self) -> AppSettings:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT value_json FROM settings WHERE key = 'app_settings'"
            ).fetchone()
            if row:
                return AppSettings(**json.loads(row["value_json"]))
        default = AppSettings()
        self.save_settings(default)
        return default

    def save_settings(self, settings: AppSettings) -> None:
        with self._connect() as conn:
            conn.execute(
                "INSERT OR REPLACE INTO settings (key, value_json) VALUES ('app_settings', ?)",
                (settings.model_dump_json(),),
            )

    def load_calibration(self) -> Optional[CalibrationConfig]:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT value_json FROM settings WHERE key = 'calibration'"
            ).fetchone()
            if row:
                return CalibrationConfig(**json.loads(row["value_json"]))
        return None

    def save_calibration(self, calibration: CalibrationConfig) -> None:
        with self._connect() as conn:
            conn.execute(
                "INSERT OR REPLACE INTO settings (key, value_json) VALUES ('calibration', ?)",
                (calibration.model_dump_json(),),
            )

    def load_aliases(self) -> Dict[str, str]:
        with self._connect() as conn:
            rows = conn.execute("SELECT alias, target_card FROM voice_aliases").fetchall()
            return {row["alias"]: row["target_card"] for row in rows}

    def save_alias(self, alias: str, target_card: str) -> None:
        with self._connect() as conn:
            conn.execute(
                "INSERT OR REPLACE INTO voice_aliases (alias, target_card) VALUES (?, ?)",
                (alias.strip().lower(), target_card),
            )

    def delete_alias(self, alias: str) -> None:
        with self._connect() as conn:
            conn.execute(
                "DELETE FROM voice_aliases WHERE alias = ?",
                (alias.strip().lower(),),
            )

    def upsert_action_record(
        self,
        record: ActionRecord,
        elixir_error: Optional[float] = None,
        spatial_accurate: Optional[bool] = None,
    ) -> None:
        spatial_int = None if spatial_accurate is None else (1 if spatial_accurate else 0)
        with self._connect() as conn:
            conn.execute(
                """
                INSERT OR REPLACE INTO command_history (
                    id, parent_batch_id, sequence_index, transcript, card, action, location,
                    state, speech_confidence, card_confidence, overall_confidence, latency_ms,
                    rejection_reason, source, elixir_error, spatial_accurate, record_json, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    record.id,
                    record.parent_batch_id,
                    record.sequence_index,
                    record.transcript,
                    record.card,
                    record.action,
                    record.location,
                    record.state.value,
                    record.speech_confidence,
                    record.card_confidence,
                    record.overall_confidence,
                    record.latency_ms,
                    record.rejection_reason,
                    record.source,
                    elixir_error,
                    spatial_int,
                    record.model_dump_json(),
                    record.created_at,
                ),
            )

    def list_history(self, limit: int = 100) -> List[ActionRecord]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT record_json FROM command_history ORDER BY created_at DESC LIMIT ?",
                (limit,),
            ).fetchall()
        return [ActionRecord(**json.loads(r["record_json"])) for r in rows]

    def clear_history(self) -> None:
        with self._connect() as conn:
            conn.execute("DELETE FROM command_history")

    def get_analytics_summary(self) -> Dict[str, Any]:
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT state, speech_confidence, card_confidence, overall_confidence,
                       latency_ms, elixir_error, spatial_accurate, card, location, created_at
                FROM command_history
                ORDER BY created_at ASC
                """
            ).fetchall()

        total = len(rows)
        if total == 0:
            return {
                "commands_recognized": 0,
                "successful_validations": 0,
                "executed_commands": 0,
                "rejected_commands": 0,
                "cancelled_commands": 0,
                "waiting_commands": 0,
                "awaiting_confirmation": 0,
                "success_rate_pct": 0.0,
                "avg_latency_ms": 0.0,
                "avg_speech_confidence": 0.0,
                "avg_card_confidence": 0.0,
                "elixir_accuracy_pct": None,
                "spatial_accuracy_pct": None,
                "state_breakdown": {},
                "latency_series": [],
                "confidence_series": [],
            }

        state_counts: Dict[str, int] = {}
        latencies: List[float] = []
        speech_confs: List[float] = []
        card_confs: List[float] = []
        elixir_errors: List[float] = []
        spatial_checks: List[int] = []
        latency_series = []
        confidence_series = []

        for idx, r in enumerate(rows, start=1):
            st = r["state"]
            state_counts[st] = state_counts.get(st, 0) + 1
            latencies.append(float(r["latency_ms"]))
            speech_confs.append(float(r["speech_confidence"]))
            card_confs.append(float(r["card_confidence"]))
            if r["elixir_error"] is not None:
                elixir_errors.append(abs(float(r["elixir_error"])))
            if r["spatial_accurate"] is not None:
                spatial_checks.append(int(r["spatial_accurate"]))

            latency_series.append(
                {
                    "index": idx,
                    "label": f"#{idx} {r['card'] or 'Cmd'}",
                    "latency_ms": round(float(r["latency_ms"]), 2),
                }
            )
            confidence_series.append(
                {
                    "index": idx,
                    "label": f"#{idx} {r['card'] or 'Cmd'}",
                    "speech": round(float(r["speech_confidence"]) * 100, 1),
                    "card": round(float(r["card_confidence"]) * 100, 1),
                    "overall": round(float(r["overall_confidence"]) * 100, 1),
                }
            )

        successful = (
            state_counts.get("EXECUTED", 0)
            + state_counts.get("READY", 0)
            + state_counts.get("WAITING_FOR_ELIXIR", 0)
            + state_counts.get("AWAITING_CONFIRMATION", 0)
        )
        rejected = state_counts.get("REJECTED", 0) + state_counts.get("FAILED", 0)

        elixir_acc = None
        if elixir_errors:
            mean_err = sum(elixir_errors) / len(elixir_errors)
            elixir_acc = round(max(0.0, (1.0 - mean_err / 10.0) * 100.0), 1)

        spatial_acc = None
        if spatial_checks:
            spatial_acc = round((sum(spatial_checks) / len(spatial_checks)) * 100.0, 1)

        return {
            "commands_recognized": total,
            "successful_validations": successful,
            "executed_commands": state_counts.get("EXECUTED", 0),
            "rejected_commands": rejected,
            "cancelled_commands": state_counts.get("CANCELLED", 0),
            "waiting_commands": state_counts.get("WAITING_FOR_ELIXIR", 0),
            "awaiting_confirmation": state_counts.get("AWAITING_CONFIRMATION", 0),
            "success_rate_pct": round((successful / total) * 100.0, 1),
            "avg_latency_ms": round(sum(latencies) / total, 2),
            "avg_speech_confidence": round((sum(speech_confs) / total) * 100.0, 1),
            "avg_card_confidence": round((sum(card_confs) / total) * 100.0, 1),
            "elixir_accuracy_pct": elixir_acc,
            "spatial_accuracy_pct": spatial_acc,
            "state_breakdown": state_counts,
            "latency_series": latency_series[-25:],
            "confidence_series": confidence_series[-25:],
        }
