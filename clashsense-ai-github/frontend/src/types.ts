export type CommandState =
  | 'LISTENING'
  | 'RECOGNIZED'
  | 'PARSED'
  | 'VALIDATING'
  | 'WAITING_FOR_ELIXIR'
  | 'AWAITING_CONFIRMATION'
  | 'READY'
  | 'EXECUTED'
  | 'REJECTED'
  | 'CANCELLED'
  | 'FAILED';

export interface CardSlotState {
  slot: number;
  name: string;
  cost: number | null;
  card_type: 'troop' | 'spell' | 'building' | null;
  confidence: number;
  available: boolean;
}

export interface CardDefinition {
  name: string;
  cost: number;
  card_type: 'troop' | 'spell' | 'building';
  anywhere_deploy: boolean;
  aliases: string[];
  description: string;
}

export interface ArenaInfo {
  width: number;
  height: number;
  screen_width: number;
  screen_height: number;
  calibrated: boolean;
  calibration_mode: string;
}

export interface UnitInfo {
  id: string;
  name: string;
  team: 'friendly' | 'enemy';
  x: number;
  y: number;
  tile_x?: number;
  tile_y?: number;
  confidence: number;
  hp?: number;
  max_hp?: number;
  engaged?: boolean;
  fsm_state?: 'IDLE' | 'MOVING' | 'ATTACKING' | 'DEAD';
  is_flying?: boolean;
  target_type?: string;
  waypoints?: number[][];
}

export interface ProjectileInfo {
  id: string;
  name: string;
  team: 'friendly' | 'enemy';
  x: number;
  y: number;
  target_x: number;
  target_y: number;
}

export interface ClashScenario {
  id: string;
  title: string;
  subtitle: string;
  difficulty: string;
  hand: string[];
  elixir: number;
  regen_multiplier: number;
  suggested_command: string;
  tactical_goal: string;
  units: UnitInfo[];
}

export interface TowerStatus {
  enemy_left_hp: number;
  enemy_right_hp: number;
  enemy_king_hp: number;
  enemy_left_broken: boolean;
  enemy_right_broken: boolean;
  enemy_king_broken: boolean;
  friendly_left_hp: number;
  friendly_right_hp: number;
  friendly_king_hp: number;
  friendly_left_broken: boolean;
  friendly_right_broken: boolean;
  friendly_king_broken: boolean;
}

export interface SpellEffect {
  id: string;
  name: string;
  x: number;
  y: number;
  radius: number;
}

export interface MatchState {
  active: boolean;
  time_remaining_sec: number;
  friendly_crowns: number;
  enemy_crowns: number;
  enemy_elixir: number;
  next_card: string | null;
  winner: string | null;
  enemy_ai_enabled: boolean;
}

export interface GameState {
  source: string;
  timestamp: string;
  elixir: number;
  detected_elixir: number | null;
  estimated_elixir: number;
  elixir_source: 'simulation' | 'detected' | 'estimated';
  max_elixir: number;
  regen_multiplier: number;
  cards: CardSlotState[];
  arena: ArenaInfo;
  towers?: TowerStatus;
  match?: MatchState;
  spell_effects?: SpellEffect[];
  projectiles?: ProjectileInfo[];
  units: UnitInfo[];
  detection_status: string;
  simulation_running: boolean;
  elixir_ground_truth: number | null;
}

export interface SpatialCoordinate {
  location_key: string;
  label: string;
  norm_x: number;
  norm_y: number;
  tile_x?: number;
  tile_y?: number;
  pixel_x: number;
  pixel_y: number;
  valid: boolean;
  reason: string | null;
  zone_type: string;
  calibration_mode: string;
}

export interface StateTransition {
  state: CommandState;
  timestamp: string;
  detail: string;
}

export interface ActionRecord {
  id: string;
  parent_batch_id: string;
  sequence_index: number;
  transcript: string;
  raw_segment: string;
  card: string | null;
  card_cost: number | null;
  slot: number | null;
  action: string | null;
  location: string | null;
  location_label: string | null;
  spatial: SpatialCoordinate | null;
  state: CommandState;
  transitions: StateTransition[];
  speech_confidence: number;
  card_confidence: number;
  overall_confidence: number;
  estimated_wait_seconds: number;
  rejection_reason: string | null;
  clarification_question: string | null;
  ambiguity_options: string[];
  command_working?: boolean;
  status_message?: string;
  execution_result: Record<string, unknown> | null;
  latency_ms: number;
  created_at: string;
  updated_at: string;
  state_snapshot_timestamp: string;
  source: string;
}

