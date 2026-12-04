import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Mic,
  MicOff,
  Send,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import type {
  ActionRecord,
  AppSettings,
  CardDefinition,
  CardSlotState,
  SpeechStatus,
} from '../types';
import { AudioWaveform } from '../components/AudioWaveform';
import { StateBadge } from '../components/StatusBadge';
import { buildHandPresets } from '../utils/commandPresets';

interface Props {
  listening: boolean;
  transcript: string;
  speechStatus: SpeechStatus;
  settings: AppSettings;
  history: ActionRecord[];
  handCards?: CardSlotState[];
  cardsCatalog?: CardDefinition[];
  onStartListening: () => void;
  onStopListening: () => void;
  onSubmitCommand: (text: string, confidence?: number, mode?: 'text' | 'voice_browser') => Promise<void>;
  onResolveConfirmation: (actionId: string, payload: { location?: string; confirm: boolean }) => Promise<void>;
  onCancelAction: (actionId: string) => Promise<void>;
}

export const VoiceCommandCenter: React.FC<Props> = ({
  listening,
  transcript,
  speechStatus,
  settings,
  history,
  handCards = [],
  cardsCatalog = [],
  onStartListening,
  onStopListening,
  onSubmitCommand,
  onResolveConfirmation,
  onCancelAction,
}) => {
  const { compoundCommand, quickCommands } = buildHandPresets(handCards, cardsCatalog);
  const [manualText, setManualText] = useState(compoundCommand);
  const [hasEditedManual, setHasEditedManual] = useState(false);
  const [simulatedSpeechConf, setSimulatedSpeechConf] = useState(0.95);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!hasEditedManual) {
      setManualText(compoundCommand);
    }
  }, [compoundCommand, hasEditedManual]);

  const pendingConfirmations = history.filter((r) => r.state === 'AWAITING_CONFIRMATION');
  const recentBatch = history.slice(0, 6);

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualText.trim() || submitting) return;
    setSubmitting(true);
    try {
      await onSubmitCommand(manualText.trim(), simulatedSpeechConf, 'text');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Voice Input & Waveform */}
      <div className="glass-panel rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
              <Volume2 className="h-5 w-5 text-blue-600" /> Voice & Command Input Center
            </h2>
            <p className="text-sm text-slate-600">
              Speak sequential tactical commands or test the complete validation pipeline via text fallback.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {!listening ? (
              <button
                onClick={onStartListening}
                className="game-btn inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2.5 text-sm font-bold text-white cursor-pointer"
              >
                <Mic className="h-4 w-4" /> Activate Microphone
              </button>
            ) : (
              <button
                onClick={onStopListening}
                className="game-btn inline-flex items-center gap-2 rounded-xl bg-rose-600 hover:bg-rose-700 px-4 py-2.5 text-sm font-bold text-white animate-pulse cursor-pointer"
              >
                <MicOff className="h-4 w-4" /> Stop Listening
              </button>
            )}
          </div>
        </div>

        {speechStatus.limitation && (
          <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs font-medium text-blue-800 flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-blue-600" />
            <span>{speechStatus.limitation}</span>
          </div>
        )}

        <AudioWaveform active={listening} deviceId={settings.microphone_id} />

        <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5">
          <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
            <span className="font-semibold">Live Speech Transcript</span>
            <span className="font-mono">
              Engine: {speechStatus.active_engine} • Threshold:{' '}
              {Math.round(settings.confidence_threshold * 100)}%
            </span>
          </div>
          <p className="text-base font-semibold text-slate-900 min-h-[1.5rem]">
            {transcript ||
              (listening ? 'Listening for voice command...' : 'No live voice transcript captured yet.')}
          </p>
        </div>

        {/* Manual Text Fallback */}
        <form onSubmit={handleManualSubmit} className="space-y-3">
          <div className="flex flex-col md:flex-row gap-3">
            <input
              type="text"
              value={manualText}
              onChange={(e) => {
                setManualText(e.target.value);
                setHasEditedManual(true);
              }}
              placeholder={`Type a command e.g. "${compoundCommand}"`}
              aria-label="Manual command input"
              className="flex-1 rounded-xl border-2 border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={submitting}
              className="game-btn inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 px-5 py-2.5 text-sm font-bold text-white cursor-pointer disabled:opacity-50"
            >
              <Send className="h-4 w-4" /> {submitting ? 'Processing...' : 'Run Pipeline'}
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {[compoundCommand, ...quickCommands].map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => {
                    setManualText(sample);
                    setHasEditedManual(true);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-200 px-2.5 py-1 text-xs font-medium text-slate-700 transition cursor-pointer"
                >
                  <Sparkles className="h-3 w-3 text-amber-500" />
                  {sample}
                </button>
              ))}
            </div>

            <label className="flex items-center gap-2 text-xs font-medium text-slate-600">
              <span>Test Speech Conf:</span>
              <input
                type="range"
                min={0.3}
                max={1.0}
                step={0.05}
                value={simulatedSpeechConf}
                onChange={(e) => setSimulatedSpeechConf(Number(e.target.value))}
                className="accent-blue-600"
              />
              <span className="font-mono font-bold text-slate-900 w-10">
                {Math.round(simulatedSpeechConf * 100)}%
              </span>
            </label>
          </div>
        </form>
      </div>

      {/* Pending Confirmations */}
      {pendingConfirmations.length > 0 && (
        <div className="glass-panel rounded-2xl p-5 border-2 border-fuchsia-300 space-y-3">
          <h3 className="text-base font-bold text-fuchsia-700">
            Clarification / Confirmation Required
          </h3>
          {pendingConfirmations.map((item) => (
            <div
              key={item.id}
              className="rounded-xl bg-fuchsia-50/70 border border-fuchsia-200 p-4 flex flex-col md:flex-row md:items-center md:justify-between gap-3"
            >
              <div>
                <p className="text-sm font-bold text-slate-900">
                  {item.clarification_question || `Confirm ${item.card} at ${item.location_label}?`}
                </p>
                <p className="text-xs text-slate-600 mt-1">
                  Segment: “{item.raw_segment}” • Overall Confidence:{' '}
                  {Math.round(item.overall_confidence * 100)}%
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {item.ambiguity_options.length > 0 ? (
                  item.ambiguity_options.map((opt) => (
                    <button
                      key={opt}
                      onClick={() => onResolveConfirmation(item.id, { location: opt, confirm: true })}
                      className="game-btn rounded-lg bg-blue-600 hover:bg-blue-700 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
                    >
                      Use {opt.replace(/_/g, ' ')}
                    </button>
                  ))
                ) : (
                  <button
                    onClick={() => onResolveConfirmation(item.id, { confirm: true })}
                    className="game-btn inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
                  >
                    <Check className="h-3.5 w-3.5" /> Confirm & Execute
                  </button>
                )}
                <button
                  onClick={() => onResolveConfirmation(item.id, { confirm: false })}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-700 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" /> Cancel
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Parsed Action Cards + State Transitions */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {recentBatch.map((action) => (
          <div key={action.id} className="glass-panel rounded-2xl p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-xs font-mono text-slate-500">
                  Action #{action.sequence_index + 1} • ID {action.id}
                </p>
                <p className="text-sm font-bold text-slate-900 mt-0.5">“{action.raw_segment}”</p>
              </div>
              <StateBadge state={action.state} />
            </div>

            <div className="grid grid-cols-4 gap-2 text-xs">
              <div className="rounded-xl bg-slate-50 p-2 border border-slate-200">
                <span className="text-slate-500">Card</span>
                <p className="font-bold text-slate-900 truncate">{action.card || 'Unknown'}</p>
              </div>
              <div className="rounded-xl bg-slate-50 p-2 border border-slate-200">
                <span className="text-slate-500">Action</span>
                <p className="font-bold text-slate-900 capitalize">{action.action || '—'}</p>
              </div>
              <div className="rounded-xl bg-slate-50 p-2 border border-slate-200">
                <span className="text-slate-500">Location</span>
                <p className="font-bold text-slate-900 truncate">
                  {action.location_label || 'Missing'}
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 p-2 border border-slate-200">
                <span className="text-slate-500">Confidence</span>
                <p className="font-mono font-bold text-blue-600">
                  {Math.round(action.overall_confidence * 100)}%
                </p>
              </div>
            </div>

            {action.status_message && (
              <div
                className={`rounded-xl border p-2.5 text-xs font-bold ${
                  action.command_working ?? action.state !== 'REJECTED'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-rose-200 bg-rose-50 text-rose-800'
                }`}
              >
                {action.command_working ?? action.state !== 'REJECTED' ? '✓ ' : '✕ '}
                {action.status_message}
              </div>
            )}

            {action.rejection_reason && !action.status_message && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-2.5 text-xs font-medium text-rose-800">
                {action.rejection_reason}
              </div>
            )}

            {action.state === 'WAITING_FOR_ELIXIR' && (
              <div className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-xs font-medium text-amber-800">
                <span>
                  Queued for elixir revalidation (est. {action.estimated_wait_seconds.toFixed(1)}s)
                </span>
                <button
                  onClick={() => onCancelAction(action.id)}
                  className="rounded-lg border border-amber-300 bg-white hover:bg-amber-100 px-2.5 py-1 font-semibold text-amber-900 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}

            <div className="space-y-1 pt-1 border-t border-slate-200">
              {action.transitions.map((tr, i) => (
                <div key={i} className="flex items-start gap-2 text-[11px] text-slate-500">
                  <span className="font-mono font-bold text-blue-600 shrink-0">{tr.state}</span>
                  <span>→</span>
                  <span className="text-slate-700">{tr.detail}</span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
