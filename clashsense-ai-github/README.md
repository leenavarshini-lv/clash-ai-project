# ClashSense AI
### Context-Aware Voice-to-Action Clash Royale Controller & Gaming Accessibility Assistant

**ClashSense AI** is an ultra-fast, local voice-to-action AI controller and real-time strategy game environment. It combines continuous speech recognition with Voice Activity Detection (VAD), OpenCV computer vision, multimodal game-state awareness, predictive elixir scheduling, natural-language spatial mapping on an `18×32` tile grid with A\* pathfinding, and accessibility personalization.

Instead of blind macro clicking, ClashSense AI perceives the current hand, elixir, tower states, and arena layout, validates whether a spoken callout is legal and affordable, queues unaffordable follow-ups for revalidation, and translates natural-language commands into calibrated two-tap actions (`card slot → arena tile`).

---

## Core Problem & Scenario

Fast-paced real-time strategy games like Clash Royale demand split-second card selection, elixir tracking, and precise arena placement—creating major barriers for accessibility users, hands-free challenge runners, and multitaskers. Standard cloud voice assistants are too slow, cannot inspect the player's current 4-card hand or elixir bar, and have no understanding of bridges, river boundaries, or tower-break pocket unlocks.

**Example Callout:**
> *"Drop Valkyrie in the middle, then Fireball the right bridge."*

1. **Continuous Mic & VAD** captures speech locally without stopping between utterances.
2. **Multi-Command NLU Parser** splits sequential actions (`Valkyrie → center`, `Fireball → right_bridge`).
3. **Multimodal State & Elixir Engine** verifies both cards are in hand, executes `Valkyrie` (`4` elixir) immediately (`1` elixir left), and queues `Fireball` (`4` elixir) in `WAITING_FOR_ELIXIR`.
4. **Spatial & Rule Engine** maps locations onto the `18×32` arena grid, enforces halfway troop restrictions unless an enemy tower breaks, and allows spells anywhere.
5. **Revalidation Scheduler** continuously checks latest hand + elixir before executing queued follow-ups via `MockExecutionAdapter` or `ADBExecutionAdapter` (Android/Emulator).
6. **Live HUD & Analytics** displays `Command Working / Not Working`, reaction speed (`ms`), and updated command `Success Rate (%)` in real time.

---

## Key Features

- **18×32 RTS Grid, ECS & A\* Pathfinding (`backend/app/ecs_engine.py`, `backend/app/elixir_engine.py`)**
  - Fixed-tick `20 Hz` RTS simulation loop with Enemy AI opponent, 3-minute match clock, automatic `2x` Double Elixir at 1:00, Crown Scoreboard, tower defense shots, and flying projectiles.
  - True 8-directional A\* pathfinding routing ground troops over the left/right bridges around river and building obstacles while air units (`Baby Dragon`, `Balloon`) fly directly.
  - Entity FSM transitions: `IDLE` → `MOVING` → `ATTACKING` → `DEAD`.
- **Natural-Language Spatial Intelligence (`backend/app/spatial.py`)**
  - 16+ calibrated battlefield waypoints (`Left Bridge`, `Right Bridge`, `Center`, `Front Center (Anti-Hog)`, `Left/Right Lane`, `Left/Right Back Corner`, `Behind King Tower`, `Left/Right Pocket`, Friendly & Enemy Towers) plus custom user waypoints.
  - **Clash Royale Tower-Break Rules:** Troops/buildings deploy up to the river halfway line unless the corresponding enemy Princess or King Tower is broken; **all spells** (`Fireball`, `Zap`, `Arrows`, `The Log`, `Poison`, `Goblin Barrel`) deploy anywhere.
- **OpenCV Vision Pipeline (`backend/app/vision.py`)**
  - Screenshot upload, live browser window streaming (`getDisplayMedia`), and live Android/Emulator capture (`adb exec-out screencap -p`).
  - HSV purple-fill elixir bar estimator, `cv2.matchTemplate` (`TM_CCOEFF_NORMED`) card-slot recognition, slot template registration, annotated overlay rendering, and honest `"Unknown"` / `"Calibration required"` reporting.