export interface ParsedCommand {
  sequence_index: number;
  raw_segment: string;
  card: string | null;
  matched_card_query: string | null;
  card_confidence: number;
  action: string | null;
  action_confidence: number;
  location: string | null;
  location_label: string | null;
  location_confidence: number;
  overall_confidence: number;
  ambiguous: boolean;
  ambiguity_options: string[];
  clarification_question: string | null;
}

export interface ParseResult {
  transcript: string;
  commands: ParsedCommand[];
  overall_confidence: number;
  clarification_needed: boolean;
  clarification_question: string | null;
}

export interface NormalizedRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface CalibrationLocationEntry {
  label: string;
  norm_x: number;
  norm_y: number;
  zone_type: string;
  aliases: string[];
}

export interface CalibrationConfig {
  calibration_mode: string;
  calibrated: boolean;
  screen_width: number;
  screen_height: number;
  arena_bounds: NormalizedRect;
  elixir_roi: NormalizedRect;
  card_slot_rois: NormalizedRect[];
  locations: Record<string, CalibrationLocationEntry>;
}

export interface AppSettings {
  microphone_id: string;
  speech_model: string;
  confidence_threshold: number;
  speech_sensitivity: number;
  confirmation_requirement: 'low_confidence_only' | 'always' | 'never';
  large_text_mode: boolean;
  high_contrast_mode: boolean;
  audio_confirmation: boolean;
  simulation_mode: boolean;
  regen_multiplier: number;
  stale_state_max_seconds: number;
}

export interface VisionSlotDetection {
  slot: number;
  card_name: string;
  confidence: number;
  matched: boolean;
  roi: NormalizedRect;
}

export interface VisionAnalysisResult {
  source: string;
  timestamp: string;
  image_width: number;
  image_height: number;
  calibrated: boolean;
  calibration_status: string;
  elixir_estimate: number | null;
  elixir_confidence: number;
  elixir_fill_ratio: number;
  slots: VisionSlotDetection[];
  arena_bounds: NormalizedRect;
  elixir_roi: NormalizedRect;
  landmarks: Record<string, { x: number; y: number }>;
  overlay_image_base64: string | null;
  notes: string[];
}

export interface AnalyticsSummary {
  commands_recognized: number;
  successful_validations: number;
  executed_commands?: number;
  rejected_commands: number;
  cancelled_commands: number;
  waiting_commands: number;
  awaiting_confirmation: number;
  success_rate_pct?: number;
  avg_latency_ms: number;
  avg_speech_confidence: number;
  avg_card_confidence: number;
  elixir_accuracy_pct: number | null;
  spatial_accuracy_pct: number | null;
  state_breakdown: Record<string, number>;
  latency_series: Array<{ index: number; label: string; latency_ms: number }>;
  confidence_series: Array<{
    index: number;
    label: string;
    speech: number;
    card: number;
    overall: number;
  }>;
}

export interface SpeechStatus {
  available_engines: string[];
  active_engine: string;
  preferred_model: string;
  local_stt_installed: boolean;
  limitation: string | null;
}

export interface ExecutionAdapterStatus {
  adapter: string;
  mode: string;
  ready: boolean;
  executions: number;
  last_execution: Record<string, unknown> | null;
  safety_note: string;
  available_modes?: string[];
  adb_status?: {
    adapter: string;
    mode: string;
    ready: boolean;
    adb_installed: boolean;
    connected_devices: string[];
    device_serial: string | null;
    error: string | null;
  };
}

export interface FullAppState {
  game_state: GameState;
  settings: AppSettings;
  calibration: CalibrationConfig;
  queue: ActionRecord[];
  history: ActionRecord[];
  analytics: AnalyticsSummary;
  cards_catalog: CardDefinition[];
  aliases: Record<string, string>;
  speech: SpeechStatus;
  execution_adapter: ExecutionAdapterStatus;
  templates: string[];
  last_vision: VisionAnalysisResult | null;
  scenarios: ClashScenario[];
}
