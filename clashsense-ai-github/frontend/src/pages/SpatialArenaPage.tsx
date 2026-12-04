import React, { useEffect, useState } from 'react';
import {
  Compass,
  Crosshair,
  MapPin,
  Mic,
  MicOff,
  Plus,
  RotateCcw,
  Send,
  Sparkles,
} from 'lucide-react';
import type {
  ActionRecord,
  CalibrationConfig,
  CardDefinition,
  CardSlotState,
  ProjectileInfo,
  SpatialCoordinate,
  SpellEffect,
  TowerStatus,
  UnitInfo,
} from '../types';
import { ArenaCanvas } from '../components/ArenaCanvas';
import { AudioWaveform } from '../components/AudioWaveform';
import { StateBadge } from '../components/StatusBadge';
import { buildHandPresets } from '../utils/commandPresets';

interface Props {
  calibration: CalibrationConfig;
  cardsCatalog: CardDefinition[];
  handCards?: CardSlotState[];
  units?: UnitInfo[];
  projectiles?: ProjectileInfo[];
  spellEffects?: SpellEffect[];
  towersStatus?: TowerStatus;
  successRatePct?: number;
  listening: boolean;
  transcript: string;
  speechError?: string | null;
  microphoneId?: string;
  lastAction?: ActionRecord | null;
  onStartListening: () => void;
  onStopListening: () => void;
  onSubmitCommand: (text: string, confidence?: number, mode?: 'text' | 'voice_browser') => Promise<void>;
  onUpdateTowers: (payload: {
    enemy_left_broken?: boolean;
    enemy_right_broken?: boolean;
    enemy_king_broken?: boolean;
  }) => Promise<void>;
  onPreviewSpatial: (location: string, cardName?: string) => Promise<{
    spatial: SpatialCoordinate;
    clarification_question: string | null;
  }>;
  onUpdateCalibration: (payload: Partial<CalibrationConfig>) => Promise<void>;
  onResetCalibration: () => Promise<void>;
  onAddCustomLocation: (key: string, label: string, normX: number, normY: number) => Promise<void>;
}

