# ClashSense AI — Live Hackathon Demo Guide

## 1. Launch & Verify
1. Start backend & frontend:
   ```bash
   ./start.sh
   ```
2. Open **`http://127.0.0.1:5173`** in Chrome (recommended for continuous Web Speech API + Web Audio VAD).
3. Observe the live **18×32 Clash Royale Match** starting automatically:
   - 3:00 countdown clock, `You vs AI` crown scoreboard, elixir regenerating at `1x` (`0.357/sec`), and Enemy AI units crossing bridges with live A\* pathfinding lines and tower defense projectiles.

## 2. Demo 1 — Core Sequential Voice-to-Action & Elixir Queue
1. Click **Start Listening** (or load the **Right Bridge Push & Counter** scenario at `5.0` elixir).
2. Say:
   > *"Drop Valkyrie in the middle, then Fireball the right bridge."*
3. Point out to judges:
   - `Valkyrie` (`4` elixir) executes immediately at `Center`, spawning onto the grid and engaging incoming units (`1.0` elixir remaining).
   - `Fireball` (`4` elixir) is **not rejected**—it enters `WAITING_FOR_ELIXIR`, displays an estimated countdown, and **auto-executes** on the Right Bridge once elixir regenerates to `4.0` and card availability revalidates.
   - Check the **Live HUD** overlay for reaction speed (`ms`), `SpawnCard(card, tile_x, tile_y)`, `✓ Command Working`, and updated **Command Success Rate**.

## 3. Demo 2 — Spatial Halfway Rule & Tower-Break Pocket Unlock
1. Open the **Spatial Arena** tab.
2. Select a troop (`Valkyrie` or `Knight`) and test `"Enemy Right Tower"` — ClashSense AI blocks deployment (`✕ Command Not Working`) because the troop halfway rule protects enemy territory while towers stand.
3. Select a spell (`Fireball` or `The Log`) at `"Enemy King Tower"` — executes cleanly because **all spells work anywhere**.
4. Click **Break Enemy Right Tower**, then test `Valkyrie` at `"Enemy Right Tower"` or `"Right Pocket"` — now **Command Working ✓** as the broken tower unlocks that lane!

## 4. Demo 3 — OpenCV Game Vision
1. Open the **Live Game Vision** tab.
2. Click **Test CV on Calibrated Frame** (or upload any real Clash Royale screenshot) to inspect the OpenCV arena boundary, 4 card-slot ROIs, HSV elixir fill bar, and template-matching confidence readout.
3. Unmatched screenshots honestly report `Unknown` until card templates are registered.

## 5. Optional — Live Android / PC Emulator Control (ADB)
To connect a real Android phone or emulator (BlueStacks / LDPlayer / Android Studio Emulator):
1. Install Android Platform Tools so `adb` is on `PATH`.
2. Enable **USB Debugging** on the device/emulator and verify `adb devices` shows `device`.
3. In **Analytics & Settings**, switch **Target Execution Adapter** to **ADB Android / Emulator**.
4. In **Live Game Vision**, use **ADB Android Capture** (or **Stream Emulator Window**) to feed live frames into OpenCV while voice commands execute `adb shell input tap` two-tap sequences.
