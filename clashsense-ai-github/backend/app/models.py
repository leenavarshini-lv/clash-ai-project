"""Pydantic models for ClashSense AI state, commands, vision, spatial mapping, and analytics."""

from __future__ import annotations

from datetime import datetime, timezone
from enum import Enum
from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field


def utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class CommandState(str, Enum):
    LISTENING = "LISTENING"
    RECOGNIZED = "RECOGNIZED"
    PARSED = "PARSED"
    VALIDATING = "VALIDATING"
    WAITING_FOR_ELIXIR = "WAITING_FOR_ELIXIR"
    AWAITING_CONFIRMATION = "AWAITING_CONFIRMATION"
    READY = "READY"
    EXECUTED = "EXECUTED"
    REJECTED = "REJECTED"
    CANCELLED = "CANCELLED"
    FAILED = "FAILED"


class InputSource(str, Enum):
    SIMULATION = "Simulation"
    UPLOADED_SCREENSHOT = "Uploaded screenshot"
    LIVE_DETECTION = "Live detection"


class CardType(str, Enum):
    TROOP = "troop"
    SPELL = "spell"
    BUILDING = "building"


class CardDefinition(BaseModel):
    name: str
    cost: int = Field(ge=1, le=10)
    card_type: CardType
    anywhere_deploy: bool = False
    aliases: List[str] = Field(default_factory=list)
    description: str = ""


class CardSlotState(BaseModel):
    slot: int = Field(ge=1, le=4)
    name: str
    cost: Optional[int] = None
    card_type: Optional[CardType] = None
    confidence: float = Field(ge=0.0, le=1.0)
    available: bool = True


class ArenaInfo(BaseModel):
    width: float = 1.0
    height: float = 1.0
    grid_width: int = 18
    grid_height: int = 32
    screen_width: int = 1080
    screen_height: int = 1920
    calibrated: bool = True
    calibration_mode: str = "simulated_calibration"


class UnitInfo(BaseModel):
    id: str
    name: str
    team: Literal["friendly", "enemy"]
    x: float = Field(ge=0.0, le=1.0)
    y: float = Field(ge=0.0, le=1.0)
    tile_x: float = 9.0
    tile_y: float = 16.0
    confidence: float = Field(ge=0.0, le=1.0, default=1.0)
    hp: float = 100.0
    max_hp: float = 100.0
    engaged: bool = False
    fsm_state: Literal["IDLE", "MOVING", "ATTACKING", "DEAD"] = "IDLE"
    is_flying: bool = False
    target_type: str = "ground"
    waypoints: List[List[float]] = Field(default_factory=list)


class ProjectileInfo(BaseModel):
    id: str
    name: str
    team: Literal["friendly", "enemy"]
    x: float
    y: float
    target_x: float
    target_y: float


class TowerStatus(BaseModel):
    enemy_left_hp: int = 2500
    enemy_right_hp: int = 2500
    enemy_king_hp: int = 4000
    enemy_left_broken: bool = False
    enemy_right_broken: bool = False
    enemy_king_broken: bool = False
    friendly_left_hp: int = 2500
    friendly_right_hp: int = 2500
    friendly_king_hp: int = 4000
    friendly_left_broken: bool = False
    friendly_right_broken: bool = False
    friendly_king_broken: bool = False


class SpellEffect(BaseModel):
    id: str
    name: str
    x: float
    y: float
    radius: float = 0.14
    created_at_mono: float = 0.0


class MatchState(BaseModel):
    active: bool = False
    time_remaining_sec: float = 180.0
    friendly_crowns: int = 0
    enemy_crowns: int = 0
    enemy_elixir: float = 5.0
    next_card: Optional[str] = "Zap"
    winner: Optional[str] = None
    enemy_ai_enabled: bool = True


class TowerUpdateRequest(BaseModel):
    enemy_left_broken: Optional[bool] = None
    enemy_right_broken: Optional[bool] = None
    enemy_king_broken: Optional[bool] = None


class GameState(BaseModel):
    source: str = InputSource.SIMULATION.value
    timestamp: str = Field(default_factory=utc_now_iso)
    elixir: float = Field(ge=0.0, le=10.0, default=5.0)
    detected_elixir: Optional[float] = Field(default=None, ge=0.0, le=10.0)
    estimated_elixir: float = Field(ge=0.0, le=10.0, default=5.0)
    elixir_source: Literal["simulation", "detected", "estimated"] = "simulation"
    max_elixir: int = 10
    regen_multiplier: float = 1.0
    cards: List[CardSlotState] = Field(default_factory=list)
    arena: ArenaInfo = Field(default_factory=ArenaInfo)
    towers: TowerStatus = Field(default_factory=TowerStatus)
    match: MatchState = Field(default_factory=MatchState)
    spell_effects: List[SpellEffect] = Field(default_factory=list)
    projectiles: List[ProjectileInfo] = Field(default_factory=list)
    units: List[UnitInfo] = Field(default_factory=list)
    detection_status: str = "simulation"
    simulation_running: bool = False
    elixir_ground_truth: Optional[float] = None


class ParsedCommand(BaseModel):
    sequence_index: int = 0
    raw_segment: str
    card: Optional[str] = None
    matched_card_query: Optional[str] = None
    card_confidence: float = Field(ge=0.0, le=1.0, default=0.0)
    action: Optional[str] = None
    action_confidence: float = Field(ge=0.0, le=1.0, default=0.0)
    location: Optional[str] = None
    location_label: Optional[str] = None
    location_confidence: float = Field(ge=0.0, le=1.0, default=0.0)
    overall_confidence: float = Field(ge=0.0, le=1.0, default=0.0)
    ambiguous: bool = False
    ambiguity_options: List[str] = Field(default_factory=list)
    clarification_question: Optional[str] = None


