"""Prebuilt tactical Clash Royale game scenarios for testing and demonstrating ClashSense AI."""

from __future__ import annotations

from typing import Dict, List
from pydantic import BaseModel

from .models import UnitInfo


class ClashScenario(BaseModel):
    id: str
    title: str
    subtitle: str
    difficulty: str
    hand: List[str]
    elixir: float
    regen_multiplier: float
    suggested_command: str
    tactical_goal: str
    units: List[UnitInfo]


CLASH_SCENARIOS: Dict[str, ClashScenario] = {
    "bridge_push": ClashScenario(
        id="bridge_push",
        title="Right Bridge Push & Counter",
        subtitle="Core multimodal + elixir queue scenario (1x Elixir)",
        difficulty="Standard",
        hand=["Valkyrie", "Fireball", "Knight", "Archers"],
        elixir=5.0,
        regen_multiplier=1.0,
        suggested_command="Drop Valkyrie in the middle, then Fireball the right bridge.",
        tactical_goal=(
            "Valkyrie (4 elixir) deploys immediately at Center to pull/tank incoming center swarm, "
            "leaving 1 elixir. Fireball (4 elixir) queues in WAITING_FOR_ELIXIR and auto-executes "
            "on the Right Bridge once elixir regenerates to 4.0 and card availability revalidates."
        ),
        units=[
            UnitInfo(id="e1", name="Hog Rider", team="enemy", x=0.75, y=0.44, confidence=0.95),
            UnitInfo(id="e2", name="Musketeer", team="enemy", x=0.76, y=0.36, confidence=0.92),
            UnitInfo(id="e3", name="Skeletons", team="enemy", x=0.52, y=0.46, confidence=0.89),
        ],
    ),
    "double_elixir_beatdown": ClashScenario(
        id="double_elixir_beatdown",
        title="2x Elixir Mega Knight Beatdown Defense",
        subtitle="Heavy counter-push with 2x elixir regeneration",
        difficulty="Tactical",
        hand=["P.E.K.K.A", "Electro Wizard", "Zap", "Baby Dragon"],
        elixir=6.0,
        regen_multiplier=2.0,
        suggested_command="Drop P.E.K.K.A near friendly left tower, then Zap the left bridge.",
        tactical_goal=(
            "Tests rapid 2x elixir prediction: P.E.K.K.A (7 elixir) waits briefly from 6.0 -> 7.0, "
            "executes near Friendly Left Tower, and Zap (2 elixir) follows up at the Left Bridge."
        ),
        units=[
            UnitInfo(id="e4", name="Mega Knight", team="enemy", x=0.25, y=0.46, confidence=0.96),
            UnitInfo(id="e5", name="Wizard", team="enemy", x=0.24, y=0.35, confidence=0.93),
            UnitInfo(id="f1", name="Cannon", team="friendly", x=0.48, y=0.68, confidence=1.0),
        ],
    ),
    "spell_swarm_defense": ClashScenario(
        id="spell_swarm_defense",
        title="Goblin Barrel & Split-Lane Defense",
        subtitle="Tests spell anywhere-deploy vs building placement rules",
        difficulty="Precision",
        hand=["Arrows", "Cannon", "The Log", "Ice Spirit"],
        elixir=4.0,
        regen_multiplier=1.0,
        suggested_command="Cast Arrows near friendly right tower, then deploy Cannon in the center.",
        tactical_goal=(
            "Arrows (3 elixir) clears the Goblin Barrel around the Friendly Right Tower immediately, "
            "while Cannon (3 elixir) queues until 3.0 elixir regenerates to kite the left-lane push."
        ),
        units=[
            UnitInfo(id="e6", name="Goblin Barrel", team="enemy", x=0.76, y=0.73, confidence=0.94),
            UnitInfo(id="e7", name="Hog Rider", team="enemy", x=0.25, y=0.48, confidence=0.95),
        ],
    ),
    "safety_guard_challenge": ClashScenario(
        id="safety_guard_challenge",
        title="Hand-Check & Zone Safety Challenge",
        subtitle="Demonstrates confidence-aware rejection & recovery",
        difficulty="Safety Test",
        hand=["Knight", "Fireball", "Archers", "Zap"],
        elixir=5.0,
        regen_multiplier=1.0,
        suggested_command="Drop Valkyrie at the left bridge",
        tactical_goal=(
            "Valkyrie is intentionally NOT in hand. ClashSense AI blocks blind execution and explains "
            "available cards. Follow up with: 'Drop Knight in the left lane, then Fireball near enemy left tower.'"
        ),
        units=[
            UnitInfo(id="e8", name="Hog Rider", team="enemy", x=0.25, y=0.53, confidence=0.97),
            UnitInfo(id="e9", name="Archers", team="enemy", x=0.23, y=0.39, confidence=0.91),
        ],
    ),
}


def list_scenarios() -> List[ClashScenario]:
    return list(CLASH_SCENARIOS.values())


def get_scenario(scenario_id: str) -> ClashScenario:
    if scenario_id not in CLASH_SCENARIOS:
        raise KeyError(f"Scenario '{scenario_id}' not found.")
    return CLASH_SCENARIOS[scenario_id]
