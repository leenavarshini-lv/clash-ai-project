"""Natural-Language Spatial Intelligence Engine for ClashSense AI."""

from __future__ import annotations

import re
from typing import Dict, List, Optional, Tuple
import numpy as np

from .ecs_engine import norm_to_tile
from .models import (
    CalibrationConfig,
    CardDefinition,
    CardType,
    CustomLocationInput,
    SpatialCoordinate,
    TowerStatus,
)


# Explicit simulated calibration coordinates (normalized 0.0 -> 1.0 across arena)
DEFAULT_SIMULATED_LOCATIONS: Dict[str, Dict[str, object]] = {
    "left_bridge": {
        "label": "Left Bridge",
        "norm_x": 0.25,
        "norm_y": 0.50,
        "zone_type": "bridge",
        "aliases": ["left bridge", "west bridge", "bridge left"],
    },
    "right_bridge": {
        "label": "Right Bridge",
        "norm_x": 0.75,
        "norm_y": 0.50,
        "zone_type": "bridge",
        "aliases": ["right bridge", "east bridge", "bridge right"],
    },
    "center": {
        "label": "Center",
        "norm_x": 0.50,
        "norm_y": 0.58,
        "zone_type": "friendly_mid",
        "aliases": ["center", "middle", "mid", "center arena", "in the middle"],
    },
    "front_center": {
        "label": "Front Center (Anti-Hog)",
        "norm_x": 0.50,
        "norm_y": 0.53,
        "zone_type": "friendly_mid",
        "aliases": ["front center", "anti hog", "kiting center", "high center", "middle front"],
    },
    "left_lane": {
        "label": "Left Lane",
        "norm_x": 0.25,
        "norm_y": 0.64,
        "zone_type": "friendly_lane",
        "aliases": ["left lane", "left side", "left"],
    },
    "right_lane": {
        "label": "Right Lane",
        "norm_x": 0.75,
        "norm_y": 0.64,
        "zone_type": "friendly_lane",
        "aliases": ["right lane", "right side", "right"],
    },
    "left_back": {
        "label": "Left Back Corner",
        "norm_x": 0.16,
        "norm_y": 0.87,
        "zone_type": "backline",
        "aliases": ["left back", "back left corner", "behind left tower", "left corner"],
    },
    "right_back": {
        "label": "Right Back Corner",
        "norm_x": 0.84,
        "norm_y": 0.87,
        "zone_type": "backline",
        "aliases": ["right back", "back right corner", "behind right tower", "right corner"],
    },
    "behind_king_tower": {
        "label": "Behind King Tower",
        "norm_x": 0.50,
        "norm_y": 0.90,
        "zone_type": "backline",
        "aliases": [
            "behind king tower",
            "behind king",
            "back of king",
            "king back",
            "in the back",
            "backline",
        ],
    },
    "near_friendly_tower": {
        "label": "Near Friendly Tower",
        "norm_x": 0.30,
        "norm_y": 0.75,
        "zone_type": "friendly_tower",
        "aliases": [
            "near friendly tower",
            "friendly tower",
            "our tower",
            "my tower",
            "friendly princess tower",
        ],
    },
    "near_friendly_left_tower": {
        "label": "Near Friendly Left Tower",
        "norm_x": 0.25,
        "norm_y": 0.76,
        "zone_type": "friendly_tower",
        "aliases": [
            "friendly left tower",
            "near friendly left tower",
            "our left tower",
            "my left tower",
            "bottom left",
            "back left",
        ],
    },
    "near_friendly_right_tower": {
        "label": "Near Friendly Right Tower",
        "norm_x": 0.75,
        "norm_y": 0.76,
        "zone_type": "friendly_tower",
        "aliases": [
            "friendly right tower",
            "near friendly right tower",
            "our right tower",
            "my right tower",
            "bottom right",
            "back right",
        ],
    },
    "near_enemy_tower": {
        "label": "Near Enemy Tower",
        "norm_x": 0.75,
        "norm_y": 0.24,
        "zone_type": "enemy_tower",
        "aliases": [
            "near enemy tower",
            "enemy tower",
            "opponent tower",
            "their tower",
            "enemy princess tower",
            "in the pocket",
            "pocket",
        ],
    },
    "near_enemy_left_tower": {
        "label": "Near Enemy Left Tower",
        "norm_x": 0.25,
        "norm_y": 0.24,
        "zone_type": "enemy_tower",
        "aliases": [
            "enemy left tower",
            "near enemy left tower",
            "opponent left tower",
            "their left tower",
            "top left",
        ],
    },
    "near_enemy_right_tower": {
        "label": "Near Enemy Right Tower",
        "norm_x": 0.75,
        "norm_y": 0.24,
        "zone_type": "enemy_tower",
        "aliases": [
            "enemy right tower",
            "near enemy right tower",
            "opponent right tower",
            "their right tower",
            "top right",
        ],
    },
    "left_pocket": {
        "label": "Left Pocket",
        "norm_x": 0.36,
        "norm_y": 0.39,
        "zone_type": "enemy_pocket",
        "aliases": ["left pocket", "enemy left pocket"],
    },
    "right_pocket": {
        "label": "Right Pocket",
        "norm_x": 0.64,
        "norm_y": 0.39,
        "zone_type": "enemy_pocket",
        "aliases": ["right pocket", "enemy right pocket"],
    },
    "enemy_king_tower": {
        "label": "Enemy King Tower",
        "norm_x": 0.50,
        "norm_y": 0.12,
        "zone_type": "enemy_king",
        "aliases": ["enemy king tower", "enemy king", "opponent king"],
    },
}