class ParseResult(BaseModel):
    transcript: str
    commands: List[ParsedCommand] = Field(default_factory=list)
    overall_confidence: float = Field(ge=0.0, le=1.0, default=0.0)
    clarification_needed: bool = False
    clarification_question: Optional[str] = None


class SpatialCoordinate(BaseModel):
    location_key: str
    label: str
    norm_x: float = Field(ge=0.0, le=1.0)
    norm_y: float = Field(ge=0.0, le=1.0)
    tile_x: float = 9.0
    tile_y: float = 16.0
    pixel_x: int
    pixel_y: int
    valid: bool
    reason: Optional[str] = None
    zone_type: str = "arena"
    calibration_mode: str = "simulated_calibration"


class StateTransition(BaseModel):
    state: CommandState
    timestamp: str = Field(default_factory=utc_now_iso)
    detail: str = ""


class ActionRecord(BaseModel):
    id: str
    parent_batch_id: str
    sequence_index: int
    transcript: str
    raw_segment: str
    card: Optional[str] = None
    card_cost: Optional[int] = None
    slot: Optional[int] = None
    action: Optional[str] = None
    location: Optional[str] = None
    location_label: Optional[str] = None
    spatial: Optional[SpatialCoordinate] = None
    state: CommandState = CommandState.PARSED
    transitions: List[StateTransition] = Field(default_factory=list)
    speech_confidence: float = 1.0
    card_confidence: float = 0.0
    overall_confidence: float = 0.0
    estimated_wait_seconds: float = 0.0
    rejection_reason: Optional[str] = None
    clarification_question: Optional[str] = None
    ambiguity_options: List[str] = Field(default_factory=list)
    command_working: bool = True
    status_message: str = ""
    execution_result: Optional[Dict[str, Any]] = None
    latency_ms: float = 0.0
    created_at: str = Field(default_factory=utc_now_iso)
    updated_at: str = Field(default_factory=utc_now_iso)
    state_snapshot_timestamp: str = Field(default_factory=utc_now_iso)
    source: str = InputSource.SIMULATION.value


class CommandRequest(BaseModel):
    text: str
    speech_confidence: float = Field(default=0.95, ge=0.0, le=1.0)
    input_mode: Literal["text", "voice_browser", "voice_local"] = "text"
    expected_location: Optional[str] = None


class ClarificationResolutionRequest(BaseModel):
    location: Optional[str] = None
    card: Optional[str] = None
    confirm: bool = True


class SimulationHandUpdate(BaseModel):
    slots: List[str] = Field(min_length=4, max_length=4)


class SimulationElixirUpdate(BaseModel):
    elixir: float = Field(ge=0.0, le=10.0)
    regen_multiplier: Optional[float] = Field(default=None, ge=0.5, le=3.0)


class NormalizedRect(BaseModel):
    x: float = Field(ge=0.0, le=1.0)
    y: float = Field(ge=0.0, le=1.0)
    w: float = Field(gt=0.0, le=1.0)
    h: float = Field(gt=0.0, le=1.0)


class CalibrationConfig(BaseModel):
    calibration_mode: str = "simulated_calibration"
    calibrated: bool = True
    screen_width: int = 1080
    screen_height: int = 1920
    arena_bounds: NormalizedRect = Field(
        default_factory=lambda: NormalizedRect(x=0.06, y=0.08, w=0.88, h=0.68)
    )
    elixir_roi: NormalizedRect = Field(
        default_factory=lambda: NormalizedRect(x=0.22, y=0.91, w=0.72, h=0.045)
    )
    card_slot_rois: List[NormalizedRect] = Field(
        default_factory=lambda: [
            NormalizedRect(x=0.22, y=0.78, w=0.16, h=0.11),
            NormalizedRect(x=0.40, y=0.78, w=0.16, h=0.11),
            NormalizedRect(x=0.58, y=0.78, w=0.16, h=0.11),
            NormalizedRect(x=0.76, y=0.78, w=0.16, h=0.11),
        ]
    )
    locations: Dict[str, Dict[str, Any]] = Field(default_factory=dict)


class CustomLocationInput(BaseModel):
    key: str
    label: str
    norm_x: float = Field(ge=0.0, le=1.0)
    norm_y: float = Field(ge=0.0, le=1.0)


class VoiceAliasInput(BaseModel):
    alias: str
    target_card: str


class AppSettings(BaseModel):
    microphone_id: str = "default"
    speech_model: str = "auto"
    confidence_threshold: float = Field(default=0.72, ge=0.1, le=0.99)
    speech_sensitivity: float = Field(default=0.65, ge=0.1, le=1.0)
    confirmation_requirement: Literal["low_confidence_only", "always", "never"] = (
        "low_confidence_only"
    )
    large_text_mode: bool = False
    high_contrast_mode: bool = False
    audio_confirmation: bool = True
    simulation_mode: bool = True
    regen_multiplier: float = Field(default=1.0, ge=0.5, le=3.0)
    stale_state_max_seconds: float = Field(default=60.0, ge=1.0, le=300.0)


class VisionSlotDetection(BaseModel):
    slot: int
    card_name: str
    confidence: float
    matched: bool
    roi: NormalizedRect


class VisionAnalysisResult(BaseModel):
    source: str
    timestamp: str = Field(default_factory=utc_now_iso)
    image_width: int
    image_height: int
    calibrated: bool
    calibration_status: str
    elixir_estimate: Optional[float]
    elixir_confidence: float
    elixir_fill_ratio: float
    slots: List[VisionSlotDetection]
    arena_bounds: NormalizedRect
    elixir_roi: NormalizedRect
    landmarks: Dict[str, Dict[str, float]]
    overlay_image_base64: Optional[str] = None
    notes: List[str] = Field(default_factory=list)