export const SpatialArenaPage: React.FC<Props> = ({
  calibration,
  cardsCatalog,
  handCards = [],
  units = [],
  projectiles = [],
  spellEffects = [],
  towersStatus,
  successRatePct = 0,
  listening,
  transcript,
  speechError = null,
  microphoneId,
  lastAction = null,
  onStartListening,
  onStopListening,
  onSubmitCommand,
  onUpdateTowers,
  onPreviewSpatial,
  onUpdateCalibration,
  onResetCalibration,
  onAddCustomLocation,
}) => {
  const { compoundCommand, quickCommands } = buildHandPresets(handCards, cardsCatalog);
  const firstHandCard =
    handCards.find((h) => h.available && h.name !== 'Unknown')?.name || 'Fireball';

  const [queryLocation, setQueryLocation] = useState('right bridge');
  const [selectedCard, setSelectedCard] = useState<string>(firstHandCard);
  const [preview, setPreview] = useState<SpatialCoordinate | null>(null);
  const [clarification, setClarification] = useState<string | null>(null);
  const [voiceCommandText, setVoiceCommandText] = useState(compoundCommand);
  const [hasEditedCommand, setHasEditedCommand] = useState(false);
  const [sendingCmd, setSendingCmd] = useState(false);

  const [screenW, setScreenW] = useState(calibration.screen_width);
  const [screenH, setScreenH] = useState(calibration.screen_height);

  const [customKey, setCustomKey] = useState('');
  const [customLabel, setCustomLabel] = useState('');
  const [customX, setCustomX] = useState(0.5);
  const [customY, setCustomY] = useState(0.65);

  const runPreview = async (loc = queryLocation, card = selectedCard) => {
    const res = await onPreviewSpatial(loc, card);
    setPreview(res.spatial);
    setClarification(res.clarification_question);
  };

  // Keep selectedCard aligned with an available card when hand cycles
  useEffect(() => {
    const avail = handCards.filter((h) => h.available && h.name !== 'Unknown');
    if (avail.length > 0 && !avail.some((h) => h.name === selectedCard)) {
      setSelectedCard(avail[0].name);
    }
  }, [handCards, selectedCard]);

  // Update the unedited sample command box when active hand changes
  useEffect(() => {
    if (!hasEditedCommand) {
      setVoiceCommandText(compoundCommand);
    }
  }, [compoundCommand, hasEditedCommand]);

  // Mirror live voice transcript into the command input box on Spatial Arena
  useEffect(() => {
    if (listening && transcript.trim()) {
      setVoiceCommandText(transcript);
    }
  }, [listening, transcript]);

  useEffect(() => {
    void runPreview('right bridge', selectedCard);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (lastAction?.spatial) {
      setPreview(lastAction.spatial);
      setQueryLocation(lastAction.spatial.location_key);
      if (lastAction.card) {
        setSelectedCard(lastAction.card);
      }
      setClarification(lastAction.clarification_question || null);
    }
  }, [lastAction?.id, lastAction?.spatial, lastAction?.card, lastAction?.clarification_question]);

  useEffect(() => {
    setScreenW(calibration.screen_width);
    setScreenH(calibration.screen_height);
  }, [calibration.screen_width, calibration.screen_height]);

  const cardObj = cardsCatalog.find((c) => c.name === selectedCard);
  const highlightMode = cardObj
    ? cardObj.anywhere_deploy
      ? 'spell'
      : 'troop'
    : 'all';

  return (
    <div className="space-y-6">
      <div className="glass-panel rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
            <Compass className="h-5 w-5 text-blue-600" /> Natural-Language Spatial Arena Mapper
          </h2>
          <p className="text-sm text-slate-600">
            Speak or enter arena commands to highlight exact normalized (0.0–1.0) and pixel tap
            coordinates directly on the battlefield.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {!listening ? (
            <button
              onClick={onStartListening}
              className="game-btn inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-bold text-white cursor-pointer"
            >
              <Mic className="h-4 w-4" /> Start Arena Mic
            </button>
          ) : (
            <button
              onClick={onStopListening}
              className="game-btn inline-flex items-center gap-2 rounded-xl bg-rose-600 hover:bg-rose-700 px-4 py-2 text-xs font-bold text-white animate-pulse cursor-pointer"
            >
              <MicOff className="h-4 w-4" /> Stop Arena Mic
            </button>
          )}
          <span className="rounded-xl border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-mono font-bold text-blue-700">
            Mode: {calibration.calibration_mode} ({calibration.calibrated ? 'Calibrated' : 'Uncalibrated'})
          </span>
        </div>
      </div>

      {/* Live Mic & Voice Command Strip on Spatial Arena */}
      <div className="glass-panel rounded-2xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Mic className="h-4 w-4 text-blue-600" /> Live Voice & Mic Commands on Arena
          </h3>
          <div className="flex items-center gap-3 text-xs">
            <span className="rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1 font-mono font-bold text-emerald-700">
              Success Rate: {successRatePct.toFixed(1)}%
            </span>
            {lastAction && (
              <div className="flex items-center gap-2">
                <span className="font-semibold text-slate-600">
                  Last: {lastAction.card || 'Cmd'} → {lastAction.location_label || 'Target'}
                </span>
                <StateBadge state={lastAction.state} />
              </div>
            )}
          </div>
        </div>

        {lastAction && (
          <div
            className={`rounded-xl border px-3 py-2 text-xs font-bold ${
              lastAction.command_working ?? lastAction.state !== 'REJECTED'
                ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                : 'border-rose-300 bg-rose-50 text-rose-800'
            }`}
          >
            {lastAction.command_working ?? lastAction.state !== 'REJECTED' ? '✓ ' : '✕ '}
            {lastAction.status_message || lastAction.rejection_reason || lastAction.state}
          </div>
        )}

        {handCards.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-bold text-slate-600">Select Hand Card + Click Pin:</span>
            {handCards.map((slot) => (
              <button
                key={slot.slot}
                type="button"
                disabled={!slot.available || slot.name === 'Unknown'}
                onClick={() => setSelectedCard(slot.name)}
                className={`rounded-lg border px-2.5 py-1 font-bold cursor-pointer ${
                  selectedCard === slot.name
                    ? 'border-blue-600 bg-blue-600 text-white'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-blue-50'
                }`}
              >
                {slot.name} ({slot.cost ?? '?'})
              </button>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-center">
          <AudioWaveform active={listening} deviceId={microphoneId} />
          <div
            className={`rounded-xl border px-3.5 py-2.5 min-h-[64px] flex flex-col justify-center ${
              speechError
                ? 'border-rose-300 bg-rose-50'
                : 'border-slate-200 bg-slate-50'
            }`}
          >
            <span className="text-[11px] font-semibold text-slate-500">
              {speechError
                ? 'Voice Speech-to-Text Error'
                : listening
                  ? 'Listening — Live Spoken Transcript'
                  : 'Voice Transcript'}
            </span>
            <p
              className={`text-sm font-bold ${
                speechError ? 'text-rose-800 whitespace-normal' : 'text-slate-900 truncate'
              }`}
            >
              {speechError
                ? speechError
                : transcript
                  ? transcript
                  : listening
                    ? `Speak clearly (e.g. "${quickCommands[0] || compoundCommand}")...`
                    : lastAction?.transcript || 'Click "Start Arena Mic" and speak a card + location.'}
            </p>
          </div>
        </div>

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!voiceCommandText.trim() || sendingCmd) return;
            setSendingCmd(true);
            try {
              await onSubmitCommand(voiceCommandText.trim(), 0.96, 'text');
            } finally {
              setSendingCmd(false);
            }
          }}
          className="flex flex-col sm:flex-row gap-2.5"
        >
          <input
            type="text"
            value={voiceCommandText}
            onChange={(e) => {
              setVoiceCommandText(e.target.value);
              setHasEditedCommand(true);
            }}
            placeholder={`Speak or type e.g. "${compoundCommand}"`}
            className="flex-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-900"
          />
          <button
            type="submit"
            disabled={sendingCmd}
            className="game-btn inline-flex items-center justify-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-bold text-white cursor-pointer disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" /> {sendingCmd ? 'Running...' : 'Execute on Arena'}
          </button>
        </form>

        <div className="flex flex-wrap gap-1.5">
          {quickCommands.map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => {
                setVoiceCommandText(preset);
                setHasEditedCommand(true);
                void onSubmitCommand(preset, 0.96, 'text');
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-200 px-2.5 py-1 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              <Sparkles className="h-3 w-3 text-amber-500" /> {preset}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* Interactive Battlefield Visualization */}
        <div className="glass-panel rounded-2xl p-5 flex flex-col items-center space-y-4">
          <ArenaCanvas
            calibration={calibration}
            selectedTarget={preview}
            units={units}
            projectiles={projectiles}
            spellEffects={spellEffects}
            towersStatus={towersStatus}
            highlightMode={highlightMode}
            onSelectLocation={(key) => {
              setQueryLocation(key);
              void runPreview(key, selectedCard);
              if (handCards.some((h) => h.available && h.name === selectedCard)) {
                const label = calibration.locations[key]?.label || key.replace(/_/g, ' ');
                void onSubmitCommand(`Drop ${selectedCard} at ${label}`, 0.98, 'text');
              }
            }}
          />

          <div className="w-full rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2 text-xs">
            <p className="font-bold text-slate-700">
              Enemy Tower Break Rules (Unlocks Troop Deployment Past Halfway)
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={async () => {
                  await onUpdateTowers({
                    enemy_left_broken: !(towersStatus?.enemy_left_broken ?? false),
                  });
                  await runPreview(queryLocation, selectedCard);
                }}
                className={`rounded-lg border px-2.5 py-1.5 font-bold cursor-pointer ${
                  towersStatus?.enemy_left_broken
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                }`}
              >
                {towersStatus?.enemy_left_broken ? '✓ Enemy Left Broken' : 'Break Enemy Left Tower'}
              </button>
              <button
                type="button"
                onClick={async () => {
                  await onUpdateTowers({
                    enemy_right_broken: !(towersStatus?.enemy_right_broken ?? false),
                  });
                  await runPreview(queryLocation, selectedCard);
                }}
                className={`rounded-lg border px-2.5 py-1.5 font-bold cursor-pointer ${
                  towersStatus?.enemy_right_broken
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                }`}
              >
                {towersStatus?.enemy_right_broken
                  ? '✓ Enemy Right Broken'
                  : 'Break Enemy Right Tower'}
              </button>
              <button
                type="button"
                onClick={async () => {
                  await onUpdateTowers({
                    enemy_king_broken: !(towersStatus?.enemy_king_broken ?? false),
                  });
                  await runPreview(queryLocation, selectedCard);
                }}
                className={`rounded-lg border px-2.5 py-1.5 font-bold cursor-pointer ${
                  towersStatus?.enemy_king_broken
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                }`}
              >
                {towersStatus?.enemy_king_broken ? '✓ Enemy King Broken' : 'Break Enemy King Tower'}
              </button>
            </div>
          </div>
        </div>

        {/* Location Tester & Calibration Controls */}
        <div className="space-y-5">
          <div className="glass-panel rounded-2xl p-5 space-y-4">
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Crosshair className="h-4 w-4 text-blue-600" /> Location Preview & Zone Validation
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                type="text"
                value={queryLocation}
                onChange={(e) => setQueryLocation(e.target.value)}
                placeholder="e.g. right bridge"
                className="sm:col-span-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-900"
              />
              <select
                value={selectedCard}
                onChange={(e) => {
                  setSelectedCard(e.target.value);
                  void runPreview(queryLocation, e.target.value);
                }}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900"
              >
                {cardsCatalog.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name} ({c.card_type})
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[
                'left_bridge',
                'right_bridge',
                'center',
                'left_lane',
                'right_lane',
                'behind_king_tower',
                'near_friendly_tower',
                'near_enemy_tower',
              ].map((locKey) => (
                <button
                  key={locKey}
                  onClick={() => {
                    setQueryLocation(locKey.replace(/_/g, ' '));
                    void runPreview(locKey, selectedCard);
                  }}
                  className="rounded-lg border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-200 px-2.5 py-1 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  {locKey.replace(/_/g, ' ')}
                </button>
              ))}
              <button
                onClick={() => void runPreview(queryLocation, selectedCard)}
                className="game-btn rounded-lg bg-blue-600 hover:bg-blue-700 px-3 py-1 text-xs font-bold text-white cursor-pointer"
              >
                Map Target
              </button>
            </div>

            {clarification && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-medium text-amber-900">
                {clarification}
              </div>
            )}

            {preview && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs pt-1">
                <div className="rounded-xl bg-slate-50 p-2.5 border border-slate-200">
                  <span className="text-slate-500">Mapped Target</span>
                  <p className="font-bold text-slate-900 mt-0.5">{preview.label}</p>
                </div>
                <div className="rounded-xl bg-slate-50 p-2.5 border border-slate-200">
                  <span className="text-slate-500">18×32 Grid Tile</span>
                  <p className="font-mono font-bold text-blue-600 mt-0.5">
                    ({preview.tile_x ?? Math.round(preview.norm_x * 18)},{' '}
                    {preview.tile_y ?? Math.round(preview.norm_y * 32)})
                  </p>
                </div>
                <div className="rounded-xl bg-slate-50 p-2.5 border border-slate-200">
                  <span className="text-slate-500">Screen Pixels</span>
                  <p className="font-mono font-bold text-cyan-700 mt-0.5">
                    ({preview.pixel_x}, {preview.pixel_y})
                  </p>
                </div>
                <div className="rounded-xl bg-slate-50 p-2.5 border border-slate-200">
                  <span className="text-slate-500">Legality</span>
                  <p
                    className={`font-bold mt-0.5 ${
                      preview.valid ? 'text-emerald-600' : 'text-rose-600'
                    }`}
                  >
                    {preview.valid ? 'Valid Deployment' : 'Blocked'}
                  </p>
                </div>
                {preview.reason && (
                  <div className="col-span-2 sm:col-span-4 rounded-xl border border-rose-200 bg-rose-50 p-2.5 font-medium text-rose-800">
                    {preview.reason}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Arena Geometry Calibration */}
          <div className="glass-panel rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Arena Calibration & Geometry</h3>
              <button
                onClick={onResetCalibration}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" /> Reset Simulated Default
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <label className="space-y-1">
                <span className="font-semibold text-slate-600">Screen Width (px)</span>
                <input
                  type="number"
                  value={screenW}
                  onChange={(e) => setScreenW(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-slate-900 font-mono font-semibold"
                />
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-slate-600">Screen Height (px)</span>
                <input
                  type="number"
                  value={screenH}
                  onChange={(e) => setScreenH(Number(e.target.value))}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-slate-900 font-mono font-semibold"
                />
              </label>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={async () => {
                  await onUpdateCalibration({
                    screen_width: screenW,
                    screen_height: screenH,
                    calibrated: true,
                    calibration_mode: 'user_calibrated',
                  });
                  await runPreview(queryLocation, selectedCard);
                }}
                className="game-btn rounded-xl bg-blue-600 hover:bg-blue-700 px-3.5 py-1.5 text-xs font-bold text-white cursor-pointer"
              >
                Apply Screen Geometry
              </button>
              <button
                onClick={() =>
                  onUpdateCalibration({
                    calibrated: !calibration.calibrated,
                  })
                }
                className="rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3.5 py-1.5 text-xs font-bold text-slate-700 cursor-pointer"
              >
                {calibration.calibrated ? 'Simulate Uncalibrated State' : 'Mark Calibrated'}
              </button>
            </div>

            {/* Add custom calibrated location */}
            <div className="pt-3 border-t border-slate-200 space-y-2.5">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5" /> Add Custom Calibrated Location
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <input
                  type="text"
                  placeholder="key (e.g. anti_hog)"
                  value={customKey}
                  onChange={(e) => setCustomKey(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-slate-900"
                />
                <input
                  type="text"
                  placeholder="Label (Anti Hog)"
                  value={customLabel}
                  onChange={(e) => setCustomLabel(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-slate-900"
                />
                <input
                  type="number"
                  step={0.02}
                  min={0}
                  max={1}
                  value={customX}
                  onChange={(e) => setCustomX(Number(e.target.value))}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-slate-900 font-mono"
                />
                <input
                  type="number"
                  step={0.02}
                  min={0}
                  max={1}
                  value={customY}
                  onChange={(e) => setCustomY(Number(e.target.value))}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-slate-900 font-mono"
                />
              </div>
              <button
                onClick={async () => {
                  if (!customKey.trim() || !customLabel.trim()) return;
                  await onAddCustomLocation(customKey, customLabel, customX, customY);
                  setCustomKey('');
                  setCustomLabel('');
                }}
                className="game-btn inline-flex items-center gap-1.5 rounded-xl bg-violet-600 hover:bg-violet-700 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" /> Save Custom Spot
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
