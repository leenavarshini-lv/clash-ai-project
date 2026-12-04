"""Comprehensive backend tests for ClashSense AI core pipeline, CV, spatial, elixir, and FastAPI."""

from __future__ import annotations

from pathlib import Path
import sys

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.main import create_app


@pytest.fixture()
def client(tmp_path: Path):
    app = create_app(
        db_path=tmp_path / "test_clashsense.db",
        templates_dir=tmp_path / "templates",
    )
    with TestClient(app) as c:
        yield c


def test_core_scenario_sequence_and_revalidation(client: TestClient) -> None:
    # Initial state has 5 elixir and [Valkyrie, Fireball, Knight, Archers]
    r0 = client.get("/api/state").json()
    assert r0["game_state"]["elixir"] == 5.0
    assert [c["name"] for c in r0["game_state"]["cards"]] == [
        "Valkyrie",
        "Fireball",
        "Knight",
        "Archers",
    ]

    # Core scenario: Valkyrie (4) executes, Fireball (4) queues with 1 remaining elixir
    resp = client.post(
        "/api/commands",
        json={"text": "Drop Valkyrie in the middle, then Fireball the right bridge."},
    )
    assert resp.status_code == 200
    data = resp.json()
    actions = data["actions"]
    assert len(actions) == 2

    valk_action, fb_action = actions[0], actions[1]
    assert valk_action["card"] == "Valkyrie"
    assert valk_action["location"] == "center"
    assert valk_action["state"] == "EXECUTED"
    assert fb_action["card"] == "Fireball"
    assert fb_action["location"] == "right_bridge"
    assert fb_action["state"] == "WAITING_FOR_ELIXIR"
    assert fb_action["estimated_wait_seconds"] > 0

    # Remaining elixir should now be 1.0
    assert data["game_state"]["elixir"] == 1.0

    # Simulate elixir reaching 4.0 -> scheduler revalidation triggers Fireball execution
    el_resp = client.post("/api/simulation/elixir", json={"elixir": 4.0})
    assert el_resp.status_code == 200
    assert el_resp.json()["game_state"]["elixir"] == 0.0

    hist = client.get("/api/commands").json()["history"]
    fb_updated = next(item for item in hist if item["id"] == fb_action["id"])
    assert fb_updated["state"] == "EXECUTED"


def test_unavailable_card_rejection_and_ambiguity_clarification(client: TestClient) -> None:
    # Hog Rider is not in initial 4-card hand
    r1 = client.post("/api/commands", json={"text": "Drop Hog Rider at the left bridge"})
    assert r1.status_code == 200
    a1 = r1.json()["actions"][0]
    assert a1["state"] == "REJECTED"
    assert "not currently available in your hand" in a1["rejection_reason"]
    assert "Valkyrie" in a1["rejection_reason"]

    # Ambiguous bridge reference triggers clarification
    r2 = client.post("/api/commands", json={"text": "Deploy Valkyrie on the bridge"})
    assert r2.status_code == 200
    a2 = r2.json()["actions"][0]
    assert a2["state"] == "AWAITING_CONFIRMATION"
    assert a2["clarification_question"] == "Did you mean left bridge or right bridge?"

    # Resolve clarification to right_bridge
    res = client.post(
        f"/api/commands/{a2['id']}/resolve",
        json={"location": "right_bridge", "confirm": True},
    )
    assert res.status_code == 200
    assert res.json()["action"]["state"] == "EXECUTED"
    assert res.json()["action"]["location"] == "right_bridge"


def test_spatial_troop_vs_spell_rules_and_low_confidence_guard(client: TestClient) -> None:
    # Troop is restricted to friendly half until enemy tower breaks
    r1 = client.post("/api/commands", json={"text": "Drop Valkyrie near enemy right tower"})
    assert r1.status_code == 200
    a1 = r1.json()["actions"][0]
    assert a1["state"] == "REJECTED"
    assert "restricted to your half" in a1["rejection_reason"]

    # ALL Spells (including Fireball & The Log) CAN be cast anywhere
    r2 = client.post("/api/commands", json={"text": "Fireball near enemy right tower"})
    assert r2.status_code == 200
    a2 = r2.json()["actions"][0]
    assert a2["state"] == "EXECUTED"

    # Put The Log in hand and verify it can also target enemy king tower
    client.post(
        "/api/simulation/hand",
        json={"slots": ["Valkyrie", "The Log", "Knight", "Archers"]},
    )
    client.post("/api/simulation/elixir", json={"elixir": 8.0})
    r_log = client.post("/api/commands", json={"text": "Cast The Log at enemy king tower"})
    assert r_log.status_code == 200
    assert r_log.json()["actions"][0]["state"] == "EXECUTED"

    # Breaking Enemy Right Tower unlocks Valkyrie near enemy right tower, while left remains locked
    client.post("/api/simulation/towers", json={"enemy_right_broken": True})
    r_unlocked = client.post("/api/commands", json={"text": "Drop Valkyrie near enemy right tower"})
    assert r_unlocked.status_code == 200
    assert r_unlocked.json()["actions"][0]["state"] == "EXECUTED"

    r_still_locked = client.post("/api/commands", json={"text": "Drop Knight near enemy left tower"})
    assert r_still_locked.status_code == 200
    assert r_still_locked.json()["actions"][0]["state"] == "REJECTED"

    # Low speech confidence never auto-executes
    client.post("/api/simulation/elixir", json={"elixir": 8.0})
    r3 = client.post(
        "/api/commands",
        json={"text": "Drop Knight in the center", "speech_confidence": 0.45},
    )
    assert r3.status_code == 200
    a3 = r3.json()["actions"][0]
    assert a3["state"] == "AWAITING_CONFIRMATION"


