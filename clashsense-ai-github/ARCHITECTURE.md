# System Architecture — ClashSense AI

## End-to-End Pipeline

```mermaid
flowchart LR
    V["Voice / Mic + 20ms RMS VAD"] --> STT["Speech-to-Text (Web Speech / Local STT)"]
    STT --> NLU["Multi-Command NLU Parser"]
    NLU --> GS["GameState Check (Hand, Elixir, Towers)"]
    CV["OpenCV Vision / Live 18x32 ECS Match"] --> GS
    GS --> VAL["Card + Elixir + Spatial + Confidence Validation"]
    VAL -->|Unaffordable| Q["WAITING_FOR_ELIXIR Queue"]
    Q -->|Revalidate Latest State| VAL
    VAL -->|Ambiguous / Low Conf| CONF["AWAITING_CONFIRMATION"]
    CONF -->|Player Confirms| ADAPTER
    VAL -->|Valid| ADAPTER["Execution Adapter (Mock / ADB Two-Tap)"]
    ADAPTER -->|"SpawnCard(card, tile_x, tile_y)"| ECS["20Hz 18x32 RTS Grid + A* + FSM Loop"]
    ADAPTER --> DB["SQLite History & Live Success Rate"]
    DB --> WS["WebSocket Live HUD & 6-Page UI"]
```

---

## Backend Modules (`backend/app/`)

| Module | Responsibility |
| --- | --- |
| `main.py` | FastAPI app, REST routes, `/ws` WebSocket broadcaster, 20 Hz (`0.05s`) RTS game loop, and static UI serving |
| `models.py` | Pydantic v2 models (`GameState`, `UnitInfo`, `TowerStatus`, `MatchState`, `ActionRecord`, `SpatialCoordinate`, `CalibrationConfig`, `AppSettings`) |
| `card_db.py` | 25-card catalog (costs, types, `anywhere_deploy`), built-in & custom SQLite aliases, stopword-aware fuzzy matcher |
| `parser.py` | Sequential connector splitting (`then`, `and then`, `,`, `;`), action extraction, confidence scoring, ambiguity detection |
| `spatial.py` | 16+ calibrated arena waypoints, `(norm_x, norm_y) ↔ (tile_x, tile_y) ↔ (pixel_x, pixel_y)` transforms, troop halfway + tower-break pocket rules, and spell anywhere-deploy rules |
| `ecs_engine.py` | `18×32` arena grid, river/bridge walkability, 8-directional `astar_path`, `UnitArchetype` stats (`Ground`/`Air`/`Both`/`Buildings`), `ECSEntity` FSM (`IDLE`/`MOVING`/`ATTACKING`/`DEAD`), `ProjectileEntity` |
| `elixir_engine.py` | `ElixirAndStateEngine` managing live match timer, `1x/2x/3x` elixir regen, Enemy AI spawner, tower defense fire, crown counter, `SpawnCard` queue, and hand cycling |
| `pipeline.py` | 13-step `ActionPipeline`: duplicate guard (`0.85s`), stale state check, hand check, spatial legality, confidence confirmation, elixir queuing, revalidation, `command_working` & `status_message`, latency measurement |
| `vision.py` | OpenCV (`cv2`) image preprocessing, HSV purple elixir bar extraction, `TM_CCOEFF_NORMED` template matching, slot template registration, and annotated overlay PNG rendering |
| `speech.py` | Local STT abstraction (`faster-whisper`, `vosk`) with capability probing and safe browser fallback reporting |
| `execution.py` | `ExecutionAdapterManager` routing two-tap actions (`select_card → deploy_arena`) to `MockExecutionAdapter` or `ADBExecutionAdapter` |
| `scenarios.py` | 4 prebuilt Clash Royale match scenarios (`bridge_push`, `double_elixir_beatdown`, `spell_swarm_defense`, `safety_guard_challenge`) |
| `database.py` | SQLite persistence (`settings`, `voice_aliases`, `command_history`, `success_rate_pct`, latency & confidence series) |

---

## Frontend Structure (`frontend/src/`)

- `App.tsx`: WebSocket client, continuous auto-reconnecting `SpeechRecognition` loop with TTS echo suppression, accessibility CSS modes, and 6-tab navigation.
- `components/`:
  - `ArenaCanvas.tsx`: Interactive Clash Royale `18×32` tile grid SVG with A\* path lines, projectiles, spell rings, tower HP/broken overlays, clickable waypoint pins, and 60fps CSS-interpolated unit tokens.
  - `CardHandBar.tsx`: Click-to-select 4-card hand with elixir cost droplets and confidence meters.
  - `ElixirBar.tsx`: 10-segment elixir bar showing estimated vs CV-detected elixir and speed multiplier.
  - `AudioWaveform.tsx`: Web Audio `AnalyserNode` spectrum bars + 20ms-frame RMS energy VAD indicator.
  - `LiveOverlayHUD.tsx`: Floating HUD displaying recognized callout, reaction latency (`ms`), two-tap coords, `SpawnCard` event, `command_working` status, and `success_rate_pct`.
- `pages/`: `MainDashboard.tsx`, `VoiceCommandCenter.tsx`, `LiveGameVision.tsx`, `CardElixirPage.tsx`, `SpatialArenaPage.tsx`, `AnalyticsSettingsPage.tsx`.
