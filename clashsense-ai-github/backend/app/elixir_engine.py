"""Predictive Elixir Intelligence & Game-State Management Engine."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Dict, List, Literal, Optional, Set, Tuple
import math
import random
import time
import uuid

from .card_db import CardDatabase
from .ecs_engine import (
    ECSEntity,
    GRID_HEIGHT,
    GRID_WIDTH,
    ProjectileEntity,
    SpawnCardEvent,
    astar_path,
    get_archetype,
    norm_to_tile,
    tile_to_norm,
)
from .models import (
    ArenaInfo,
    CardDefinition,
    CardSlotState,
    CardType,
    GameState,
    InputSource,
    MatchState,
    ProjectileInfo,
    SpellEffect,
    TowerStatus,
    UnitInfo,
    utc_now_iso,
)

# Clash Royale standard elixir regeneration interval: 2.8 seconds per 1 elixir (1x speed)
BASE_SECONDS_PER_ELIXIR = 2.8

DEFAULT_SIMULATION_DECK = [
    "Valkyrie",
    "Fireball",
    "Knight",
    "Archers",
    "Zap",
    "Hog Rider",
    "Musketeer",
    "Cannon",
]


class ElixirAndStateEngine:
    """Manages live/simulated GameState, elixir regeneration estimation, card cycling, and affordability."""

    def __init__(self, card_db: CardDatabase) -> None:
        self.card_db = card_db
        self._deck: List[str] = list(DEFAULT_SIMULATION_DECK)
        self._last_regen_monotonic = time.monotonic()
        self._last_enemy_spawn_monotonic = time.monotonic()
        self._spawn_queue: List[SpawnCardEvent] = []
        self._projectiles: List[ProjectileEntity] = []
        self._attack_cooldowns: Dict[str, float] = {}
        self._state = self._build_initial_state()

    def _build_slot(self, slot_num: int, card_name: str, confidence: float = 1.0) -> CardSlotState:
        card = self.card_db.get(card_name)
        if not card:
            return CardSlotState(
                slot=slot_num,
                name="Unknown",
                cost=None,
                card_type=None,
                confidence=confidence,
                available=False,
            )
        return CardSlotState(
            slot=slot_num,
            name=card.name,
            cost=card.cost,
            card_type=card.card_type,
            confidence=confidence,
            available=True,
        )

    def _build_initial_state(self) -> GameState:
        hand = [self._build_slot(i + 1, self._deck[i], 1.0) for i in range(4)]
        return GameState(
            source=InputSource.SIMULATION.value,
            timestamp=utc_now_iso(),
            elixir=5.0,
            detected_elixir=None,
            estimated_elixir=5.0,
            elixir_source="simulation",
            max_elixir=10,
            regen_multiplier=1.0,
            cards=hand,
            arena=ArenaInfo(
                width=1.0,
                height=1.0,
                screen_width=1080,
                screen_height=1920,
                calibrated=True,
                calibration_mode="simulated_calibration",
            ),
            units=[],
            match=MatchState(
                active=False,
                time_remaining_sec=180.0,
                next_card=self._deck[4] if len(self._deck) > 4 else None,
            ),
            detection_status="simulation",
            simulation_running=False,
            elixir_ground_truth=5.0,
        )

    def reset(self, simulation_running: bool = False) -> GameState:
        self._deck = list(DEFAULT_SIMULATION_DECK)
        self._last_regen_monotonic = time.monotonic()
        self._last_enemy_spawn_monotonic = time.monotonic()
        self._spawn_queue.clear()
        self._projectiles.clear()
        self._attack_cooldowns.clear()
        self._state = self._build_initial_state()
        self._state.simulation_running = simulation_running
        return self.get_state()

    def _create_unit_info(
        self,
        name: str,
        team: Literal["friendly", "enemy"],
        norm_x: float,
        norm_y: float,
        unit_id: Optional[str] = None,
    ) -> UnitInfo:
        arch = get_archetype(name)
        tx, ty = norm_to_tile(norm_x, norm_y)
        nx, ny = tile_to_norm(tx, ty)
        return UnitInfo(
            id=unit_id or f"u_{str(uuid.uuid4())[:6]}",
            name=name,
            team=team,
            x=nx,
            y=ny,
            tile_x=tx,
            tile_y=ty,
            confidence=1.0,
            hp=arch.hp,
            max_hp=arch.hp,
            engaged=False,
            fsm_state="IDLE",
            is_flying=arch.is_flying,
            target_type=arch.target_type,
        )

    def enqueue_spawn(
        self, card_id: str, tile_x: float, tile_y: float, team: Literal["friendly", "enemy"] = "friendly"
    ) -> None:
        """Inject a SpawnCard(card_id, x, y) event into the fixed-tick RTS game loop queue."""
        self._spawn_queue.append(
            SpawnCardEvent(card_id=card_id, tile_x=tile_x, tile_y=tile_y, team=team)
        )

    def _drain_spawn_queue(self) -> None:
        while self._spawn_queue:
            ev = self._spawn_queue.pop(0)
            nx, ny = tile_to_norm(ev.tile_x, ev.tile_y)
            self._state.units.append(
                self._create_unit_info(name=ev.card_id, team=ev.team, norm_x=nx, norm_y=ny)
            )

    def start_live_match(self) -> GameState:
        """Start a full live Clash Royale match with clock, enemy AI opponent, and tower combat."""
        self.reset(simulation_running=True)
        self._state.match.active = True
        self._state.match.enemy_ai_enabled = True
        self._state.match.time_remaining_sec = 180.0
        self._state.match.enemy_elixir = 5.0
        self._state.detection_status = "live_match"
        self._state.units = [
            self._create_unit_info("Knight", "enemy", 0.75, 0.33, unit_id=f"e_{str(uuid.uuid4())[:5]}"),
            self._create_unit_info("Archers", "enemy", 0.25, 0.28, unit_id=f"e_{str(uuid.uuid4())[:5]}"),
        ]
        self._last_enemy_spawn_monotonic = time.monotonic()
        return self.get_state()

    def resume_simulation_mode(self) -> GameState:
        """Return from uploaded-screenshot mode back to active simulation/live match cleanly."""
        self._last_regen_monotonic = time.monotonic()
        self._state.source = InputSource.SIMULATION.value
        self._state.simulation_running = True
        self._state.detection_status = "live_match" if self._state.match.active else "simulation_active"
        if any(s.name == "Unknown" for s in self._state.cards):
            self.set_simulation_hand(self._deck[:4])
        self._state.timestamp = utc_now_iso()
        return self.get_state()

    def set_simulation_running(self, running: bool) -> GameState:
        self._tick_elixir()
        self._state.simulation_running = running
        self._state.source = InputSource.SIMULATION.value
        self._state.detection_status = "simulation_active" if running else "simulation"
        self._state.timestamp = utc_now_iso()
        return self.get_state()

    def _tick_elixir(self) -> None:
        now = time.monotonic()
        dt = max(0.0, now - self._last_regen_monotonic)
        self._last_regen_monotonic = now

        # Regenerate elixir continuously when simulation is running (or in active estimation)
        if self._state.simulation_running:
            # Auto double-elixir during final 60s of live match
            if self._state.match.active:
                self._state.match.time_remaining_sec = max(
                    0.0, round(self._state.match.time_remaining_sec - dt, 2)
                )
                if self._state.match.time_remaining_sec <= 60.0 and self._state.regen_multiplier < 2.0:
                    self._state.regen_multiplier = 2.0

            rate_per_sec = self._state.regen_multiplier / BASE_SECONDS_PER_ELIXIR
            new_est = min(float(self._state.max_elixir), self._state.estimated_elixir + dt * rate_per_sec)
            self._state.estimated_elixir = round(new_est, 3)
            self._state.elixir = round(new_est, 2)
            self._state.elixir_ground_truth = round(new_est, 3)
            self._state.elixir_source = "simulation"
            self._state.timestamp = utc_now_iso()

            # Expire spell rings after 1.1s
            self._state.spell_effects = [
                fx for fx in self._state.spell_effects if (now - fx.created_at_mono) <= 1.1
            ]

            # Drain SpawnCard events injected by voice/player actions
            self._drain_spawn_queue()

            # Enemy AI opponent spawner during active Live Match
            if self._state.match.active and self._state.match.enemy_ai_enabled and not self._state.match.winner:
                self._tick_enemy_ai(now, dt, rate_per_sec)

            # Advance active mobile units along 18x32 A* paths and resolve FSM combat + projectiles
            self._advance_units(dt)
            self._advance_projectiles(dt)

    def _tick_enemy_ai(self, now: float, dt: float, rate_per_sec: float) -> None:
        m = self._state.match
        m.enemy_elixir = min(10.0, round(m.enemy_elixir + dt * rate_per_sec, 3))
        if now - self._last_enemy_spawn_monotonic < 5.2:
            return
        ai_options = [
            ("Hog Rider", 4, 0.36),
            ("Knight", 3, 0.30),
            ("Musketeer", 4, 0.28),
            ("Skeletons", 1, 0.35),
            ("Valkyrie", 4, 0.34),
            ("Wizard", 5, 0.27),
            ("Baby Dragon", 4, 0.30),
        ]
        affordable = [opt for opt in ai_options if m.enemy_elixir >= opt[1]]
        if not affordable:
            return
        name, cost, spawn_y = random.choice(affordable)
        lane_x = random.choice([0.25, 0.75])
        m.enemy_elixir = round(m.enemy_elixir - cost, 2)
        self._last_enemy_spawn_monotonic = now
        self._state.units.append(
            self._create_unit_info(name, "enemy", lane_x, spawn_y, unit_id=f"ai_{str(uuid.uuid4())[:5]}")
        )

    def _can_target(self, attacker_target_type: str, target_is_flying: bool) -> bool:
        if attacker_target_type == "both":
            return True
        if attacker_target_type == "ground":
            return not target_is_flying
        if attacker_target_type == "air":
            return target_is_flying
        return False

    def _building_obstacle_cells(self) -> Set[Tuple[int, int]]:
        cells: Set[Tuple[int, int]] = set()
        for u in self._state.units:
            arch = get_archetype(u.name)
            if arch.is_building and u.hp > 0:
                cells.add((int(round(u.tile_x)), int(round(u.tile_y))))
        return cells

    def _advance_units(self, dt: float) -> None:
        if not self._state.units or dt <= 0:
            return

        snapshot = list(self._state.units)
        blocked_buildings = self._building_obstacle_cells()

        for unit in self._state.units:
            if unit.hp <= 0:
                unit.fsm_state = "DEAD"
                continue

            arch = get_archetype(unit.name)
            unit.is_flying = arch.is_flying
            unit.target_type = arch.target_type
            tx, ty = norm_to_tile(unit.x, unit.y)
            unit.tile_x, unit.tile_y = tx, ty

            # Tick attack cooldown
            cd = max(0.0, self._attack_cooldowns.get(unit.id, 0.0) - dt)
            self._attack_cooldowns[unit.id] = cd

            # 1. Target Acquisition via Euclidean distance in 18x32 tile space
            opponents = [
                o
                for o in snapshot
                if o.team != unit.team
                and o.hp > 0
                and (
                    (arch.target_type == "buildings" and get_archetype(o.name).is_building)
                    or (arch.target_type != "buildings" and self._can_target(arch.target_type, get_archetype(o.name).is_flying))
                )
            ]

            unit.engaged = False
            target_unit: Optional[UnitInfo] = None
            goal_tx: float
            goal_ty: float

            if opponents:
                nearest = min(
                    opponents,
                    key=lambda o: math.hypot(o.tile_x - tx, o.tile_y - ty),
                )
                dist_tiles = math.hypot(nearest.tile_x - tx, nearest.tile_y - ty)
                if dist_tiles <= arch.aggro_radius:
                    target_unit = nearest

            if target_unit is not None:
                goal_tx, goal_ty = target_unit.tile_x, target_unit.tile_y
            else:
                # Default to nearest enemy Princess or King Tower
                bridge_x_norm = 0.25 if unit.x < 0.5 else 0.75
                if unit.team == "enemy":
                    if bridge_x_norm < 0.5 and self._state.towers.friendly_left_broken:
                        gx_norm, gy_norm = 0.50, 0.86
                    elif bridge_x_norm >= 0.5 and self._state.towers.friendly_right_broken:
                        gx_norm, gy_norm = 0.50, 0.86
                    else:
                        gx_norm, gy_norm = bridge_x_norm, 0.76
                else:
                    if bridge_x_norm < 0.5 and self._state.towers.enemy_left_broken:
                        gx_norm, gy_norm = 0.50, 0.14
                    elif bridge_x_norm >= 0.5 and self._state.towers.enemy_right_broken:
                        gx_norm, gy_norm = 0.50, 0.14
                    else:
                        gx_norm, gy_norm = bridge_x_norm, 0.24
                goal_tx, goal_ty = norm_to_tile(gx_norm, gy_norm)

            dist_to_goal = math.hypot(goal_tx - tx, goal_ty - ty)

            # 2. FSM Transition: ATTACKING when within attack_range
            if dist_to_goal <= arch.attack_range:
                unit.fsm_state = "ATTACKING"
                unit.engaged = True
                unit.waypoints = []
                if cd <= 0.0:
                    self._attack_cooldowns[unit.id] = arch.hit_speed
                    if target_unit is not None:
                        if arch.is_ranged:
                            gx_n, gy_n = tile_to_norm(goal_tx, goal_ty)
                            self._projectiles.append(
                                ProjectileEntity(
                                    id=f"p_{str(uuid.uuid4())[:5]}",
                                    name=unit.name,
                                    team=unit.team,
                                    x=unit.x,
                                    y=unit.y,
                                    target_x=gx_n,
                                    target_y=gy_n,
                                    target_id=target_unit.id,
                                    damage=arch.damage,
                                )
                            )
                        else:
                            target_unit.hp = max(0.0, round(target_unit.hp - arch.damage, 1))
                    else:
                        gx_n, gy_n = tile_to_norm(goal_tx, goal_ty)
                        if arch.is_ranged:
                            self._projectiles.append(
                                ProjectileEntity(
                                    id=f"p_{str(uuid.uuid4())[:5]}",
                                    name=unit.name,
                                    team=unit.team,
                                    x=unit.x,
                                    y=unit.y,
                                    target_x=gx_n,
                                    target_y=gy_n,
                                    target_id=None,
                                    damage=arch.damage,
                                )
                            )
                        else:
                            if unit.team == "friendly":
                                self._damage_enemy_tower_at(gx_n, gy_n, int(round(arch.damage)))
                            else:
                                self._damage_friendly_tower_at(gx_n, gy_n, int(round(arch.damage)))
                continue

            if arch.is_building or arch.speed <= 0.0:
                unit.fsm_state = "IDLE"
                unit.waypoints = []
                continue

            # 3. FSM Transition: MOVING via A* Pathfinding (ground) or direct flight (air)
            unit.fsm_state = "MOVING"
            if arch.is_flying:
                next_tx, next_ty = goal_tx, goal_ty
                gx_n, gy_n = tile_to_norm(goal_tx, goal_ty)
                unit.waypoints = [[gx_n, gy_n]]
            else:
                path_cells = astar_path(
                    (int(tx), int(ty)),
                    (int(goal_tx), int(goal_ty)),
                    blocked_buildings,
                )
                if path_cells:
                    # Smooth waypoint visualization (subsample up to 8 points)
                    unit.waypoints = [
                        list(tile_to_norm(cx + 0.5, cy + 0.5))
                        for cx, cy in path_cells[:10]
                    ]
                    next_tx = path_cells[0][0] + 0.5
                    next_ty = path_cells[0][1] + 0.5
                else:
                    next_tx, next_ty = goal_tx, goal_ty
                    unit.waypoints = []

            dx = next_tx - tx
            dy = next_ty - ty
            seg_dist = math.hypot(dx, dy)
            if seg_dist > 1e-4:
                step_tiles = min(seg_dist, arch.speed * min(dt, 0.25))
                new_tx = tx + (dx / seg_dist) * step_tiles
                new_ty = ty + (dy / seg_dist) * step_tiles
                unit.tile_x = round(new_tx, 2)
                unit.tile_y = round(new_ty, 2)
                unit.x, unit.y = tile_to_norm(new_tx, new_ty)

        # Tower defensive fire against opposing units within range
        self._apply_tower_defense_fire(dt)
        self._state.units = [u for u in self._state.units if u.hp > 0]
        self._sync_crowns_and_winner()

    def _advance_projectiles(self, dt: float) -> None:
        if not self._projectiles:
            self._state.projectiles = []
            return
        remaining: List[ProjectileEntity] = []
        units_by_id = {u.id: u for u in self._state.units}

        for proj in self._projectiles:
            if proj.target_id and proj.target_id in units_by_id:
                tgt = units_by_id[proj.target_id]
                proj.target_x = tgt.x
                proj.target_y = tgt.y

            dx = proj.target_x - proj.x
            dy = proj.target_y - proj.y
            dist_norm = math.hypot(dx, dy)
            step_norm = (proj.speed / GRID_HEIGHT) * min(dt, 0.25)

            if dist_norm <= max(0.02, step_norm):
                if proj.target_id and proj.target_id in units_by_id:
                    tgt = units_by_id[proj.target_id]
                    tgt.hp = max(0.0, round(tgt.hp - proj.damage, 1))
                elif proj.target_id is None:
                    if proj.team == "friendly":
                        self._damage_enemy_tower_at(proj.target_x, proj.target_y, int(round(proj.damage)))
                    else:
                        self._damage_friendly_tower_at(proj.target_x, proj.target_y, int(round(proj.damage)))
            else:
                proj.x = round(proj.x + (dx / dist_norm) * step_norm, 4)
                proj.y = round(proj.y + (dy / dist_norm) * step_norm, 4)
                remaining.append(proj)

        self._projectiles = remaining
        self._state.units = [u for u in self._state.units if u.hp > 0]
        self._state.projectiles = [
            ProjectileInfo(
                id=p.id,
                name=p.name,
                team=p.team,
                x=p.x,
                y=p.y,
                target_x=p.target_x,
                target_y=p.target_y,
            )
            for p in self._projectiles
        ]

    def _apply_tower_defense_fire(self, dt: float) -> None:
        t = self._state.towers
        tower_positions = [
            ("friendly", 0.25, 0.76, not t.friendly_left_broken),
            ("friendly", 0.75, 0.76, not t.friendly_right_broken),
            ("friendly", 0.50, 0.86, not t.friendly_king_broken),
            ("enemy", 0.25, 0.24, not t.enemy_left_broken),
            ("enemy", 0.75, 0.24, not t.enemy_right_broken),
            ("enemy", 0.50, 0.12, not t.enemy_king_broken),
        ]
        for team, tx, ty, alive in tower_positions:
            if not alive:
                continue
            in_range = [
                u
                for u in self._state.units
                if u.team != team and u.hp > 0 and math.hypot(u.x - tx, u.y - ty) <= 0.21
            ]
            if in_range:
                target = min(in_range, key=lambda u: math.hypot(u.x - tx, u.y - ty))
                target.hp = max(0.0, round(target.hp - 36.0 * dt, 1))

    def _damage_friendly_tower_at(self, tx: float, ty: float, dmg: int) -> None:
        if dmg <= 0:
            return
        t = self._state.towers
        if tx < 0.4 and ty > 0.65 and not t.friendly_left_broken:
            t.friendly_left_hp = max(0, t.friendly_left_hp - dmg)
            if t.friendly_left_hp == 0:
                t.friendly_left_broken = True
        elif tx > 0.6 and ty > 0.65 and not t.friendly_right_broken:
            t.friendly_right_hp = max(0, t.friendly_right_hp - dmg)
            if t.friendly_right_hp == 0:
                t.friendly_right_broken = True
        elif 0.35 <= tx <= 0.65 and ty > 0.78 and not t.friendly_king_broken:
            t.friendly_king_hp = max(0, t.friendly_king_hp - dmg)
            if t.friendly_king_hp == 0:
                t.friendly_king_broken = True

    def _sync_crowns_and_winner(self) -> None:
        t = self._state.towers
        m = self._state.match
        m.friendly_crowns = (
            3
            if t.enemy_king_broken
            else int(t.enemy_left_broken) + int(t.enemy_right_broken)
        )
        m.enemy_crowns = (
            3
            if t.friendly_king_broken
            else int(t.friendly_left_broken) + int(t.friendly_right_broken)
        )
        if m.active:
            if t.enemy_king_broken:
                m.winner = "Friendly Victory (3 Crowns)"
                m.active = False
            elif t.friendly_king_broken:
                m.winner = "Opponent Victory (3 Crowns)"
                m.active = False
            elif m.time_remaining_sec <= 0.0:
                m.active = False
                if m.friendly_crowns > m.enemy_crowns:
                    m.winner = f"Friendly Victory ({m.friendly_crowns}-{m.enemy_crowns})"
                elif m.enemy_crowns > m.friendly_crowns:
                    m.winner = f"Opponent Victory ({m.friendly_crowns}-{m.enemy_crowns})"
                else:
                    m.winner = "Draw"

    def tick(self) -> GameState:
        self._tick_elixir()
        return self.get_state()

    def get_state(self) -> GameState:
        return self._state.model_copy(deep=True)

    def get_state_age_seconds(self) -> float:
        try:
            dt = datetime.fromisoformat(self._state.timestamp)
            return max(0.0, (datetime.now(timezone.utc) - dt).total_seconds())
        except Exception:
            return 0.0

    def set_simulation_elixir(
        self, elixir: float, regen_multiplier: Optional[float] = None
    ) -> GameState:
        self._last_regen_monotonic = time.monotonic()
        clamped = round(max(0.0, min(float(self._state.max_elixir), elixir)), 2)
        self._state.elixir = clamped
        self._state.estimated_elixir = clamped
        self._state.elixir_ground_truth = clamped
        self._state.elixir_source = "simulation"
        if regen_multiplier is not None:
            self._state.regen_multiplier = regen_multiplier
        self._state.timestamp = utc_now_iso()
        return self.get_state()

    def set_simulation_hand(self, card_names: List[str]) -> GameState:
        slots: List[CardSlotState] = []
        for idx, name in enumerate(card_names[:4], start=1):
            slots.append(self._build_slot(idx, name, 1.0))
        self._state.cards = slots
        # Sync deck head with new hand
        remaining = [c for c in self._deck if c not in [s.name for s in slots]]
        for c in DEFAULT_SIMULATION_DECK:
            if c not in [s.name for s in slots] and c not in remaining:
                remaining.append(c)
        self._deck = [s.name for s in slots] + remaining
        self._state.source = InputSource.SIMULATION.value
        self._state.detection_status = (
            "simulation_active" if self._state.simulation_running else "simulation"
        )
        self._state.timestamp = utc_now_iso()
        return self.get_state()

    def apply_vision_state(
        self,
        source: str,
        elixir_estimate: Optional[float],
        slots: List[CardSlotState],
        calibrated: bool,
        screen_width: int,
        screen_height: int,
    ) -> GameState:
        self._last_regen_monotonic = time.monotonic()
        self._state.source = source
        self._state.simulation_running = False
        self._state.detection_status = (
            "calibrated_detection" if calibrated else "calibration_required"
        )
        self._state.cards = slots
        self._state.arena = ArenaInfo(
            width=1.0,
            height=1.0,
            screen_width=screen_width,
            screen_height=screen_height,
            calibrated=calibrated,
            calibration_mode="vision_calibrated" if calibrated else "uncalibrated",
        )
        if elixir_estimate is not None:
            self._state.detected_elixir = round(elixir_estimate, 2)
            self._state.estimated_elixir = round(elixir_estimate, 2)
            self._state.elixir = round(elixir_estimate, 2)
            self._state.elixir_source = "detected"
        else:
            self._state.detected_elixir = None
            self._state.elixir_source = "estimated"
        self._state.timestamp = utc_now_iso()
        return self.get_state()

    def find_card_in_hand(self, card_name: str) -> Optional[CardSlotState]:
        for slot in self._state.cards:
            if slot.available and slot.name.lower() == card_name.lower():
                return slot
        return None

    def available_card_names(self) -> List[str]:
        return [s.name for s in self._state.cards if s.available and s.name != "Unknown"]

    def can_afford(self, cost: int) -> Tuple[bool, float]:
        self._tick_elixir()
        current = self._state.elixir
        if current + 1e-6 >= cost:
            return True, 0.0
        deficit = cost - current
        seconds_per_elixir = BASE_SECONDS_PER_ELIXIR / max(0.5, self._state.regen_multiplier)
        wait_seconds = round(deficit * seconds_per_elixir, 2)
        return False, wait_seconds

    def deduct_and_cycle_card(self, card_name: str, cost: int) -> GameState:
        """Deduct elixir after accepted/executed action and cycle played card in simulation mode."""
        self._tick_elixir()
        new_elixir = max(0.0, round(self._state.elixir - cost, 2))
        self._state.elixir = new_elixir
        self._state.estimated_elixir = new_elixir
        if self._state.elixir_ground_truth is not None:
            self._state.elixir_ground_truth = max(
                0.0, round(self._state.elixir_ground_truth - cost, 2)
            )

        # In simulation mode, cycle played card to back of deck and draw next card
        if self._state.source == InputSource.SIMULATION.value:
            for idx, slot in enumerate(self._state.cards):
                if slot.name.lower() == card_name.lower():
                    if len(self._deck) > 4:
                        next_card = self._deck[4]
                        self._deck.pop(4)
                        self._deck.append(slot.name)
                        self._deck[idx] = next_card
                        self._state.cards[idx] = self._build_slot(slot.slot, next_card, 1.0)
                        self._state.match.next_card = self._deck[4]
                    break

        self._state.timestamp = utc_now_iso()
        return self.get_state()

    def _damage_enemy_tower_at(self, tx: float, ty: float, dmg: int) -> None:
        if dmg <= 0:
            return
        t = self._state.towers
        if tx < 0.4 and ty < 0.35 and not t.enemy_left_broken:
            t.enemy_left_hp = max(0, t.enemy_left_hp - dmg)
            if t.enemy_left_hp == 0:
                t.enemy_left_broken = True
        elif tx > 0.6 and ty < 0.35 and not t.enemy_right_broken:
            t.enemy_right_hp = max(0, t.enemy_right_hp - dmg)
            if t.enemy_right_hp == 0:
                t.enemy_right_broken = True
        elif 0.35 <= tx <= 0.65 and ty < 0.22 and not t.enemy_king_broken:
            t.enemy_king_hp = max(0, t.enemy_king_hp - dmg)
            if t.enemy_king_hp == 0:
                t.enemy_king_broken = True

    def set_towers(
        self,
        enemy_left_broken: Optional[bool] = None,
        enemy_right_broken: Optional[bool] = None,
        enemy_king_broken: Optional[bool] = None,
    ) -> GameState:
        t = self._state.towers
        if enemy_left_broken is not None:
            t.enemy_left_broken = enemy_left_broken
            t.enemy_left_hp = 0 if enemy_left_broken else 2500
        if enemy_right_broken is not None:
            t.enemy_right_broken = enemy_right_broken
            t.enemy_right_hp = 0 if enemy_right_broken else 2500
        if enemy_king_broken is not None:
            t.enemy_king_broken = enemy_king_broken
            t.enemy_king_hp = 0 if enemy_king_broken else 4000
        self._state.timestamp = utc_now_iso()
        return self.get_state()

    def set_units(self, units: List[UnitInfo]) -> GameState:
        hydrated: List[UnitInfo] = []
        for u in units:
            item = self._create_unit_info(u.name, u.team, u.x, u.y, unit_id=u.id)
            hydrated.append(item)
        self._state.units = hydrated
        self._state.timestamp = utc_now_iso()
        return self.get_state()

    def apply_executed_card_to_arena(
        self, card_def: CardDefinition, norm_x: float, norm_y: float
    ) -> None:
        """Spawn deployed unit or apply spell area impact on simulated arena units."""
        if self._state.source != InputSource.SIMULATION.value:
            return
        if card_def.card_type == CardType.SPELL:
            # Add visual spell ring effect
            self._state.spell_effects.append(
                SpellEffect(
                    id=f"fx_{str(uuid.uuid4())[:5]}",
                    name=card_def.name,
                    x=round(norm_x, 3),
                    y=round(norm_y, 3),
                    radius=0.14,
                    created_at_mono=time.monotonic(),
                )
            )
            # Remove enemy units caught within spell splash radius
            self._state.units = [
                u
                for u in self._state.units
                if u.team != "enemy"
                or math.hypot(u.x - norm_x, u.y - norm_y) > 0.14
            ]
            # Spells also damage enemy towers within radius
            for tx, ty in ((0.25, 0.24), (0.75, 0.24), (0.50, 0.12)):
                if math.hypot(tx - norm_x, ty - norm_y) <= 0.14:
                    self._damage_enemy_tower_at(tx, ty, 450)
            self._sync_crowns_and_winner()
        else:
            tx, ty = norm_to_tile(norm_x, norm_y)
            # Enqueue SpawnCard event AND immediately hydrate unit so synchronous callers/tests see it right away
            self._state.units.append(
                self._create_unit_info(card_def.name, "friendly", norm_x, norm_y)
            )

    def estimate_wait_for_cost(self, cost: int) -> float:
        _, wait = self.can_afford(cost)
        return wait
