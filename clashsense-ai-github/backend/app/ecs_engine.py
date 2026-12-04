"""18x32 Grid Entity-Component System (ECS) with A* Pathfinding, Troop FSM, and Projectiles."""

from __future__ import annotations

import heapq
import math
import uuid
from dataclasses import dataclass, field
from typing import Dict, List, Literal, Optional, Set, Tuple

GRID_WIDTH = 18
GRID_HEIGHT = 32
RIVER_ROWS = (15, 16)
LEFT_BRIDGE_COLS = (3, 4)
RIGHT_BRIDGE_COLS = (13, 14)

FSMState = Literal["IDLE", "MOVING", "ATTACKING", "DEAD"]
TargetType = Literal["ground", "air", "both", "buildings"]


@dataclass(frozen=True)
class UnitArchetype:
    name: str
    hp: float
    speed: float          # tiles per second
    attack_range: float   # tiles
    aggro_radius: float   # tiles
    damage: float
    hit_speed: float      # seconds per attack
    target_type: TargetType
    is_flying: bool = False
    is_building: bool = False
    is_ranged: bool = False


ARCHETYPES: Dict[str, UnitArchetype] = {
    "Valkyrie": UnitArchetype("Valkyrie", hp=260, speed=2.1, attack_range=1.3, aggro_radius=5.5, damage=48, hit_speed=1.3, target_type="ground"),
    "Knight": UnitArchetype("Knight", hp=240, speed=2.1, attack_range=1.2, aggro_radius=5.5, damage=36, hit_speed=1.1, target_type="ground"),
    "Archers": UnitArchetype("Archers", hp=110, speed=2.2, attack_range=5.0, aggro_radius=6.0, damage=24, hit_speed=1.0, target_type="both", is_ranged=True),
    "Hog Rider": UnitArchetype("Hog Rider", hp=250, speed=3.2, attack_range=1.2, aggro_radius=9.5, damage=55, hit_speed=1.4, target_type="buildings"),
    "Musketeer": UnitArchetype("Musketeer", hp=140, speed=2.0, attack_range=6.0, aggro_radius=6.5, damage=40, hit_speed=1.1, target_type="both", is_ranged=True),
    "Mini P.E.K.K.A": UnitArchetype("Mini P.E.K.K.A", hp=220, speed=2.7, attack_range=1.2, aggro_radius=5.5, damage=88, hit_speed=1.6, target_type="ground"),
    "P.E.K.K.A": UnitArchetype("P.E.K.K.A", hp=520, speed=1.4, attack_range=1.4, aggro_radius=5.5, damage=120, hit_speed=1.8, target_type="ground"),
    "Giant": UnitArchetype("Giant", hp=540, speed=1.4, attack_range=1.3, aggro_radius=9.5, damage=45, hit_speed=1.5, target_type="buildings"),
    "Skeletons": UnitArchetype("Skeletons", hp=65, speed=2.8, attack_range=1.1, aggro_radius=5.5, damage=18, hit_speed=0.9, target_type="ground"),
    "Ice Spirit": UnitArchetype("Ice Spirit", hp=70, speed=3.2, attack_range=1.5, aggro_radius=6.0, damage=30, hit_speed=1.0, target_type="both"),
    "Miner": UnitArchetype("Miner", hp=210, speed=2.5, attack_range=1.2, aggro_radius=5.5, damage=34, hit_speed=1.2, target_type="ground"),
    "Baby Dragon": UnitArchetype("Baby Dragon", hp=230, speed=2.4, attack_range=3.6, aggro_radius=5.5, damage=34, hit_speed=1.3, target_type="both", is_flying=True, is_ranged=True),
    "Wizard": UnitArchetype("Wizard", hp=145, speed=2.0, attack_range=5.5, aggro_radius=6.0, damage=52, hit_speed=1.4, target_type="both", is_ranged=True),
    "Witch": UnitArchetype("Witch", hp=150, speed=2.0, attack_range=5.2, aggro_radius=6.0, damage=30, hit_speed=1.1, target_type="both", is_ranged=True),
    "Cannon": UnitArchetype("Cannon", hp=220, speed=0.0, attack_range=5.5, aggro_radius=5.5, damage=36, hit_speed=0.9, target_type="ground", is_building=True, is_ranged=True),
    "Tesla": UnitArchetype("Tesla", hp=230, speed=0.0, attack_range=5.5, aggro_radius=5.5, damage=40, hit_speed=1.1, target_type="both", is_building=True, is_ranged=True),
    "Mega Knight": UnitArchetype("Mega Knight", hp=560, speed=1.7, attack_range=1.4, aggro_radius=6.0, damage=65, hit_speed=1.6, target_type="ground"),
    "Electro Wizard": UnitArchetype("Electro Wizard", hp=150, speed=2.4, attack_range=5.0, aggro_radius=6.0, damage=38, hit_speed=1.5, target_type="both", is_ranged=True),
    "Balloon": UnitArchetype("Balloon", hp=290, speed=1.9, attack_range=1.2, aggro_radius=9.5, damage=110, hit_speed=2.4, target_type="buildings", is_flying=True),
    "Goblin Barrel": UnitArchetype("Goblin Barrel", hp=95, speed=2.9, attack_range=1.1, aggro_radius=5.5, damage=26, hit_speed=1.0, target_type="ground"),
}


