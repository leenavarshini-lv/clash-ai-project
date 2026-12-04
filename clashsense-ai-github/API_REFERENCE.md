# API & WebSocket Reference

Base URL (local): `http://127.0.0.1:8000`

## Health & Full State
- `GET /api/health` — Returns AI engine readiness, speech engine status, OpenCV calibration status, and execution adapter status.
- `GET /api/state` — Returns full hydrated state (`game_state`, `settings`, `calibration`, `queue`, `history`, `analytics`, `cards_catalog`, `aliases`, `speech`, `execution_adapter`, `templates`, `last_vision`, `scenarios`).

## Live Match & Simulation
- `POST /api/match/start` — Starts a 3-minute live match with Enemy AI, tower defense, and `18×32` ECS simulation.
- `POST /api/match/resume` — Switches back from `Uploaded screenshot` mode to active `Simulation` match mode.
- `POST /api/simulation/start` / `POST /api/simulation/stop` — Start or pause simulation ticks.
- `POST /api/simulation/reset?clear_history=false` — Resets game state to initial 5.0 elixir and default hand.
- `POST /api/simulation/hand` — Body: `{"slots": ["Valkyrie", "Fireball", "Knight", "Archers"]}`.
- `POST /api/simulation/elixir` — Body: `{"elixir": 5.0, "regen_multiplier": 1.0}`.
- `POST /api/simulation/towers` — Body: `{"enemy_left_broken": true, "enemy_right_broken": false, "enemy_king_broken": false}`.
- `GET /api/scenarios` — Lists all Clash Royale match scenarios.
- `POST /api/scenarios/{scenario_id}/load?start_simulation=true&auto_run=false` — Loads a preset scenario (and optionally executes its suggested voice callout).

## Commands & Action Pipeline
- `POST /api/commands` — Body: `{"text": "Drop Valkyrie in the middle, then Fireball the right bridge.", "speech_confidence": 0.95, "input_mode": "text"}`. Returns `parse`, `actions` (with `command_working`, `status_message`, `latency_ms`, `spatial`), `game_state`, and updated `analytics` (`success_rate_pct`).
- `GET /api/commands?limit=50` — Returns recent `history` and active `queue`.
- `POST /api/commands/{action_id}/resolve` — Body: `{"location": "right_bridge", "card": null, "confirm": true}` to resolve `AWAITING_CONFIRMATION`.
- `POST /api/commands/{action_id}/cancel` — Cancels a queued or pending action.

## Spatial Mapping & Calibration
- `POST /api/spatial/preview` — Body: `{"location": "right bridge", "card_name": "Fireball"}`. Returns normalized `(0..1)`, `18×32` tile `(tile_x, tile_y)`, screen pixel `(pixel_x, pixel_y)`, and zone legality.
- `POST /api/spatial/calibration` — Updates `screen_width`, `screen_height`, `calibrated`, `calibration_mode`, or `arena_bounds`.
- `POST /api/spatial/calibration/reset` — Resets to `simulated_calibration` defaults.
- `POST /api/spatial/locations` — Body: `{"key": "anti_hog", "label": "Anti Hog", "norm_x": 0.5, "norm_y": 0.53}`.

## Computer Vision (OpenCV) & Speech
- `POST /api/vision/analyze` — Multipart `file` + `source_mode` (`uploaded` | `live`). Updates `GameState` from real screenshot detections.
- `POST /api/vision/adb-capture` — Captures frame via `adb exec-out screencap -p` and runs OpenCV analysis.
- `POST /api/vision/test-frame` — Generates a calibrated test frame and runs OpenCV ROI + HSV elixir + template matching.
- `POST /api/vision/register-template` — Multipart `file`, `slot` (`1..4`), `card_name` to save a slot crop into `backend/templates/`.
- `GET /api/vision/templates` — Lists registered OpenCV card templates.
- `POST /api/speech/transcribe` — Multipart audio `file` for local `faster-whisper` transcription (when installed).

## Execution Adapters, Settings & Analytics
- `GET /api/execution/status` — Returns active adapter (`MockExecutionAdapter` or `ADBExecutionAdapter`) and ADB device probe.
- `POST /api/execution/mode` — Body: `{"mode": "mock_simulation"}` or `{"mode": "adb_android"}`.
- `PUT /api/settings` — Persists `AppSettings` (confidence threshold, speech sensitivity, large-text, high-contrast, TTS confirmation).
- `POST /api/aliases` / `DELETE /api/aliases/{alias}` — Manage custom voice aliases.
- `GET /api/analytics` / `DELETE /api/analytics/history` — Read telemetry (`success_rate_pct`, latency series, confidence series) or clear history.

## WebSocket (`/ws`)
Broadcast events:
- `init` — Initial `{game_state, queue, analytics}` snapshot
- `game_state` — Live 10 Hz state stream (elixir, timer, crowns, units, A\* waypoints, projectiles, spell rings)
- `action_update` — Command state transitions (`RECOGNIZED → PARSED → VALIDATING → WAITING_FOR_ELIXIR / EXECUTED / REJECTED`)
- `queue_update` — Active `WAITING_FOR_ELIXIR` queue with updated wait estimates
- `analytics_update` — Updated `success_rate_pct`, counts, and charts
- `vision_update` — Latest OpenCV overlay & detections
- `execution_update` — Execution adapter mode updates
