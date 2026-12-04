"""Modular Execution Adapters for ClashSense AI (Mock default + ADB Android/Emulator controller)."""

from __future__ import annotations

from abc import ABC, abstractmethod
import shutil
import subprocess
import time
from typing import Any, Dict, List, Optional, Tuple

from .models import SpatialCoordinate, utc_now_iso


class ExecutionAdapter(ABC):
    """Abstract adapter separating validated AI decisions from execution environment."""

    name: str
    mode: str

    @abstractmethod
    def status(self) -> Dict[str, Any]:
        raise NotImplementedError

    @abstractmethod
    def execute(
        self,
        card_name: str,
        slot: int,
        action: str,
        spatial: SpatialCoordinate,
        slot_coords: Optional[Tuple[int, int]] = None,
    ) -> Dict[str, Any]:
        raise NotImplementedError


class MockExecutionAdapter(ExecutionAdapter):
    """Safe default mock adapter recording exact two-tap slot -> arena coordinates without OS injection."""

    name = "MockExecutionAdapter"
    mode = "mock_simulation"

    def __init__(self) -> None:
        self._executions = 0
        self._last_execution: Dict[str, Any] | None = None

    def status(self) -> Dict[str, Any]:
        return {
            "adapter": self.name,
            "mode": self.mode,
            "ready": True,
            "executions": self._executions,
            "last_execution": self._last_execution,
            "safety_note": "Player-controlled mock adapter active; no game memory or anti-cheat bypass.",
        }

    def execute(
        self,
        card_name: str,
        slot: int,
        action: str,
        spatial: SpatialCoordinate,
        slot_coords: Optional[Tuple[int, int]] = None,
    ) -> Dict[str, Any]:
        t0 = time.perf_counter()
        self._executions += 1
        sx, sy = slot_coords or (0, 0)
        result = {
            "adapter": self.name,
            "mode": self.mode,
            "status": "executed_mock",
            "card": card_name,
            "slot": slot,
            "action": action,
            "location": spatial.label,
            "spawn_event": f"SpawnCard({card_name}, {spatial.tile_x}, {spatial.tile_y})",
            "tile_coords": {"x": spatial.tile_x, "y": spatial.tile_y},
            "norm_coords": {"x": spatial.norm_x, "y": spatial.norm_y},
            "slot_pixel_coords": {"x": sx, "y": sy},
            "pixel_coords": {"x": spatial.pixel_x, "y": spatial.pixel_y},
            "tap_sequence": [
                {"step": "select_card", "slot": slot, "x": sx, "y": sy},
                {
                    "step": "deploy_arena",
                    "location": spatial.label,
                    "x": spatial.pixel_x,
                    "y": spatial.pixel_y,
                },
            ],
            "adapter_latency_ms": round((time.perf_counter() - t0) * 1000.0, 3),
            "executed_at": utc_now_iso(),
        }
        self._last_execution = result
        return result


