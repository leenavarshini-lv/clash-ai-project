import React from 'react';
import { Clock, Crosshair, Gauge, Mic, Minimize2, Zap } from 'lucide-react';
import type { ActionRecord, ExecutionAdapterStatus, GameState } from '../types';
import { StateBadge } from './StatusBadge';

interface Props {
  visible: boolean;
  listening: boolean;
  transcript: string;
  gameState: GameState;
  lastAction: ActionRecord | null;
  queue: ActionRecord[];
  successRatePct?: number;
  executionStatus: ExecutionAdapterStatus;
  onClose: () => void;
}

export const LiveOverlayHUD: React.FC<Props> = ({
  visible,
  listening,
  transcript,
  gameState,
  lastAction,
  queue,
  successRatePct = 0,
  executionStatus,
  onClose,
}) => {
  if (!visible) return null;

  const tapSeq =
    (lastAction?.execution_result?.tap_sequence as
      | Array<{ step: string; slot?: number; location?: string; x: number; y: number }>
      | undefined) || [];
  const spawnEv = lastAction?.execution_result?.spawn_event as string | undefined;

  return (
    <aside
      aria-label="Live Match HUD Overlay"
      className="fixed bottom-4 right-4 z-50 w-[360px] max-w-[calc(100vw-2rem)] rounded-2xl border-2 border-blue-400 bg-white/95 p-4 shadow-2xl shadow-slate-900/15 backdrop-blur-md space-y-3"
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span
            className={`h-2.5 w-2.5 rounded-full ${
              listening ? 'bg-rose-500 animate-ping' : 'bg-emerald-500'
            }`}
          />
          <span className="text-xs font-extrabold uppercase tracking-wider text-blue-700">
            ClashSense Live HUD
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-md bg-slate-100 border border-slate-200 px-2 py-0.5 text-[10px] font-mono font-bold text-slate-700">
            {executionStatus.mode === 'adb_android' ? 'ADB Live' : 'Mock Sim'}
          </span>
          <button
            onClick={onClose}
            aria-label="Minimize Live HUD"
            className="text-slate-400 hover:text-slate-900 cursor-pointer"
          >
            <Minimize2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Voice Command + Reaction Speed */}
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 space-y-1">
        <div className="flex items-center justify-between text-[11px]">
          <span className="flex items-center gap-1 font-semibold text-slate-500">
            <Mic className="h-3 w-3 text-blue-600" /> Recognized Callout
          </span>
          {lastAction && (
            <span className="flex items-center gap-1 font-mono font-bold text-emerald-700">
              <Gauge className="h-3 w-3" /> {lastAction.latency_ms.toFixed(1)} ms
            </span>
          )}
        </div>
        <p className="text-xs font-semibold text-slate-900 truncate">
          {transcript ||
            lastAction?.transcript ||
            (listening ? 'Listening...' : 'Ready for voice command')}
        </p>
      </div>

      {/* Last Executed Tap Sequence & Working Status */}
      {lastAction && (
        <div className="rounded-xl border border-slate-200 bg-white p-2.5 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold text-slate-800">
              {lastAction.card || 'Action'} → {lastAction.location_label || 'Target'}
            </span>
            <StateBadge state={lastAction.state} />
          </div>
          {lastAction.status_message && (
            <p
              className={`text-[11px] font-bold ${
                lastAction.command_working ? 'text-emerald-700' : 'text-rose-700'
              }`}
            >
              {lastAction.command_working ? '✓ ' : '✕ '}
              {lastAction.status_message}
            </p>
          )}
          {tapSeq.length === 2 && (
            <div className="flex items-center gap-1.5 text-[11px] font-mono font-semibold text-blue-700">
              <Crosshair className="h-3 w-3 shrink-0" />
              <span className="truncate">
                Tap S{tapSeq[0].slot} ({tapSeq[0].x},{tapSeq[0].y}) → ({tapSeq[1].x},{tapSeq[1].y})
              </span>
            </div>
          )}
          {spawnEv && (
            <div className="text-[10px] font-mono text-emerald-700 font-bold truncate">
              {spawnEv}
            </div>
          )}
        </div>
      )}

      {/* Elixir + Success Rate + Next Queued Action */}
      <div className="flex items-center justify-between text-xs pt-0.5">
        <span className="flex items-center gap-1.5 font-mono text-fuchsia-700 font-bold">
          <Zap className="h-3.5 w-3.5" /> {gameState.elixir.toFixed(1)}/{gameState.max_elixir}
        </span>
        <span className="font-mono text-[11px] font-bold text-emerald-700">
          Success: {successRatePct.toFixed(1)}%
        </span>
        {queue.length > 0 ? (
          <span className="flex items-center gap-1 text-[11px] font-mono font-semibold text-amber-700">
            <Clock className="h-3 w-3" /> {queue[0].card} ({queue[0].estimated_wait_seconds.toFixed(1)}s)
          </span>
        ) : (
          <span className="text-[11px] text-slate-500">Queue empty</span>
        )}
      </div>
    </aside>
  );
};