def get_archetype(name: str) -> UnitArchetype:
    return ARCHETYPES.get(
        name,
        UnitArchetype(name=name, hp=180, speed=2.0, attack_range=1.3, aggro_radius=5.5, damage=32, hit_speed=1.2, target_type="ground"),
    )


@dataclass
class SpawnCardEvent:
    card_id: str
    tile_x: float
    tile_y: float
    team: Literal["friendly", "enemy"] = "friendly"


@dataclass
class ProjectileEntity:
    id: str
    name: str
    team: Literal["friendly", "enemy"]
    x: float
    y: float
    target_x: float
    target_y: float
    target_id: Optional[str]
    damage: float
    speed: float = 14.0  # tiles per second


@dataclass
class ECSEntity:
    id: str
    name: str
    team: Literal["friendly", "enemy"]
    x: float
    y: float
    hp: float
    max_hp: float
    speed: float
    attack_range: float
    aggro_radius: float
    damage: float
    hit_speed: float
    target_type: TargetType
    is_flying: bool = False
    is_building: bool = False
    is_ranged: bool = False
    fsm_state: FSMState = "IDLE"
    target_id: Optional[str] = None
    waypoints: List[Tuple[int, int]] = field(default_factory=list)
    attack_cooldown: float = 0.0
    confidence: float = 1.0


def norm_to_tile(norm_x: float, norm_y: float) -> Tuple[float, float]:
    tx = max(0.5, min(GRID_WIDTH - 0.5, norm_x * GRID_WIDTH))
    ty = max(0.5, min(GRID_HEIGHT - 0.5, norm_y * GRID_HEIGHT))
    return round(tx, 2), round(ty, 2)


def tile_to_norm(tile_x: float, tile_y: float) -> Tuple[float, float]:
    nx = max(0.02, min(0.98, tile_x / GRID_WIDTH))
    ny = max(0.02, min(0.98, tile_y / GRID_HEIGHT))
    return round(nx, 4), round(ny, 4)


def is_walkable_tile(gx: int, gy: int, blocked_buildings: Set[Tuple[int, int]]) -> bool:
    if not (0 <= gx < GRID_WIDTH and 0 <= gy < GRID_HEIGHT):
        return False
    if gy in RIVER_ROWS:
        # Only left & right bridge columns cross the river
        if gx not in LEFT_BRIDGE_COLS and gx not in RIGHT_BRIDGE_COLS:
            return False
    if (gx, gy) in blocked_buildings:
        return False
    return True


def astar_path(
    start: Tuple[int, int],
    goal: Tuple[int, int],
    blocked_buildings: Set[Tuple[int, int]],
) -> List[Tuple[int, int]]:
    """Compute shortest 8-directional A* path on the 18x32 arena grid avoiding river & buildings."""
    sx = max(0, min(GRID_WIDTH - 1, start[0]))
    sy = max(0, min(GRID_HEIGHT - 1, start[1]))
    gx = max(0, min(GRID_WIDTH - 1, goal[0]))
    gy = max(0, min(GRID_HEIGHT - 1, goal[1]))

    start_cell = (sx, sy)
    goal_cell = (gx, gy)
    if start_cell == goal_cell:
        return []

    # Allow stepping onto goal even if goal sits on a building/tower tile
    blocked = set(blocked_buildings)
    blocked.discard(start_cell)
    blocked.discard(goal_cell)

    open_heap: List[Tuple[float, Tuple[int, int]]] = []
    heapq.heappush(open_heap, (0.0, start_cell))
    came_from: Dict[Tuple[int, int], Tuple[int, int]] = {}
    g_score: Dict[Tuple[int, int], float] = {start_cell: 0.0}
    closed: Set[Tuple[int, int]] = set()

    neighbors = [
        (1, 0, 1.0),
        (-1, 0, 1.0),
        (0, 1, 1.0),
        (0, -1, 1.0),
        (1, 1, 1.414),
        (1, -1, 1.414),
        (-1, 1, 1.414),
        (-1, -1, 1.414),
    ]

    iterations = 0
    while open_heap and iterations < 700:
        iterations += 1
        _, current = heapq.heappop(open_heap)
        if current == goal_cell:
            path: List[Tuple[int, int]] = []
            cur = current
            while cur in came_from:
                path.append(cur)
                cur = came_from[cur]
            path.reverse()
            return path

        if current in closed:
            continue
        closed.add(current)

        for dx, dy, step_cost in neighbors:
            nx, ny = current[0] + dx, current[1] + dy
            nxt = (nx, ny)
            if nxt in closed:
                continue
            if not is_walkable_tile(nx, ny, blocked):
                continue
            # Prevent diagonal corner-cutting across river edge
            if dx != 0 and dy != 0:
                if not (
                    is_walkable_tile(current[0] + dx, current[1], blocked)
                    and is_walkable_tile(current[0], current[1] + dy, blocked)
                ):
                    continue

            tentative_g = g_score[current] + step_cost
            if tentative_g < g_score.get(nxt, float("inf")):
                came_from[nxt] = current
                g_score[nxt] = tentative_g
                h = math.hypot(gx - nx, gy - ny)
                heapq.heappush(open_heap, (tentative_g + h, nxt))

    # Fallback direct bridge waypoint if goal unreachable
    return [goal_cell]
