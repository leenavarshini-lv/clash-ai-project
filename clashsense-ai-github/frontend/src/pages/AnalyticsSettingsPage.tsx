import React, { useEffect, useState } from 'react';
import {
  Accessibility,
  BarChart3,
  Plus,
  Settings,
  Trash2,
  Volume2,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  ActionRecord,
  AnalyticsSummary,
  AppSettings,
  CardDefinition,
  ExecutionAdapterStatus,
  SpeechStatus,
} from '../types';
import { StateBadge } from '../components/StatusBadge';

interface Props {
  analytics: AnalyticsSummary;
  history: ActionRecord[];
  settings: AppSettings;
  aliases: Record<string, string>;
  cardsCatalog: CardDefinition[];
  speechStatus: SpeechStatus;
  executionStatus: ExecutionAdapterStatus;
  onUpdateSettings: (next: AppSettings) => Promise<void>;
  onSetExecutionMode: (mode: 'mock_simulation' | 'adb_android') => Promise<void>;
  onAddAlias: (alias: string, targetCard: string) => Promise<void>;
  onDeleteAlias: (alias: string) => Promise<void>;
  onClearHistory: () => Promise<void>;
}

export const AnalyticsSettingsPage: React.FC<Props> = ({
  analytics,
  history,
  settings,
  aliases,
  cardsCatalog,
  speechStatus,
  executionStatus,
  onUpdateSettings,
  onSetExecutionMode,
  onAddAlias,
  onDeleteAlias,
  onClearHistory,
}) => {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [newAlias, setNewAlias] = useState('');
  const [targetCard, setTargetCard] = useState(cardsCatalog[0]?.name || 'Valkyrie');

  useEffect(() => {
    if (navigator.mediaDevices?.enumerateDevices) {
      navigator.mediaDevices
        .enumerateDevices()
        .then((list) => setDevices(list.filter((d) => d.kind === 'audioinput')))
        .catch(() => setDevices([]));
    }
  }, []);

  const outcomeData = Object.entries(analytics.state_breakdown).map(([state, count]) => ({
    state: state.replace(/_/g, ' '),
    count,
  }));

  return (
    <div className="space-y-6">
      {/* Real Recorded Analytics */}
      <div className="glass-panel rounded-2xl p-5 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
              <BarChart3 className="h-5 w-5 text-blue-600" /> Pipeline Telemetry & Analytics
            </h2>
            <p className="text-sm text-slate-600">
              All numbers reflect real recorded commands, confidences, and measured latency in SQLite.
            </p>
          </div>
          <button
            onClick={onClearHistory}
            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 px-3.5 py-2 text-xs font-bold text-rose-700 cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" /> Clear History
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
            <span className="text-slate-500">Recognized</span>
            <p className="text-xl font-extrabold font-mono text-slate-900 mt-0.5">
              {analytics.commands_recognized}
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
            <span className="text-slate-500">Validated</span>
            <p className="text-xl font-extrabold font-mono text-emerald-600 mt-0.5">
              {analytics.successful_validations}
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
            <span className="text-slate-500">Rejected</span>
            <p className="text-xl font-extrabold font-mono text-rose-600 mt-0.5">
              {analytics.rejected_commands}
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
            <span className="text-slate-500">Success Rate</span>
            <p className="text-xl font-extrabold font-mono text-emerald-600 mt-0.5">
              {(analytics.success_rate_pct ?? 0).toFixed(1)}%
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
            <span className="text-slate-500">Speech Conf</span>
            <p className="text-xl font-extrabold font-mono text-blue-600 mt-0.5">
              {analytics.avg_speech_confidence.toFixed(1)}%
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
            <span className="text-slate-500">Card Conf</span>
            <p className="text-xl font-extrabold font-mono text-violet-600 mt-0.5">
              {analytics.avg_card_confidence.toFixed(1)}%
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
            <span className="text-slate-500">Avg Latency</span>
            <p className="text-xl font-extrabold font-mono text-cyan-700 mt-0.5">
              {analytics.avg_latency_ms.toFixed(1)}ms
            </p>
          </div>
        </div>

        {(analytics.elixir_accuracy_pct !== null || analytics.spatial_accuracy_pct !== null) && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
              <span className="text-slate-500">Elixir Estimation Accuracy (Ground Truth)</span>
              <p className="text-lg font-extrabold font-mono text-fuchsia-700 mt-0.5">
                {analytics.elixir_accuracy_pct !== null
                  ? `${analytics.elixir_accuracy_pct.toFixed(1)}%`
                  : 'N/A'}
              </p>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
              <span className="text-slate-500">Spatial Mapping Accuracy (Ground Truth)</span>
              <p className="text-lg font-extrabold font-mono text-emerald-700 mt-0.5">
                {analytics.spatial_accuracy_pct !== null
                  ? `${analytics.spatial_accuracy_pct.toFixed(1)}%`
                  : 'N/A (provide expected_location)'}
              </p>
            </div>
          </div>
        )}

        {/* Real Charts */}
        {analytics.commands_recognized > 0 ? (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-2">
            <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">
                End-to-End Processing Latency (ms)
              </p>
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={analytics.latency_series}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="label" tick={{ fill: '#475569', fontSize: 10 }} />
                    <YAxis tick={{ fill: '#475569', fontSize: 10 }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#ffffff',
                        borderColor: '#cbd5e1',
                        borderRadius: 10,
                        fontSize: 12,
                      }}
                    />
                    <Line
                      type="monotone"
                      dataKey="latency_ms"
                      stroke="#2563eb"
                      strokeWidth={2.5}
                      dot={{ r: 3.5 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-2xl bg-slate-50 border border-slate-200 p-4">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">
                Command State Outcomes
              </p>
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={outcomeData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="state" tick={{ fill: '#475569', fontSize: 10 }} />
                    <YAxis allowDecimals={false} tick={{ fill: '#475569', fontSize: 10 }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#ffffff',
                        borderColor: '#cbd5e1',
                        borderRadius: 10,
                        fontSize: 12,
                      }}
                    />
                    <Bar dataKey="count" fill="#7c3aed" radius={[8, 8, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        ) : (
          <div className="rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 p-8 text-center text-sm text-slate-500">
            Execute commands in the Dashboard or Voice Command Center to populate real telemetry charts.
          </div>
        )}
      </div>

      {/* Accessibility & System Settings + Custom Voice Aliases */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="glass-panel rounded-2xl p-5 space-y-4">
          <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Settings className="h-4 w-4 text-violet-600" /> AI, Audio & Accessibility Settings
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <label className="space-y-1">
              <span className="font-semibold text-slate-600">Microphone Input</span>
              <select
                value={settings.microphone_id}
                onChange={(e) => void onUpdateSettings({ ...settings, microphone_id: e.target.value })}
                className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-slate-900 font-medium"
              >
                <option value="default">System Default Microphone</option>
                {devices.map((d, idx) => (
                  <option key={d.deviceId || idx} value={d.deviceId}>
                    {d.label || `Audio Input ${idx + 1}`}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="font-semibold text-slate-600">Speech Recognition Model</span>
              <select
                value={settings.speech_model}
                onChange={(e) => void onUpdateSettings({ ...settings, speech_model: e.target.value })}
                className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-slate-900 font-medium"
              >
                <option value="auto">Auto ({speechStatus.active_engine})</option>
                <option value="faster-whisper">Faster-Whisper (local)</option>
                <option value="vosk">Vosk (local)</option>
                <option value="browser">Browser Web Speech API</option>
              </select>
            </label>
          </div>

          <div className="space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="font-semibold text-slate-700">Confidence Guard Threshold</span>
              <span className="font-mono font-bold text-blue-600">
                {Math.round(settings.confidence_threshold * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0.4}
              max={0.95}
              step={0.05}
              value={settings.confidence_threshold}
              onChange={(e) =>
                void onUpdateSettings({ ...settings, confidence_threshold: Number(e.target.value) })
              }
              className="w-full accent-blue-600"
            />
          </div>

          <div className="space-y-2 text-xs">
            <div className="flex justify-between">
              <span className="font-semibold text-slate-700">Speech Sensitivity</span>
              <span className="font-mono font-bold text-violet-600">
                {Math.round(settings.speech_sensitivity * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0.2}
              max={1.0}
              step={0.05}
              value={settings.speech_sensitivity}
              onChange={(e) =>
                void onUpdateSettings({ ...settings, speech_sensitivity: Number(e.target.value) })
              }
              className="w-full accent-violet-600"
            />
          </div>

          <label className="block space-y-1 text-xs">
            <span className="font-semibold text-slate-600">Confirmation Requirement</span>
            <select
              value={settings.confirmation_requirement}
              onChange={(e) =>
                void onUpdateSettings({
                  ...settings,
                  confirmation_requirement: e.target.value as AppSettings['confirmation_requirement'],
                })
              }
              className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-slate-900 font-medium"
            >
              <option value="low_confidence_only">Confirm Low-Confidence / Ambiguous Only</option>
              <option value="always">Always Require Player Confirmation</option>
              <option value="never">Auto-Execute Validated High-Speed Mode</option>
            </select>
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 text-xs">
            {[
              {
                key: 'large_text_mode' as const,
                label: 'Large-Text Accessibility Mode',
                icon: Accessibility,
              },
              {
                key: 'high_contrast_mode' as const,
                label: 'High-Contrast Mode',
                icon: Accessibility,
              },
              {
                key: 'audio_confirmation' as const,
                label: 'Audio / TTS Confirmation',
                icon: Volume2,
              },
              {
                key: 'simulation_mode' as const,
                label: 'Simulation Mode Enabled',
                icon: Settings,
              },
            ].map((toggle) => (
              <label
                key={toggle.key}
                className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 cursor-pointer"
              >
                <span className="font-semibold text-slate-800">{toggle.label}</span>
                <input
                  type="checkbox"
                  checked={settings[toggle.key]}
                  onChange={(e) =>
                    void onUpdateSettings({ ...settings, [toggle.key]: e.target.checked })
                  }
                  className="h-4 w-4 accent-blue-600"
                />
              </label>
            ))}
          </div>

          <div className="pt-3 border-t border-slate-200 space-y-2 text-xs">
            <span className="text-slate-500 font-bold uppercase tracking-wider">
              Target Execution Adapter
            </span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => void onSetExecutionMode('mock_simulation')}
                className={`rounded-xl border-2 px-3 py-2 font-bold cursor-pointer ${
                  executionStatus.mode === 'mock_simulation'
                    ? 'border-blue-500 bg-blue-50 text-blue-700'
                    : 'border-slate-200 bg-white text-slate-600'
                }`}
              >
                Mock Simulation
              </button>
              <button
                type="button"
                onClick={() => void onSetExecutionMode('adb_android')}
                className={`rounded-xl border-2 px-3 py-2 font-bold cursor-pointer ${
                  executionStatus.mode === 'adb_android'
                    ? 'border-emerald-500 bg-emerald-50 text-emerald-700'
                    : 'border-slate-200 bg-white text-slate-600'
                }`}
              >
                ADB Android / Emulator
              </button>
            </div>
            {executionStatus.adb_status && (
              <p className="text-[11px] text-slate-500">
                {executionStatus.adb_status.connected_devices.length > 0
                  ? `Connected ADB device(s): ${executionStatus.adb_status.connected_devices.join(', ')}`
                  : executionStatus.adb_status.error || 'No ADB device connected.'}
              </p>
            )}
          </div>
        </div>

        {/* Custom Voice Aliases */}
        <div className="glass-panel rounded-2xl p-5 space-y-4">
          <h3 className="text-base font-bold text-slate-900">Custom Voice Aliases</h3>
          <p className="text-xs text-slate-600">
            Map personalized spoken nicknames (e.g., “spinny” → “Valkyrie”, “fire” → “Fireball”) for
            accessible, low-effort voice control.
          </p>

          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              placeholder='Spoken alias (e.g. "spinny")'
              value={newAlias}
              onChange={(e) => setNewAlias(e.target.value)}
              className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
            />
            <select
              value={targetCard}
              onChange={(e) => setTargetCard(e.target.value)}
              className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900"
            >
              {cardsCatalog.map((c) => (
                <option key={c.name} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
            <button
              onClick={async () => {
                if (!newAlias.trim()) return;
                await onAddAlias(newAlias.trim(), targetCard);
                setNewAlias('');
              }}
              className="game-btn inline-flex items-center justify-center gap-1 rounded-xl bg-blue-600 hover:bg-blue-700 px-3.5 py-2 text-xs font-bold text-white cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" /> Add Alias
            </button>
          </div>

          <div className="space-y-2 max-h-64 overflow-y-auto scrollbar-thin pr-1">
            {Object.entries(aliases).length === 0 ? (
              <p className="text-xs text-slate-500">
                No custom aliases added yet. Built-in aliases (valk, fb, hog, mk, skellies, etc.) are
                always active.
              </p>
            ) : (
              Object.entries(aliases).map(([alias, card]) => (
                <div
                  key={alias}
                  className="flex items-center justify-between rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-mono font-bold text-blue-700">“{alias}”</span>
                    <span className="text-slate-400 mx-2">→</span>
                    <span className="font-bold text-slate-900">{card}</span>
                  </div>
                  <button
                    onClick={() => void onDeleteAlias(alias)}
                    className="text-slate-400 hover:text-rose-600 cursor-pointer"
                    aria-label={`Delete alias ${alias}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Full Command Audit Log */}
      <div className="glass-panel rounded-2xl p-5">
        <h3 className="text-base font-bold text-slate-900 mb-3">Full Command Execution History</h3>
        <div className="overflow-x-auto max-h-80 overflow-y-auto scrollbar-thin">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 font-bold uppercase text-slate-500">
                <th className="py-2 pr-3">Time</th>
                <th className="py-2 pr-3">Transcript</th>
                <th className="py-2 pr-3">Card / Target</th>
                <th className="py-2 pr-3">State</th>
                <th className="py-2 pr-3">Latency</th>
                <th className="py-2">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {history.map((h) => (
                <tr key={h.id} className="hover:bg-slate-50">
                  <td className="py-2 pr-3 font-mono text-slate-500 whitespace-nowrap">
                    {new Date(h.created_at).toLocaleTimeString()}
                  </td>
                  <td className="py-2 pr-3 font-medium text-slate-800 max-w-xs truncate">
                    {h.raw_segment}
                  </td>
                  <td className="py-2 pr-3 text-slate-700">
                    {h.card || '—'} @ {h.location_label || '—'}
                  </td>
                  <td className="py-2 pr-3">
                    <StateBadge state={h.state} />
                  </td>
                  <td className="py-2 pr-3 font-mono font-semibold text-emerald-700">
                    {h.latency_ms.toFixed(1)}ms
                  </td>
                  <td className="py-2 text-slate-600 max-w-sm truncate">
                    {h.rejection_reason || h.clarification_question || 'Validated'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
