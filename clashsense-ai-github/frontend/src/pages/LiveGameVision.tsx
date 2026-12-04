import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Eye,
  Layers,
  MonitorPlay,
  Play,
  Smartphone,
  Square,
  Upload,
} from 'lucide-react';
import type {
  CalibrationConfig,
  ExecutionAdapterStatus,
  GameState,
  VisionAnalysisResult,
} from '../types';
import { SourceBadge } from '../components/StatusBadge';

interface Props {
  vision: VisionAnalysisResult | null;
  gameState: GameState;
  calibration: CalibrationConfig;
  templates: string[];
  executionStatus: ExecutionAdapterStatus;
  onUploadScreenshot: (file: File, sourceMode: 'uploaded' | 'live') => Promise<void>;
  onRunSyntheticTestFrame: (registerTemplates: boolean) => Promise<void>;
  onRegisterTemplate: (file: File, slot: number, cardName: string) => Promise<void>;
  onAdbCapture: () => Promise<void>;
  onResumeArena?: () => Promise<void>;
  availableCards: string[];
}

export const LiveGameVision: React.FC<Props> = ({
  vision,
  gameState,
  calibration,
  templates,
  executionStatus,
  onUploadScreenshot,
  onRunSyntheticTestFrame,
  onRegisterTemplate,
  onAdbCapture,
  onResumeArena,
  availableCards,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const intervalRef = useRef<number | null>(null);
  const [lastFile, setLastFile] = useState<File | null>(null);
  const [showOverlay, setShowOverlay] = useState(true);
  const [busy, setBusy] = useState(false);
  const [regSlot, setRegSlot] = useState(1);
  const [regCard, setRegCard] = useState(availableCards[0] || 'Valkyrie');
  const [screenStreamActive, setScreenStreamActive] = useState(false);
  const [screenNote, setScreenNote] = useState<string | null>(null);

  const stopLiveStream = () => {
    if (intervalRef.current !== null) {
      window.clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setScreenStreamActive(false);
  };

  useEffect(() => {
    return () => stopLiveStream();
  }, []);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLastFile(file);
    setBusy(true);
    try {
      await onUploadScreenshot(file, 'uploaded');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleLiveStream = async () => {
    if (screenStreamActive) {
      stopLiveStream();
      return;
    }
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setScreenNote('Screen capture (getDisplayMedia) is not supported in this browser.');
      return;
    }
    setScreenNote(null);
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      streamRef.current = stream;
      setScreenStreamActive(true);
      const video = document.createElement('video');
      video.srcObject = stream;
      await video.play();

      const captureOnce = async () => {
        if (!streamRef.current) return;
        const canvas = document.createElement('canvas');
        canvas.width = video.videoWidth || 1080;
        canvas.height = video.videoHeight || 1920;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(video, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob((b) => resolve(b), 'image/png')
        );
        if (blob) {
          const file = new File([blob], 'live-capture.png', { type: 'image/png' });
          setLastFile(file);
          await onUploadScreenshot(file, 'live');
        }
      };

      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        stopLiveStream();
      });

      await captureOnce();
      intervalRef.current = window.setInterval(() => {
        void captureOnce();
      }, 900);
    } catch (err) {
      stopLiveStream();
      setScreenNote(
        err instanceof Error ? err.message : 'Screen capture cancelled or denied.'
      );
    }
  };

  const handleAdbCapture = async () => {
    setBusy(true);
    setScreenNote(null);
    try {
      await onAdbCapture();
    } catch (err) {
      setScreenNote(err instanceof Error ? err.message : 'ADB capture failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Controls */}
      <div className="glass-panel rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
              <Eye className="h-5 w-5 text-violet-600" /> Live Game Vision (OpenCV Pipeline)
            </h2>
            <SourceBadge source={vision?.source || gameState.source} />
          </div>
          <p className="text-sm text-slate-600 mt-1">
            Upload a screenshot, stream an emulator window, or capture via ADB. Unmatched cards
            report <code className="rounded bg-slate-100 px-1 font-mono text-slate-800">Unknown</code>;
            uncalibrated regions report{' '}
            <code className="rounded bg-slate-100 px-1 font-mono text-slate-800">Calibration required</code>.
          </p>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={handleFileChange}
          />
          <button
            onClick={() => fileInputRef.current?.click()}
            disabled={busy}
            className="game-btn inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2.5 text-sm font-bold text-white cursor-pointer disabled:opacity-50"
          >
            <Upload className="h-4 w-4" /> Upload Screenshot
          </button>

          <button
            onClick={handleToggleLiveStream}
            disabled={busy}
            className={`game-btn inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold text-white cursor-pointer disabled:opacity-50 ${
              screenStreamActive
                ? 'bg-rose-600 hover:bg-rose-700'
                : 'bg-emerald-600 hover:bg-emerald-700'
            }`}
          >
            {screenStreamActive ? (
              <>
                <Square className="h-4 w-4" /> Stop Live Stream
              </>
            ) : (
              <>
                <MonitorPlay className="h-4 w-4" /> Stream Emulator Window
              </>
            )}
          </button>

          <button
            onClick={handleAdbCapture}
            disabled={busy}
            title={executionStatus.adb_status?.error || 'Capture from connected Android/ADB emulator'}
            className="game-btn inline-flex items-center gap-2 rounded-xl border border-cyan-300 bg-cyan-50 hover:bg-cyan-100 px-4 py-2.5 text-sm font-bold text-cyan-800 cursor-pointer disabled:opacity-50"
          >
            <Smartphone className="h-4 w-4" /> ADB Android Capture
          </button>

          <button
            onClick={async () => {
              setBusy(true);
              try {
                await onRunSyntheticTestFrame(true);
              } finally {
                setBusy(false);
              }
            }}
            disabled={busy}
            className="game-btn inline-flex items-center gap-2 rounded-xl border border-violet-300 bg-violet-50 hover:bg-violet-100 px-4 py-2.5 text-sm font-bold text-violet-800 cursor-pointer disabled:opacity-50"
          >
            <Camera className="h-4 w-4" /> Test CV on Calibrated Frame
          </button>
        </div>
      </div>

      {screenNote && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-medium text-amber-900">
          {screenNote}
        </div>
      )}

      {(gameState.source !== 'Simulation' || !gameState.simulation_running) && (
        <div className="rounded-2xl border border-blue-200 bg-blue-50/80 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="text-xs text-blue-950 space-y-1">
            <p className="font-bold">
              {gameState.cards.some((c) => !c.available || c.name === 'Unknown')
                ? 'Some card slots from the screenshot are still Unknown'
                : 'Screenshot analyzed — arena movement is currently paused'}
            </p>
            <p className="text-blue-800">
              {gameState.cards.some((c) => !c.available || c.name === 'Unknown')
                ? 'Save Slot 1–4 templates in Card Template Registry on the right (it will re-analyze this pic automatically), or click "Test CV on Calibrated Frame".'
                : 'Click "Resume Arena & Move Units" to return to the 20 Hz RTS arena loop using these detected cards and elixir.'}
            </p>
          </div>
          {onResumeArena && (
            <button
              type="button"
              onClick={() => void onResumeArena()}
              className="game-btn shrink-0 inline-flex items-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 py-2 text-xs font-bold text-white cursor-pointer"
            >
              <Play className="h-3.5 w-3.5" /> Resume Arena & Move Units
            </button>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* Annotated Visual Overlay Preview */}
        <div className="xl:col-span-2 glass-panel rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Layers className="h-4 w-4 text-blue-600" /> Screenshot & ROI Overlay
            </h3>
            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={showOverlay}
                onChange={(e) => setShowOverlay(e.target.checked)}
                className="accent-blue-600"
              />
              Show OpenCV Region Overlay
            </label>
          </div>

          {vision?.overlay_image_base64 ? (
            <div className="flex justify-center rounded-2xl bg-slate-100 border border-slate-200 p-3">
              <img
                src={vision.overlay_image_base64}
                alt="OpenCV annotated screenshot preview"
                className="max-h-[540px] rounded-xl object-contain shadow-sm"
              />
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 py-20 text-center px-6">
              <Eye className="h-10 w-10 text-slate-400 mb-3" />
              <p className="text-sm font-bold text-slate-700">No screenshot analyzed yet</p>
              <p className="text-xs text-slate-500 mt-1 max-w-md">
                Upload a Clash Royale screenshot, stream your emulator window, or run the calibrated
                OpenCV test frame to inspect card slots, elixir bar HSV extraction, and bridge markers.
              </p>
            </div>
          )}

          {vision?.notes && vision.notes.length > 0 && (
            <div className="space-y-1.5">
              {vision.notes.map((n, idx) => (
                <div
                  key={idx}
                  className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-xs text-slate-700"
                >
                  {n}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Detection Telemetry & Template Registration */}
        <div className="space-y-5">
          <div className="glass-panel rounded-2xl p-5 space-y-3">
            <h3 className="text-base font-bold text-slate-900">Detection Readout</h3>
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="rounded-xl bg-slate-50 p-2.5 border border-slate-200">
                <span className="text-slate-500">Calibration</span>
                <p className="font-bold text-slate-900 mt-0.5">
                  {calibration.calibrated ? calibration.calibration_mode : 'Calibration required'}
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 p-2.5 border border-slate-200">
                <span className="text-slate-500">Image Size</span>
                <p className="font-mono font-bold text-slate-900 mt-0.5">
                  {vision ? `${vision.image_width}×${vision.image_height}` : '—'}
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 p-2.5 border border-slate-200">
                <span className="text-slate-500">Elixir Estimate</span>
                <p className="font-mono font-bold text-fuchsia-700 mt-0.5">
                  {vision?.elixir_estimate !== null && vision?.elixir_estimate !== undefined
                    ? `${vision.elixir_estimate.toFixed(1)} / 10`
                    : 'Not detected'}
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 p-2.5 border border-slate-200">
                <span className="text-slate-500">Elixir Confidence</span>
                <p className="font-mono font-bold text-blue-600 mt-0.5">
                  {vision ? `${Math.round(vision.elixir_confidence * 100)}%` : '—'}
                </p>
              </div>
            </div>

            <div className="space-y-2 pt-2">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Card Slot Regions
              </p>
              {(vision?.slots || []).map((slot) => (
                <div
                  key={slot.slot}
                  className="flex items-center justify-between rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-xs"
                >
                  <span className="font-mono font-semibold text-slate-500">Slot {slot.slot}</span>
                  <span
                    className={`font-bold ${
                      slot.matched ? 'text-emerald-700' : 'text-amber-700'
                    }`}
                  >
                    {slot.card_name}
                  </span>
                  <span className="font-mono font-semibold text-slate-700">
                    {Math.round(slot.confidence * 100)}%
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="glass-panel rounded-2xl p-5 space-y-3">
            <h3 className="text-base font-bold text-slate-900">Card Template Registry</h3>
            <p className="text-xs text-slate-600">
              Crop a card slot from your uploaded screenshot to register a real OpenCV reference template.
            </p>
            <div className="flex flex-wrap gap-1.5">
              {templates.length === 0 ? (
                <span className="text-xs text-slate-500">No templates registered yet.</span>
              ) : (
                templates.map((t) => (
                  <span
                    key={t}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-xs font-semibold text-emerald-700"
                  >
                    <CheckCircle2 className="h-3 w-3" /> {t}
                  </span>
                ))
              )}
            </div>

            {lastFile && (
              <div className="pt-2 border-t border-slate-200 space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={regSlot}
                    onChange={(e) => setRegSlot(Number(e.target.value))}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900"
                  >
                    {[1, 2, 3, 4].map((s) => (
                      <option key={s} value={s}>
                        Slot {s}
                      </option>
                    ))}
                  </select>
                  <select
                    value={regCard}
                    onChange={(e) => setRegCard(e.target.value)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900"
                  >
                    {availableCards.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  disabled={busy}
                  onClick={async () => {
                    if (!lastFile) return;
                    setBusy(true);
                    try {
                      await onRegisterTemplate(lastFile, regSlot, regCard);
                      await onUploadScreenshot(lastFile, 'uploaded');
                    } finally {
                      setBusy(false);
                    }
                  }}
                  className="game-btn w-full rounded-xl bg-violet-600 hover:bg-violet-700 py-2 text-xs font-bold text-white cursor-pointer disabled:opacity-50"
                >
                  Save Slot {regSlot} as {regCard} Template
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