class ADBExecutionAdapter(ExecutionAdapter):
    """Executes calibrated two-tap card slot -> arena taps on an ADB-connected Android phone or PC emulator."""

    name = "ADBExecutionAdapter"
    mode = "adb_android"

    def __init__(self, device_serial: Optional[str] = None) -> None:
        self.device_serial = device_serial
        self._executions = 0
        self._last_execution: Dict[str, Any] | None = None

    def _adb_prefix(self) -> List[str]:
        if self.device_serial:
            return ["adb", "-s", self.device_serial]
        return ["adb"]

    def probe_devices(self) -> Dict[str, Any]:
        adb_path = shutil.which("adb")
        if not adb_path:
            return {
                "adb_installed": False,
                "devices": [],
                "error": "adb binary not found on PATH. Install Android Platform Tools to connect a phone or PC emulator.",
            }
        try:
            proc = subprocess.run(
                ["adb", "devices"],
                capture_output=True,
                text=True,
                timeout=3,
                check=False,
            )
            lines = [ln.strip() for ln in proc.stdout.splitlines()[1:] if ln.strip()]
            devices = []
            for ln in lines:
                parts = ln.split()
                if len(parts) >= 2 and parts[1] == "device":
                    devices.append(parts[0])
            return {
                "adb_installed": True,
                "devices": devices,
                "error": None
                if devices
                else "No authorized ADB devices found (enable USB Debugging or emulator ADB).",
            }
        except Exception as exc:
            return {"adb_installed": True, "devices": [], "error": str(exc)}

    def capture_screenshot(self) -> bytes:
        probe = self.probe_devices()
        if not probe["adb_installed"] or not probe["devices"]:
            raise RuntimeError(probe["error"] or "No ADB device available for screen capture.")
        proc = subprocess.run(
            [*self._adb_prefix(), "exec-out", "screencap", "-p"],
            capture_output=True,
            timeout=5,
            check=False,
        )
        if proc.returncode != 0 or not proc.stdout:
            raise RuntimeError("ADB screencap returned empty output.")
        return proc.stdout

    def status(self) -> Dict[str, Any]:
        probe = self.probe_devices()
        return {
            "adapter": self.name,
            "mode": self.mode,
            "ready": bool(probe["adb_installed"] and probe["devices"]),
            "adb_installed": probe["adb_installed"],
            "connected_devices": probe["devices"],
            "device_serial": self.device_serial or (probe["devices"][0] if probe["devices"] else None),
            "executions": self._executions,
            "last_execution": self._last_execution,
            "error": probe["error"],
            "safety_note": "User-initiated local ADB input tap adapter; no memory modification.",
        }

    def execute(
        self,
        card_name: str,
        slot: int,
        action: str,
        spatial: SpatialCoordinate,
        slot_coords: Optional[Tuple[int, int]] = None,
    ) -> Dict[str, Any]:
        t0 = time.perf_counter()
        probe = self.probe_devices()
        if not probe["adb_installed"] or not probe["devices"]:
            raise RuntimeError(probe["error"] or "No ADB device connected.")

        sx, sy = slot_coords or (0, 0)
        prefix = self._adb_prefix()
        subprocess.run(
            [*prefix, "shell", "input", "tap", str(sx), str(sy)],
            capture_output=True,
            timeout=3,
            check=True,
        )
        time.sleep(0.035)
        subprocess.run(
            [*prefix, "shell", "input", "tap", str(spatial.pixel_x), str(spatial.pixel_y)],
            capture_output=True,
            timeout=3,
            check=True,
        )

        self._executions += 1
        result = {
            "adapter": self.name,
            "mode": self.mode,
            "status": "executed_adb",
            "device": self.device_serial or probe["devices"][0],
            "card": card_name,
            "slot": slot,
            "action": action,
            "location": spatial.label,
            "spawn_event": f"SpawnCard({card_name}, {spatial.tile_x}, {spatial.tile_y})",
            "tile_coords": {"x": spatial.tile_x, "y": spatial.tile_y},
            "norm_coords": {"x": spatial.norm_x, "y": spatial.norm_y},
            "slot_pixel_coords": {"x": sx, "y": sy},
            "pixel_coords": {"x": spatial.pixel_x, "y": spatial.pixel_y},
            "tap_sequence": [
                {"step": "select_card", "slot": slot, "x": sx, "y": sy},
                {
                    "step": "deploy_arena",
                    "location": spatial.label,
                    "x": spatial.pixel_x,
                    "y": spatial.pixel_y,
                },
            ],
            "adapter_latency_ms": round((time.perf_counter() - t0) * 1000.0, 3),
            "executed_at": utc_now_iso(),
        }
        self._last_execution = result
        return result


class ExecutionAdapterManager(ExecutionAdapter):
    """Routes execution to the selected adapter (Mock by default, or ADB Android/Emulator)."""

    def __init__(self) -> None:
        self.mock = MockExecutionAdapter()
        self.adb = ADBExecutionAdapter()
        self._active: str = "mock_simulation"

    @property
    def name(self) -> str:  # type: ignore[override]
        return self.current.name

    @property
    def mode(self) -> str:  # type: ignore[override]
        return self._active

    @property
    def current(self) -> ExecutionAdapter:
        if self._active == "adb_android":
            return self.adb
        return self.mock

    def set_mode(self, mode: str) -> Dict[str, Any]:
        if mode not in ("mock_simulation", "adb_android"):
            raise ValueError(
                "Unsupported execution mode. Choose 'mock_simulation' or 'adb_android'."
            )
        self._active = mode
        return self.status()

    def status(self) -> Dict[str, Any]:
        st = self.current.status()
        st["available_modes"] = ["mock_simulation", "adb_android"]
        st["adb_status"] = self.adb.status()
        return st

    def execute(
        self,
        card_name: str,
        slot: int,
        action: str,
        spatial: SpatialCoordinate,
        slot_coords: Optional[Tuple[int, int]] = None,
    ) -> Dict[str, Any]:
        return self.current.execute(
            card_name=card_name,
            slot=slot,
            action=action,
            spatial=spatial,
            slot_coords=slot_coords,
        )