def test_custom_alias_and_opencv_vision_pipeline(client: TestClient) -> None:
    # Add custom voice alias
    al = client.post("/api/aliases", json={"alias": "spinny", "target_card": "Valkyrie"})
    assert al.status_code == 200
    r = client.post("/api/commands", json={"text": "Drop spinny in the middle"})
    assert r.status_code == 200
    assert r.json()["actions"][0]["card"] == "Valkyrie"
    assert r.json()["actions"][0]["state"] == "EXECUTED"

    # Arbitrary blank screenshot with no templates -> honestly reports Unknown
    blank = np.zeros((960, 540, 3), dtype=np.uint8)
    ok, buf = cv2.imencode(".png", blank)
    assert ok
    up = client.post(
        "/api/vision/analyze",
        files={"file": ("blank.png", buf.tobytes(), "image/png")},
        data={"source_mode": "uploaded"},
    )
    assert up.status_code == 200
    vis = up.json()["vision"]
    assert vis["source"] == "Uploaded screenshot"
    assert all(s["card_name"] == "Unknown" for s in vis["slots"])
    assert vis["elixir_estimate"] is None

    # Synthetic calibrated test frame with template registration -> OpenCV matches all 4 slots & elixir
    tf = client.post(
        "/api/vision/test-frame",
        json={
            "register_templates": True,
            "cards": ["Valkyrie", "Fireball", "Knight", "Archers"],
            "elixir": 7.0,
        },
    )
    assert tf.status_code == 200
    tf_vis = tf.json()["vision"]
    assert tf_vis["source"] == "Uploaded screenshot"
    assert [s["card_name"] for s in tf_vis["slots"]] == [
        "Valkyrie",
        "Fireball",
        "Knight",
        "Archers",
    ]
    assert tf_vis["elixir_estimate"] is not None
    assert abs(tf_vis["elixir_estimate"] - 7.0) <= 0.6


def test_websocket_and_duplicate_guard(client: TestClient) -> None:
    with client.websocket_connect("/ws") as ws:
        init_msg = ws.receive_json()
        assert init_msg["type"] == "init"
        assert init_msg["payload"]["game_state"]["elixir"] == 5.0

    # Duplicate command submitted immediately after execution should be blocked
    r1 = client.post("/api/commands", json={"text": "Drop Knight in the center"})
    assert r1.json()["actions"][0]["state"] == "EXECUTED"

    # Put Knight back in hand so only duplicate guard triggers
    client.post(
        "/api/simulation/hand",
        json={"slots": ["Valkyrie", "Fireball", "Knight", "Archers"]},
    )
    client.post("/api/simulation/elixir", json={"elixir": 6.0})
    r2 = client.post("/api/commands", json={"text": "Drop Knight in the center"})
    assert r2.json()["actions"][0]["state"] == "REJECTED"
    assert "Duplicate command prevented" in r2.json()["actions"][0]["rejection_reason"]

    # Root UI route serves built frontend instead of 404 Not Found
    root = client.get("/")
    assert root.status_code == 200
    assert "ClashSense AI" in root.text


