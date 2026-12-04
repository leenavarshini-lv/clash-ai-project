import React, { useState } from 'react';
import {
  Activity,
  Cpu,
  Crown,
  Eye,
  Mic,
  MicOff,
  Play,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  Swords,
  Terminal,
  Timer,
} from 'lucide-react';
import type {
  ActionRecord,
  AnalyticsSummary,
  CalibrationConfig,
  ClashScenario,
  ExecutionAdapterStatus,
  GameState,
  SpeechStatus,
} from '../types';
import { ArenaCanvas } from '../components/ArenaCanvas';
import { AudioWaveform } from '../components/AudioWaveform';
import { CardHandBar } from '../components/CardHandBar';
import { ElixirBar } from '../components/ElixirBar';
import { SourceBadge, StateBadge } from '../components/StatusBadge';
import { buildHandPresets } from '../utils/commandPresets';

interface Props {
  wsConnected: boolean;
  listening: boolean;
  transcript: string;
  speechError?: string | null;
  microphoneId?: string;
  gameState: GameState;
  calibration: CalibrationConfig;
  scenarios: ClashScenario[];
  analytics: AnalyticsSummary;
  history: ActionRecord[];
  queue: ActionRecord[];
  speechStatus: SpeechStatus;
  executionStatus: ExecutionAdapterStatus;
  onStartListening: () => void;
  onStopListening: () => void;
  onStartLiveMatch: () => void;
  onResumeLiveMatch: () => void;
  onStopSimulation: () => void;
  onResetGameState: () => void;
  onRunDemoScenario: () => void;
  onSubmitCommand: (text: string, confidence?: number, mode?: 'text' | 'voice_browser') => Promise<void>;
  onLoadScenario: (scenarioId: string, autoRun: boolean) => Promise<void>;
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem.toString().padStart(2, '0')}`;
}

export const MainDashboard: React.FC<Props> = ({
  wsConnected,
  listening,
  transcript,
  speechError = null,
  microphoneId,
  gameState,
  calibration,
  scenarios,
  analytics,
  history,
  queue,
  speechStatus,
  executionStatus,
  onStartListening,
  onStopListening,
  onStartLiveMatch,
  onResumeLiveMatch,
  onStopSimulation,
  onResetGameState,
  onRunDemoScenario,
  onSubmitCommand,
  onLoadScenario,
}) => {
  const lastCmd = history[0] || null;
  const [quickCmd, setQuickCmd] = useState('');
  const [selectedCard, setSelectedCard] = useState<string | null>(null);
  const { compoundCommand } = buildHandPresets(gameState.cards);
  const match = gameState.match;
  const activeCardName =
    selectedCard && gameState.cards.some((c) => c.available && c.name === selectedCard)
      ? selectedCard
      : gameState.cards.find((c) => c.available && c.name !== 'Unknown')?.name || null;

  const deployAtWaypoint = async (locKey: string) => {
    const label = calibration.locations[locKey]?.label || locKey.replace(/_/g, ' ');
    if (!activeCardName) return;
    await onSubmitCommand(`Drop ${activeCardName} at ${label}`, 0.98, 'text');
  };

  const successRate = analytics.success_rate_pct ?? 0;

  return (
    <div className="space-y-6">
      {/* Control Banner */}
      <div className="glass-panel rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-xs font-mono font-bold uppercase tracking-widest text-blue-600">
              AI Game Controller
            </span>
            <SourceBadge source={gameState.source} />
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                gameState.simulation_running
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-300'
                  : 'bg-slate-100 text-slate-600 border border-slate-200'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  gameState.simulation_running ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'
                }`}
              />
              {gameState.simulation_running ? 'Match Running' : 'Simulation Paused'}
            </span>
          </div>
          <h2 className="mt-1 text-xl font-extrabold text-slate-900">
            Hands-Free Voice-to-Action Arena Command Center
          </h2>
          <p className="text-sm text-slate-600">
            Speech → Natural-Language Parser → Game-State Check → Elixir & Spatial Validation → Tap Adapter
          </p>
        </div>

        <div className="flex flex-wrap gap-2.5">
          {!listening ? (
            <button
              onClick={onStartListening}
              className="game-btn inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2.5 text-sm font-bold text-white cursor-pointer"
            >
              <Mic className="h-4 w-4" /> Start Listening
            </button>
          ) : (
            <button
              onClick={onStopListening}
              className="game-btn inline-flex items-center gap-2 rounded-xl bg-rose-600 hover:bg-rose-700 px-4 py-2.5 text-sm font-bold text-white cursor-pointer"
            >
              <MicOff className="h-4 w-4" /> Stop Listening
            </button>
          )}

          {!gameState.simulation_running ? (
            <button
              onClick={gameState.source !== 'Simulation' ? onResumeLiveMatch : onStartLiveMatch}
              className="game-btn inline-flex items-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 py-2.5 text-sm font-bold text-white cursor-pointer"
            >
              <Play className="h-4 w-4" />{' '}
              {gameState.source !== 'Simulation' ? 'Resume Live Match' : 'Start Live Match'}
            </button>
          ) : (
            <button
              onClick={onStopSimulation}
              className="game-btn inline-flex items-center gap-2 rounded-xl bg-amber-500 hover:bg-amber-600 px-4 py-2.5 text-sm font-bold text-white cursor-pointer"
            >
              <Square className="h-4 w-4" /> Pause Match
            </button>
          )}

          <button
            onClick={onResetGameState}
            className="game-btn inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-4 py-2.5 text-sm font-bold text-slate-700 cursor-pointer"
          >
            <RotateCcw className="h-4 w-4" /> Reset State
          </button>

          <button
            onClick={onRunDemoScenario}
            className="game-btn inline-flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 px-4 py-2.5 text-sm font-bold text-amber-800 cursor-pointer"
            title={`Test: ${compoundCommand}`}
          >
            <Sparkles className="h-4 w-4 text-amber-600" /> Test Core Callout
          </button>
        </div>
      </div>

      {/* Subsystem Status Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="glass-panel rounded-2xl p-3.5 flex items-center gap-3">
          <div className="rounded-xl bg-blue-50 border border-blue-200 p-2 text-blue-600">
            <Activity className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Connection
            </p>
            <p className="text-sm font-bold text-slate-900 truncate">
              {wsConnected ? 'WebSocket Live' : 'HTTP Polling'}
            </p>
          </div>
        </div>

        <div className="glass-panel rounded-2xl p-3.5 flex items-center gap-3">
          <div className="rounded-xl bg-violet-50 border border-violet-200 p-2 text-violet-600">
            <Cpu className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              AI Engine
            </p>
            <p className="text-sm font-bold text-slate-900 truncate">Ready (Parser + Rules)</p>
          </div>
        </div>

        <div className="glass-panel rounded-2xl p-3.5 flex items-center gap-3">
          <div className="rounded-xl bg-sky-50 border border-sky-200 p-2 text-sky-600">
            <Mic className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Microphone / STT
            </p>
            <p className="text-sm font-bold text-slate-900 truncate">
              {listening ? 'Listening...' : speechStatus.active_engine}
            </p>
          </div>
        </div>

        <div className="glass-panel rounded-2xl p-3.5 flex items-center gap-3">
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-2 text-emerald-600">
            <Eye className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Vision
            </p>
            <p className="text-sm font-bold text-slate-900 truncate">
              {gameState.arena.calibrated ? 'OpenCV Calibrated' : 'Calibration Required'}
            </p>
          </div>
        </div>

        <div className="glass-panel rounded-2xl p-3.5 flex items-center gap-3">
          <div className="rounded-xl bg-amber-50 border border-amber-200 p-2 text-amber-600">
            <ShieldCheck className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Execution Adapter
            </p>
            <p className="text-sm font-bold text-slate-900 truncate">{executionStatus.adapter}</p>
          </div>
        </div>
      </div>

      {/* Key Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="glass-panel rounded-2xl p-4">
          <p className="text-xs font-semibold text-slate-500">Commands Recognized</p>
          <p className="mt-1 text-2xl font-extrabold font-mono text-slate-900">
            {analytics.commands_recognized}
          </p>
          <p className="mt-1 text-xs text-slate-500">Queued now: {queue.length}</p>
        </div>
        <div className="glass-panel rounded-2xl p-4">
          <p className="text-xs font-semibold text-slate-500">Rejected Commands</p>
          <p className="mt-1 text-2xl font-extrabold font-mono text-rose-600">
            {analytics.rejected_commands}
          </p>
          <p className="mt-1 text-xs text-slate-500">Safety & state-guard blocks</p>
        </div>
        <div className="glass-panel rounded-2xl p-4">
          <p className="text-xs font-semibold text-slate-500">Command Success Rate</p>
          <p className="mt-1 text-2xl font-extrabold font-mono text-emerald-600">
            {successRate.toFixed(1)}%
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {analytics.successful_validations}/{analytics.commands_recognized} working •{' '}
            {analytics.rejected_commands} rejected
          </p>
        </div>
        <div className="glass-panel rounded-2xl p-4">
          <p className="text-xs font-semibold text-slate-500">Reaction Speed (Avg)</p>
          <p className="mt-1 text-2xl font-extrabold font-mono text-blue-600">
            {analytics.avg_latency_ms.toFixed(1)} ms
          </p>
          <p className="mt-1 text-xs text-slate-500">Actual backend pipeline timing</p>
        </div>
      </div>

      {/* Live Match Battlefield + Hand + Continuous Voice Controller */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 glass-panel rounded-2xl p-5 space-y-5">
          {/* Live Match Scoreboard Strip */}
          <div className="rounded-2xl border-2 border-blue-200 bg-gradient-to-r from-blue-50 via-white to-rose-50 p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-1.5 rounded-xl bg-blue-600 px-3 py-1.5 text-xs font-extrabold text-white">
                <Crown className="h-3.5 w-3.5 text-amber-300" />
                You: {match?.friendly_crowns ?? 0}
              </div>
              <span className="text-xs font-extrabold text-slate-400">VS</span>
              <div className="flex items-center gap-1.5 rounded-xl bg-rose-600 px-3 py-1.5 text-xs font-extrabold text-white">
                <Crown className="h-3.5 w-3.5 text-amber-300" />
                AI: {match?.enemy_crowns ?? 0}
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <span className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1 text-xs font-mono font-extrabold text-slate-900">
                <Timer className="h-3.5 w-3.5 text-blue-600" />
                {formatClock(match?.time_remaining_sec ?? 180)}
              </span>
              {gameState.regen_multiplier >= 2 && (
                <span className="rounded-xl bg-fuchsia-600 px-2.5 py-1 text-[11px] font-extrabold text-white">
                  {gameState.regen_multiplier}x ELIXIR
                </span>
              )}
              {match?.winner && (
                <span className="rounded-xl bg-amber-100 border border-amber-300 px-3 py-1 text-xs font-extrabold text-amber-900">
                  {match.winner}
                </span>
              )}
            </div>

            {match?.next_card && (
              <div className="rounded-xl border border-slate-200 bg-white px-3 py-1 text-xs font-semibold text-slate-700">
                Next: <span className="font-bold text-blue-700">{match.next_card}</span>
              </div>
            )}
          </div>

          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-slate-900">Current Card Hand & Elixir</h3>
            <span className="text-xs font-mono text-slate-500">
              Updated {new Date(gameState.timestamp).toLocaleTimeString()}
            </span>
          </div>
          <ElixirBar gameState={gameState} />
          <CardHandBar
            cards={gameState.cards}
            currentElixir={gameState.elixir}
            selectedCard={activeCardName}
            onSelectCard={(card) => setSelectedCard(card)}
          />

          {/* Quick Card-to-Waypoint Deploy Bar */}
          <div className="rounded-2xl border border-blue-200 bg-blue-50/60 p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold text-slate-800">
                Selected Card:{' '}
                <span className="text-blue-700">{activeCardName || 'None'}</span> — Click any
                waypoint below (or pin on the arena) to deploy
              </span>
              <span className="font-mono font-bold text-emerald-700">
                Success Rate: {successRate.toFixed(1)}%
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {Object.entries(calibration.locations).map(([key, loc]) => (
                <button
                  key={key}
                  type="button"
                  disabled={!activeCardName}
                  onClick={() => void deployAtWaypoint(key)}
                  className="rounded-lg border border-blue-200 bg-white hover:bg-blue-600 hover:text-white hover:border-blue-600 px-2.5 py-1 text-[11px] font-bold text-slate-700 transition cursor-pointer disabled:opacity-50"
                >
                  {loc.label}
                </button>
              ))}
            </div>
          </div>

          {/* Explicit Command Working / Not Working Status Banner */}
          {lastCmd && (
            <div
              className={`rounded-2xl border-2 p-3 flex flex-wrap items-center justify-between gap-2 text-xs ${
                lastCmd.command_working ?? lastCmd.state !== 'REJECTED'
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                  : 'border-rose-300 bg-rose-50 text-rose-900'
              }`}
            >
              <div className="font-bold">
                {lastCmd.command_working ?? lastCmd.state !== 'REJECTED'
                  ? '✓ COMMAND WORKING: '
                  : '✕ COMMAND NOT WORKING: '}
                <span className="font-semibold">
                  {lastCmd.status_message || lastCmd.rejection_reason || lastCmd.state}
                </span>
              </div>
              <span className="font-mono font-extrabold">
                Updated Success Rate: {successRate.toFixed(1)}% ({analytics.successful_validations}/
                {analytics.commands_recognized})
              </span>
            </div>
          )}

          {/* Continuous Voice + Quick Callout Bar */}
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between text-xs gap-2">
              <span className="font-bold text-slate-700 flex items-center gap-1.5 shrink-0">
                <Mic className={`h-3.5 w-3.5 ${listening ? 'text-rose-600 animate-pulse' : 'text-blue-600'}`} />
                {listening ? 'Continuous Hands-Free Mic Active' : 'Voice & Callout Input'}
              </span>
              <span
                className={`font-mono truncate max-w-xs ${
                  speechError ? 'text-rose-700 font-semibold' : 'text-slate-500'
                }`}
                title={speechError || transcript || undefined}
              >
                {speechError || transcript || (listening ? 'Listening continuously...' : 'Mic idle')}
              </span>
            </div>
            <AudioWaveform active={listening} deviceId={microphoneId} />
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!quickCmd.trim()) return;
                const cmd = quickCmd.trim();
                setQuickCmd('');
                await onSubmitCommand(cmd, 0.96, 'text');
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={quickCmd}
                onChange={(e) => setQuickCmd(e.target.value)}
                placeholder={`Say or type e.g. "${compoundCommand}"`}
                className="flex-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-900"
              />
              <button
                type="submit"
                className="game-btn inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-bold text-white cursor-pointer"
              >
                <Send className="h-3.5 w-3.5" /> Play
              </button>
            </form>
          </div>
        </div>

        {/* Live Arena Battlefield */}
        <div className="glass-panel rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-slate-900">Live Arena Battlefield</h3>
            <span className="text-[11px] font-mono font-semibold text-slate-500">
              {gameState.units.length} Active Units
            </span>
          </div>
          <ArenaCanvas
            calibration={calibration}
            selectedTarget={lastCmd?.spatial || null}
            units={gameState.units}
            projectiles={gameState.projectiles || []}
            spellEffects={gameState.spell_effects || []}
            towersStatus={gameState.towers}
            onSelectLocation={(locKey) => void deployAtWaypoint(locKey)}
          />
        </div>
      </div>

      {/* Clash Royale Tactical Game Scenarios + Last Command */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <div className="xl:col-span-2 glass-panel rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Swords className="h-4 w-4 text-blue-600" /> Clash Royale Match Scenarios
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Load realistic Clash Royale battle states with enemy pushes, card hands, and elixir
                rates to test ClashSense AI end-to-end.
              </p>
            </div>
            <span className="rounded-lg bg-slate-100 border border-slate-200 px-2.5 py-1 text-xs font-mono font-semibold text-slate-700">
              Active Units: {gameState.units.length}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {scenarios.map((sc) => (
              <div
                key={sc.id}
                className="rounded-2xl border-2 border-slate-200 bg-slate-50/70 p-4 flex flex-col justify-between space-y-3 hover:border-blue-300 transition"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-slate-900">{sc.title}</span>
                    <span className="rounded-md bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-mono font-bold text-amber-700">
                      {sc.regen_multiplier}x • {sc.elixir} Elixir
                    </span>
                  </div>
                  <p className="text-xs font-semibold text-blue-600">{sc.subtitle}</p>
                  <p className="text-xs text-slate-600 leading-relaxed">{sc.tactical_goal}</p>
                  <div className="rounded-xl bg-white border border-slate-200 px-3 py-2 text-[11px] font-mono font-medium text-slate-800">
                    “{sc.suggested_command}”
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    onClick={() => void onLoadScenario(sc.id, false)}
                    className="game-btn flex-1 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 cursor-pointer"
                  >
                    Load Scenario
                  </button>
                  <button
                    onClick={() => void onLoadScenario(sc.id, true)}
                    className="game-btn flex-1 rounded-xl bg-blue-600 hover:bg-blue-700 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
                  >
                    Load & Run Voice
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Last Command Card */}
        <div className="glass-panel rounded-2xl p-5 flex flex-col justify-between space-y-4">
          <div>
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Terminal className="h-4 w-4 text-blue-600" /> Last Command
              </h3>
              {lastCmd && <StateBadge state={lastCmd.state} />}
            </div>

            {lastCmd ? (
              <div className="mt-4 space-y-3">
                <div
                  className={`rounded-xl border p-2.5 text-xs font-bold ${
                    lastCmd.command_working ?? lastCmd.state !== 'REJECTED'
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                      : 'border-rose-300 bg-rose-50 text-rose-800'
                  }`}
                >
                  {lastCmd.status_message ||
                    (lastCmd.command_working ? 'Command Working' : 'Command Not Working')}
                  <div className="mt-1 font-mono text-[11px]">
                    Success Rate: {successRate.toFixed(1)}% ({analytics.successful_validations}/
                    {analytics.commands_recognized})
                  </div>
                </div>
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                  <p className="text-xs font-medium text-slate-500">Transcript</p>
                  <p className="text-sm font-semibold text-slate-900 mt-0.5">
                    “{lastCmd.transcript}”
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-xl bg-slate-50 p-2.5 border border-slate-200">
                    <span className="text-slate-500">Card</span>
                    <p className="font-bold text-slate-900 mt-0.5">{lastCmd.card || 'Unknown'}</p>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-2.5 border border-slate-200">
                    <span className="text-slate-500">Location</span>
                    <p className="font-bold text-slate-900 mt-0.5">
                      {lastCmd.location_label || 'Unspecified'}
                    </p>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-2.5 border border-slate-200">
                    <span className="text-slate-500">Confidence</span>
                    <p className="font-mono font-bold text-blue-600 mt-0.5">
                      {Math.round(lastCmd.overall_confidence * 100)}%
                    </p>
                  </div>
                  <div className="rounded-xl bg-slate-50 p-2.5 border border-slate-200">
                    <span className="text-slate-500">Latency</span>
                    <p className="font-mono font-bold text-emerald-600 mt-0.5">
                      {lastCmd.latency_ms.toFixed(1)} ms
                    </p>
                  </div>
                </div>
                {(lastCmd.rejection_reason || lastCmd.clarification_question) && (
                  <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-medium text-amber-900">
                    {lastCmd.rejection_reason || lastCmd.clarification_question}
                  </div>
                )}
              </div>
            ) : (
              <p className="mt-6 text-sm text-slate-500">
                No commands submitted yet. Speak into your mic or click{' '}
                <span className="font-semibold text-amber-700">Test Core Callout</span>!
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Recent Command History */}
      <div className="glass-panel rounded-2xl p-5">
        <h3 className="text-base font-bold text-slate-900 mb-4">Recent Command Pipeline History</h3>
        {history.length === 0 ? (
          <p className="text-sm text-slate-500">No command history recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-bold uppercase text-slate-500">
                  <th className="py-2 pr-3">Segment</th>
                  <th className="py-2 pr-3">Card</th>
                  <th className="py-2 pr-3">Action</th>
                  <th className="py-2 pr-3">Location</th>
                  <th className="py-2 pr-3">State</th>
                  <th className="py-2 pr-3">Conf</th>
                  <th className="py-2">Latency</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {history.slice(0, 8).map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50">
                    <td className="py-2.5 pr-3 font-medium text-slate-800 max-w-xs truncate">
                      {item.raw_segment}
                    </td>
                    <td className="py-2.5 pr-3 font-semibold text-slate-700">{item.card || '—'}</td>
                    <td className="py-2.5 pr-3 capitalize text-slate-600">{item.action || '—'}</td>
                    <td className="py-2.5 pr-3 text-slate-700">{item.location_label || '—'}</td>
                    <td className="py-2.5 pr-3">
                      <StateBadge state={item.state} />
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-xs font-semibold text-slate-700">
                      {Math.round(item.overall_confidence * 100)}%
                    </td>
                    <td className="py-2.5 font-mono text-xs font-semibold text-emerald-700">
                      {item.latency_ms.toFixed(1)} ms
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