- **Confidence-Aware Self-Correction & Accessibility (`backend/app/parser.py`, `backend/app/pipeline.py`)**
  - Fuzzy card matching with stopword filtering, custom SQLite voice aliases, ambiguity clarification prompts (*"Did you mean left bridge or right bridge?"*), duplicate-command guard, Large-Text Mode, High-Contrast Mode, TTS confirmation, and `Command Working` + live `Success Rate (%)` feedback.
- **6-Page Clean White Game UI (`frontend/src/`)**
  - **Main Dashboard**: Live Match Scoreboard, dynamic 4-card hand + Next card, click-a-card + click-a-waypoint deploy, live `18×32` Arena Battlefield, Match Scenarios, Command Working banner, and Success Rate.
  - **Voice Command Center**: 20ms-frame RMS VAD waveform, continuous mic capture, text fallback, clarification resolver, and full state-transition trace.
  - **Live Game Vision**: Upload screenshots, stream emulator windows, ADB Android capture, calibrated test frames, and template registry.
  - **Card & Elixir**: Dynamic hand editor, elixir override, `1x/2x/3x` speed toggle, and live revalidation queue.
  - **Spatial Arena**: Interactive `18×32` grid with A\* paths, mic commands on arena, tower-break toggles, and geometry calibration.
  - **Analytics & Settings**: Recharts latency & outcome graphs, live success rate, custom voice aliases, execution adapter switcher (`Mock` / `ADB`), and accessibility toggles.

---

## Tech Stack

- **Backend**: Python 3.9+, FastAPI, WebSockets, Pydantic v2, SQLite, OpenCV (`opencv-python-headless`), NumPy
- **Frontend**: React 18, TypeScript, Vite, Tailwind CSS v4, Lucide Icons, Recharts
- **Speech**: Continuous Browser Web Speech API + 20ms Web Audio RMS VAD, with optional local `faster-whisper` / `vosk` backend engine support

---

## Quick Start

### 1. Backend Setup
```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
```

### 2. Frontend Setup
```bash
cd frontend
npm install
npm run build
```

### 3. Run Both Servers
From the repository root:
```bash
./start.sh
```
Open **`http://127.0.0.1:5173`** (or **`http://127.0.0.1:8000`** — FastAPI also serves the built production frontend).

---

## Cloud Deployment

> **Important:** GitHub Pages only hosts static files and cannot execute the Python/FastAPI/OpenCV backend. Use **Render**, **Railway**, or **Docker** (included in this repo) to deploy both frontend and backend together on one URL.

### Option A — Unified Deployment on Render / Railway / Docker (Recommended)
This repository includes `Dockerfile`, `render.yaml`, `railway.json`, `Procfile`, and `build.sh`:
- **Render:** Create a **New Blueprint** or **Web Service** from your GitHub repo — Render automatically detects `Dockerfile` / `render.yaml`, builds `frontend/dist`, installs `backend/requirements.txt`, and serves UI + `/api` + `/ws` on `$PORT`.
- **Railway:** Connect your GitHub repo — `railway.json` uses `Dockerfile` automatically.
- **Docker:**
  ```bash
  docker build -t clashsense-ai .
  docker run -p 8000:8000 clashsense-ai
  ```

### Option B — Split Deployment (Vercel Frontend + Render Backend)
1. Deploy the backend on Render/Railway (`uvicorn app.main:app --host 0.0.0.0 --port $PORT` inside `backend/`).
2. Deploy `frontend/` on Vercel with `VITE_API_BASE=https://your-backend-url.onrender.com`.

---

## Running Tests

```bash
backend/.venv/bin/pytest -v backend/tests/test_core_pipeline.py
```

---

## Documentation

- [ARCHITECTURE.md](./ARCHITECTURE.md) — System design, 13-step action pipeline, ECS/A\* engine, and module map
- [API_REFERENCE.md](./API_REFERENCE.md) — REST endpoints and WebSocket message schemas
- [DEMO_GUIDE.md](./DEMO_GUIDE.md) — Step-by-step live hackathon demonstration script & ADB setup
- [LICENSE](./LICENSE) — MIT License