def test_clash_royale_scenarios_and_arena_units(client: TestClient) -> None:
    sc_list = client.get("/api/scenarios").json()["scenarios"]
    assert len(sc_list) >= 4

    # Load Bridge Push scenario with auto_run=True
    loaded = client.post("/api/scenarios/bridge_push/load?start_simulation=false&auto_run=true")
    assert loaded.status_code == 200
    payload = loaded.json()
    assert payload["scenario"]["id"] == "bridge_push"
    gs = payload["game_state"]
    assert gs["elixir"] == 1.0
    # Valkyrie spawned as friendly unit in arena
    assert any(u["name"] == "Valkyrie" and u["team"] == "friendly" for u in gs["units"])
    # Fireball queued for right bridge
    actions = payload["command_result"]["actions"]
    assert actions[0]["state"] == "EXECUTED"
    assert actions[1]["state"] == "WAITING_FOR_ELIXIR"
    assert actions[1]["location"] == "right_bridge"

    # Verify two-tap sequence (card slot center -> arena target) is recorded
    tap_seq = actions[0]["execution_result"]["tap_sequence"]
    assert len(tap_seq) == 2
    assert tap_seq[0]["step"] == "select_card"
    assert tap_seq[1]["step"] == "deploy_arena"

    # Execution adapter switching & ADB status probe work cleanly
    st = client.get("/api/execution/status").json()["execution_adapter"]
    assert st["mode"] == "mock_simulation"
    assert "adb_status" in st
    sw = client.post("/api/execution/mode", json={"mode": "adb_android"})
    assert sw.status_code == 200
    assert sw.json()["execution_adapter"]["mode"] == "adb_android"
    client.post("/api/execution/mode", json={"mode": "mock_simulation"})


def test_live_match_and_natural_voice_variations(client: TestClient) -> None:
    # Start Live Match
    m = client.post("/api/match/start")
    assert m.status_code == 200
    gs = m.json()["game_state"]
    assert gs["match"]["active"] is True
    assert gs["match"]["next_card"] == "Zap"
    assert len(gs["units"]) >= 2

    # Natural messy voice callouts parse cleanly without false rejections
    client.post("/api/simulation/elixir", json={"elixir": 9.0})
    r1 = client.post("/api/commands", json={"text": "Drop walkyrie in the front please!"})
    assert r1.status_code == 200
    assert r1.json()["actions"][0]["card"] == "Valkyrie"
    assert r1.json()["actions"][0]["location"] == "center"
    assert r1.json()["actions"][0]["state"] == "EXECUTED"

    # Spell cast using natural top-right phrasing
    r2 = client.post("/api/commands", json={"text": "Fireball top right."})
    assert r2.status_code == 200
    assert r2.json()["actions"][0]["card"] == "Fireball"
    assert r2.json()["actions"][0]["location"] == "near_enemy_right_tower"
    assert r2.json()["actions"][0]["state"] == "EXECUTED"
    assert len(r2.json()["game_state"]["spell_effects"]) >= 1

    # Resume Live Match cleanly restores simulation mode
    res = client.post("/api/match/resume")
    assert res.status_code == 200
    assert res.json()["game_state"]["source"] == "Simulation"
    assert res.json()["game_state"]["simulation_running"] is True


def test_astar_grid_and_back_right_tile_mapping(client: TestClient) -> None:
    from app.ecs_engine import LEFT_BRIDGE_COLS, RIGHT_BRIDGE_COLS, RIVER_ROWS, astar_path

    # Ground troop crossing from (9, 24) to (9, 6) MUST cross through one of the two bridges
    path = astar_path((9, 24), (9, 6), set())
    assert len(path) > 0
    river_crossings = [cell for cell in path if cell[1] in RIVER_ROWS]
    assert len(river_crossings) > 0
    for cx, _ in river_crossings:
        assert cx in LEFT_BRIDGE_COLS or cx in RIGHT_BRIDGE_COLS

    # "back right" maps to tile coordinates on player's side and produces SpawnCard event
    client.post("/api/simulation/elixir", json={"elixir": 8.0})
    r = client.post("/api/commands", json={"text": "Drop Knight back right"})
    assert r.status_code == 200
    act = r.json()["actions"][0]
    assert act["state"] == "EXECUTED"
    assert act["location"] == "near_friendly_right_tower"
    assert act["spatial"]["tile_x"] == 13.5
    assert act["spatial"]["tile_y"] > 17.0
    assert "SpawnCard(Knight," in act["execution_result"]["spawn_event"]
    assert act["command_working"] is True
    assert "Command Working" in act["status_message"]
    assert r.json()["analytics"]["success_rate_pct"] == 100.0

    # Test new waypoints (front_center works, unavailable card updates success_rate_pct to 50.0%)
    r_fc = client.post("/api/commands", json={"text": "Drop Archers at front center"})
    assert r_fc.status_code == 200
    assert r_fc.json()["actions"][0]["location"] == "front_center"
    assert r_fc.json()["actions"][0]["command_working"] is True

    r_fail = client.post("/api/commands", json={"text": "Drop Mega Knight left back"})
    assert r_fail.status_code == 200
    fail_act = r_fail.json()["actions"][0]
    assert fail_act["command_working"] is False
    assert "Command Not Working" in fail_act["status_message"]
    assert r_fail.json()["analytics"]["success_rate_pct"] < 100.0