class SpatialMapper:
    """Maps named arena locations to calibrated normalized & screen pixel coordinates."""

    def __init__(self, calibration: Optional[CalibrationConfig] = None) -> None:
        self.calibration = calibration or CalibrationConfig(
            locations={k: dict(v) for k, v in DEFAULT_SIMULATED_LOCATIONS.items()}
        )
        if not self.calibration.locations:
            self.calibration.locations = {
                k: dict(v) for k, v in DEFAULT_SIMULATED_LOCATIONS.items()
            }
        else:
            for k, v in DEFAULT_SIMULATED_LOCATIONS.items():
                if k not in self.calibration.locations:
                    self.calibration.locations[k] = dict(v)

    def get_locations(self) -> Dict[str, Dict[str, object]]:
        return self.calibration.locations

    def set_custom_location(self, item: CustomLocationInput) -> Dict[str, object]:
        key = item.key.strip().lower().replace(" ", "_")
        entry = {
            "label": item.label.strip(),
            "norm_x": float(np.clip(item.norm_x, 0.0, 1.0)),
            "norm_y": float(np.clip(item.norm_y, 0.0, 1.0)),
            "zone_type": "custom",
            "aliases": [item.label.strip().lower(), key.replace("_", " ")],
        }
        self.calibration.locations[key] = entry
        self.calibration.calibration_mode = "user_calibrated"
        return entry

    def update_calibration(
        self,
        screen_width: Optional[int] = None,
        screen_height: Optional[int] = None,
        calibrated: Optional[bool] = None,
        calibration_mode: Optional[str] = None,
        arena_bounds: Optional[Dict[str, float]] = None,
    ) -> CalibrationConfig:
        if screen_width is not None and screen_width > 0:
            self.calibration.screen_width = screen_width
        if screen_height is not None and screen_height > 0:
            self.calibration.screen_height = screen_height
        if calibrated is not None:
            self.calibration.calibrated = calibrated
        if calibration_mode is not None:
            self.calibration.calibration_mode = calibration_mode
        if arena_bounds is not None:
            for field in ("x", "y", "w", "h"):
                if field in arena_bounds:
                    setattr(self.calibration.arena_bounds, field, float(arena_bounds[field]))
        return self.calibration

    def reset_to_simulated_default(self) -> CalibrationConfig:
        self.calibration = CalibrationConfig(
            calibration_mode="simulated_calibration",
            calibrated=True,
            locations={k: dict(v) for k, v in DEFAULT_SIMULATED_LOCATIONS.items()},
        )
        return self.calibration

    def slot_center_pixel(self, slot: int) -> Tuple[int, int]:
        """Compute screen pixel center of card slot 1..4 from calibrated card_slot_rois."""
        rois = self.calibration.card_slot_rois
        idx = max(0, min(len(rois) - 1, slot - 1))
        roi = rois[idx]
        px = int(round((roi.x + roi.w * 0.5) * self.calibration.screen_width))
        py = int(round((roi.y + roi.h * 0.5) * self.calibration.screen_height))
        return px, py

    def normalized_to_pixel(self, norm_x: float, norm_y: float) -> Tuple[int, int]:
        """Convert normalized arena coordinates (0..1) into screen pixels via arena_bounds."""
        bounds = self.calibration.arena_bounds
        arena_px_x = bounds.x * self.calibration.screen_width
        arena_px_y = bounds.y * self.calibration.screen_height
        arena_px_w = bounds.w * self.calibration.screen_width
        arena_px_h = bounds.h * self.calibration.screen_height

        coords = np.array([norm_x, norm_y], dtype=np.float64)
        coords = np.clip(coords, 0.0, 1.0)
        px = int(round(arena_px_x + coords[0] * arena_px_w))
        py = int(round(arena_px_y + coords[1] * arena_px_h))
        return px, py

    def resolve_and_validate(
        self,
        location_key: Optional[str],
        card: Optional[CardDefinition] = None,
        towers: Optional[TowerStatus] = None,
    ) -> SpatialCoordinate:
        """Resolve a location key to coordinates and validate card-type deployment legality."""
        if not self.calibration.calibrated:
            return SpatialCoordinate(
                location_key=location_key or "unknown",
                label="Calibration required",
                norm_x=0.5,
                norm_y=0.5,
                pixel_x=0,
                pixel_y=0,
                valid=False,
                reason="Arena calibration required before translating locations to coordinates.",
                zone_type="uncalibrated",
                calibration_mode=self.calibration.calibration_mode,
            )

        if not location_key or location_key not in self.calibration.locations:
            return SpatialCoordinate(
                location_key=location_key or "missing",
                label="Unknown location",
                norm_x=0.5,
                norm_y=0.5,
                pixel_x=0,
                pixel_y=0,
                valid=False,
                reason=f"Location '{location_key or ''}' is not mapped in current arena calibration.",
                zone_type="unknown",
                calibration_mode=self.calibration.calibration_mode,
            )

        loc = self.calibration.locations[location_key]
        norm_x = float(loc["norm_x"])
        norm_y = float(loc["norm_y"])
        label = str(loc["label"])
        zone_type = str(loc.get("zone_type", "arena"))
        px, py = self.normalized_to_pixel(norm_x, norm_y)
        tx, ty = norm_to_tile(norm_x, norm_y)

        # Arena boundary check
        if not (0.04 <= norm_x <= 0.96 and 0.04 <= norm_y <= 0.96):
            return SpatialCoordinate(
                location_key=location_key,
                label=label,
                norm_x=norm_x,
                norm_y=norm_y,
                pixel_x=px,
                pixel_y=py,
                valid=False,
                reason=f"Target '{label}' lies outside playable arena boundaries.",
                zone_type=zone_type,
                calibration_mode=self.calibration.calibration_mode,
            )

        # Troop/Building vs Spell zone rule:
        # 1) ALL Spells (and anywhere-deploy troops like Miner) can target anywhere in the arena.
        # 2) Standard troops & buildings are restricted to the friendly half (norm_y >= 0.48)
        #    UNLESS the corresponding enemy tower on that side has been broken!
        if card is not None:
            is_spell_or_anywhere = card.card_type == CardType.SPELL or card.anywhere_deploy
            is_enemy_territory = norm_y < 0.48

            if is_enemy_territory and not is_spell_or_anywhere:
                active_towers = towers or TowerStatus()
                side_unlocked = False
                if active_towers.enemy_king_broken:
                    side_unlocked = True
                elif norm_x < 0.45:
                    side_unlocked = active_towers.enemy_left_broken
                elif norm_x > 0.55:
                    side_unlocked = active_towers.enemy_right_broken
                else:
                    # Center enemy pocket unlocks once either enemy Princess Tower breaks
                    side_unlocked = (
                        active_towers.enemy_left_broken or active_towers.enemy_right_broken
                    )

                if not side_unlocked:
                    side_label = (
                        "Left"
                        if norm_x < 0.45
                        else "Right"
                        if norm_x > 0.55
                        else "Left or Right"
                    )
                    return SpatialCoordinate(
                        location_key=location_key,
                        label=label,
                        norm_x=norm_x,
                        norm_y=norm_y,
                        pixel_x=px,
                        pixel_y=py,
                        valid=False,
                        reason=(
                            f"{card.name} is restricted to your half until an enemy tower breaks. "
                            f"Break the Enemy {side_label} Tower to unlock {label} "
                            f"(spells can still be cast anywhere)."
                        ),
                        zone_type=zone_type,
                        calibration_mode=self.calibration.calibration_mode,
                    )

            if card.card_type == CardType.BUILDING and zone_type == "bridge":
                return SpatialCoordinate(
                    location_key=location_key,
                    label=label,
                    norm_x=norm_x,
                    norm_y=norm_y,
                    pixel_x=px,
                    pixel_y=py,
                    valid=False,
                    reason=f"Buildings like {card.name} cannot be placed directly on the river bridge ({label}).",
                    zone_type=zone_type,
                    calibration_mode=self.calibration.calibration_mode,
                )

        return SpatialCoordinate(
            location_key=location_key,
            label=label,
            norm_x=norm_x,
            norm_y=norm_y,
            tile_x=tx,
            tile_y=ty,
            pixel_x=px,
            pixel_y=py,
            valid=True,
            reason=None,
            zone_type=zone_type,
            calibration_mode=self.calibration.calibration_mode,
        )

    def match_location_text(
        self, text: str
    ) -> Tuple[Optional[str], Optional[str], float, bool, List[str], Optional[str]]:
        """
        Extract location from a natural-language command segment.
        Returns: (location_key, label, confidence, is_ambiguous, options, clarification_question)
        """
        cleaned = re.sub(r"[^a-zA-Z0-9\s]", " ", text.lower())
        lowered = " ".join(cleaned.split())
        if not lowered:
            return None, None, 0.0, False, [], None

        # 1. Exact alias phrase matching (longest phrase first so 'left bridge' beats 'left')
        alias_pairs: List[Tuple[str, str, str]] = []
        for key, info in self.calibration.locations.items():
            label = str(info["label"])
            for alias in info.get("aliases", []):
                alias_pairs.append((str(alias).lower(), key, label))
            alias_pairs.append((key.replace("_", " "), key, label))
            alias_pairs.append((label.lower(), key, label))

        alias_pairs.sort(key=lambda item: len(item[0]), reverse=True)
        padded = f" {lowered} "
        for phrase, key, label in alias_pairs:
            if f" {phrase} " in padded:
                return key, label, 0.96, False, [], None

        # 2. Ambiguity checks for underspecified spatial references
        if "bridge" in lowered and "left" not in lowered and "right" not in lowered:
            return (
                None,
                None,
                0.45,
                True,
                ["left_bridge", "right_bridge"],
                "Did you mean left bridge or right bridge?",
            )

        if "lane" in lowered and "left" not in lowered and "right" not in lowered:
            return (
                None,
                None,
                0.45,
                True,
                ["left_lane", "right_lane"],
                "Did you mean left lane or right lane?",
            )

        if "tower" in lowered:
            if "king" in lowered:
                if "enemy" in lowered or "opponent" in lowered or "their" in lowered:
                    return "enemy_king_tower", "Enemy King Tower", 0.92, False, [], None
                return "behind_king_tower", "Behind King Tower", 0.85, False, [], None
            if "enemy" in lowered or "opponent" in lowered or "their" in lowered:
                return (
                    None,
                    None,
                    0.50,
                    True,
                    ["near_enemy_left_tower", "near_enemy_right_tower"],
                    "Did you mean near enemy left tower or near enemy right tower?",
                )
            if "friendly" in lowered or "our" in lowered or "my" in lowered:
                return (
                    None,
                    None,
                    0.50,
                    True,
                    ["near_friendly_left_tower", "near_friendly_right_tower"],
                    "Did you mean near friendly left tower or near friendly right tower?",
                )
            return (
                None,
                None,
                0.42,
                True,
                ["near_friendly_tower", "near_enemy_tower", "behind_king_tower"],
                "Which tower did you mean: friendly tower, enemy tower, or behind King Tower?",
            )

        # 3. Partial fallback cues
        if "middle" in lowered or "mid" in lowered or "center" in lowered or "centre" in lowered or "front" in lowered or "defense" in lowered:
            return "center", "Center", 0.90, False, [], None
        if "top left" in lowered:
            return "near_enemy_left_tower", "Near Enemy Left Tower", 0.88, False, [], None
        if "top right" in lowered:
            return "near_enemy_right_tower", "Near Enemy Right Tower", 0.88, False, [], None
        if "bottom left" in lowered:
            return "near_friendly_left_tower", "Near Friendly Left Tower", 0.88, False, [], None
        if "bottom right" in lowered:
            return "near_friendly_right_tower", "Near Friendly Right Tower", 0.88, False, [], None
        if "pocket" in lowered:
            return "near_enemy_tower", "Near Enemy Tower", 0.85, False, [], None
        if "back" in lowered:
            return "behind_king_tower", "Behind King Tower", 0.80, False, [], None

        return None, None, 0.0, False, [], None
