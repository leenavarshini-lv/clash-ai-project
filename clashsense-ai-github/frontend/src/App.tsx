import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Compass,
  Eye,
  Gauge,
  LayoutDashboard,
  Layers,
  Mic,
  Shield,
  Zap,
} from 'lucide-react';
import { api, getApiBase, getWebSocketUrl, setRuntimeApiBase, speakFeedback } from './api';
import { LiveOverlayHUD } from './components/LiveOverlayHUD';
import type {
  ActionRecord,
  AppSettings,
  FullAppState,
  GameState,
  VisionAnalysisResult,
} from './types';
import { MainDashboard } from './pages/MainDashboard';
import { VoiceCommandCenter } from './pages/VoiceCommandCenter';
import { LiveGameVision } from './pages/LiveGameVision';
import { CardElixirPage } from './pages/CardElixirPage';
import { SpatialArenaPage } from './pages/SpatialArenaPage';
import { AnalyticsSettingsPage } from './pages/AnalyticsSettingsPage';
import { buildHandPresets } from './utils/commandPresets';

type PageId = 'dashboard' | 'voice' | 'vision' | 'cards' | 'spatial' | 'analytics';

const NAV_ITEMS: Array<{ id: PageId; label: string; icon: React.FC<{ className?: string }> }> = [
  { id: 'dashboard', label: 'Main Dashboard', icon: LayoutDashboard },
  { id: 'voice', label: 'Voice Command Center', icon: Mic },
  { id: 'vision', label: 'Live Game Vision', icon: Eye },
  { id: 'cards', label: 'Card & Elixir', icon: Layers },
  { id: 'spatial', label: 'Spatial Arena', icon: Compass },
  { id: 'analytics', label: 'Analytics & Settings', icon: BarChart3 },
];

export default function App() {
  const [page, setPage] = useState<PageId>('dashboard');
  const [appState, setAppState] = useState<FullAppState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [backendUrlInput, setBackendUrlInput] = useState<string>(() => getApiBase());
  const [wsConnected, setWsConnected] = useState(false);
  const [listening, setListening] = useState(false);
  const [hudVisible, setHudVisible] = useState(true);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [speechError, setSpeechError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ kind: 'info' | 'error'; text: string } | null>(null);
  const recognitionRef = useRef<any>(null);
  const wantListeningRef = useRef(false);
  const ttsMuteUntilRef = useRef(0);
  const interimTimerRef = useRef<number | null>(null);
  const pendingInterimRef = useRef('');
  const lastSubmittedRef = useRef<{ text: string; time: number }>({ text: '', time: 0 });
  const speechNetworkErrCountRef = useRef(0);
  const didAutoStartRef = useRef(false);

  const showToast = useCallback((text: string, kind: 'info' | 'error' = 'info') => {
    setToast({ text, kind });
  }, []);

  const refreshState = useCallback(async () => {
    try {
      const data = await api.getState();
      setAppState(data);
      setLoadError(null);
      return data;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to connect to backend.';
      setLoadError(msg);
      showToast(msg, 'error');
      return null;
    }
  }, [showToast]);

  useEffect(() => {
    void (async () => {
      const data = await refreshState();
      if (
        data &&
        !didAutoStartRef.current &&
        data.game_state.source === 'Simulation' &&
        !data.game_state.simulation_running
      ) {
        didAutoStartRef.current = true;
        await api.startLiveMatch();
        await refreshState();
      }
    })();
  }, [refreshState]);

  // WebSocket live updates
  useEffect(() => {
    let ws: WebSocket | null = null;
    let closedByUser = false;
    let reconnectTimer: number | undefined;

    const connect = () => {
      const wsUrl = getWebSocketUrl();
      ws = new WebSocket(wsUrl);

      ws.onopen = () => setWsConnected(true);
      ws.onclose = () => {
        setWsConnected(false);
        if (!closedByUser) {
          reconnectTimer = window.setTimeout(connect, 2000);
        }
      };
      ws.onerror = () => {
        setWsConnected(false);
      };
      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data);
          setAppState((prev) => {
            if (!prev) return prev;
            if (msg.type === 'init') {
              return {
                ...prev,
                game_state: msg.payload.game_state,
                queue: msg.payload.queue,
                analytics: msg.payload.analytics,
              };
            }
            if (msg.type === 'game_state') {
              return { ...prev, game_state: msg.payload as GameState };
            }
            if (msg.type === 'queue_update') {
              return { ...prev, queue: msg.payload as ActionRecord[] };
            }
            if (msg.type === 'analytics_update') {
              return { ...prev, analytics: msg.payload };
            }
            if (msg.type === 'vision_update') {
              return { ...prev, last_vision: msg.payload as VisionAnalysisResult };
            }
            if (msg.type === 'execution_update') {
              return { ...prev, execution_adapter: msg.payload };
            }
            if (msg.type === 'action_update') {
              const updated = msg.payload as ActionRecord;
              const exists = prev.history.some((h) => h.id === updated.id);
              const nextHistory = exists
                ? prev.history.map((h) => (h.id === updated.id ? updated : h))
                : [updated, ...prev.history];
              return { ...prev, history: nextHistory };
            }
            return prev;
          });
        } catch {
          // ignore malformed ws frame
        }
      };
    };

    connect();
    return () => {
      closedByUser = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, []);

  // Keyboard accessibility shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && e.key >= '1' && e.key <= '6') {
        const idx = Number(e.key) - 1;
        if (NAV_ITEMS[idx]) {
          e.preventDefault();
          setPage(NAV_ITEMS[idx].id);
        }
      }
      if (e.key === 'Escape' && listening) {
        stopListening();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const handleSubmitCommand = useCallback(
    async (
      text: string,
      speechConfidence = 0.95,
      mode: 'text' | 'voice_browser' = 'text'
    ) => {
      try {
        const res = await api.submitCommand(text, speechConfidence, mode);
        if (
          res.game_state.source === 'Simulation' &&
          !res.game_state.simulation_running &&
          res.game_state.units.length > 0
        ) {
          await api.startSimulation();
        }
        await refreshState();
        const summary = res.actions
          .map(
            (a) =>
              a.status_message || `${a.card || 'Command'} → ${a.state.replace(/_/g, ' ')}`
          )
          .join(' | ');
        const rate = (res as { analytics?: { success_rate_pct?: number } }).analytics?.success_rate_pct;
        const rateSuffix = typeof rate === 'number' ? ` • Success Rate: ${rate.toFixed(1)}%` : '';
        showToast(`${summary || 'Command processed.'}${rateSuffix}`);
        if (appState?.settings.audio_confirmation && res.actions.length > 0) {
          const first = res.actions[0];
          const spokenMsg =
            first.rejection_reason ||
            first.clarification_question ||
            res.actions
              .map((a) => `${a.card} ${a.state === 'EXECUTED' ? 'executed' : a.state.toLowerCase().replace(/_/g, ' ')}`)
              .join(', then ');
          ttsMuteUntilRef.current = Date.now() + 1800;
          speakFeedback(spokenMsg, true);
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Command submission failed.', 'error');
      }
    },
    [appState?.settings.audio_confirmation, refreshState, showToast]
  );

  const submitVoicePhrase = useCallback(
    (phrase: string, rawConf: number) => {
      const cleaned = phrase.trim();
      if (!cleaned || cleaned.length < 2) return;
      const now = Date.now();
      const prev = lastSubmittedRef.current.text.toLowerCase();
      const curr = cleaned.toLowerCase();
      if (
        now - lastSubmittedRef.current.time < 2200 &&
        (prev === curr || prev.startsWith(curr) || curr.startsWith(prev))
      ) {
        return;
      }
      lastSubmittedRef.current = { text: cleaned, time: now };
      const effectiveSpeechConf =
        typeof rawConf === 'number' && rawConf > 0 ? Math.max(0.86, rawConf) : 0.9;
      void handleSubmitCommand(cleaned, effectiveSpeechConf, 'voice_browser');
    },
    [handleSubmitCommand]
  );

  const spawnRecognition = useCallback(() => {
    const SpeechRec =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec || !wantListeningRef.current) return;

    try {
      const rec = new SpeechRec();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = 'en-US';
      rec.maxAlternatives = 1;

      rec.onresult = (event: any) => {
        speechNetworkErrCountRef.current = 0;
        setSpeechError(null);
        if (Date.now() < ttsMuteUntilRef.current) {
          return;
        }
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          const text = (result[0]?.transcript || '').trim();
          const rawConf = Number(result[0]?.confidence || 0);
          if (result.isFinal && text) {
            if (interimTimerRef.current !== null) {
              window.clearTimeout(interimTimerRef.current);
              interimTimerRef.current = null;
            }
            pendingInterimRef.current = '';
            setLiveTranscript(text);
            submitVoicePhrase(text, rawConf);
          } else if (text) {
            interim += (interim ? ' ' : '') + text;
          }
        }
        if (interim.trim()) {
          const phrase = interim.trim();
          pendingInterimRef.current = phrase;
          setLiveTranscript(phrase);
          if (interimTimerRef.current !== null) {
            window.clearTimeout(interimTimerRef.current);
          }
          // Wait for a natural pause (~1.4s) and >=2 words before flushing interim text
          if (phrase.split(/\s+/).length >= 2) {
            interimTimerRef.current = window.setTimeout(() => {
              if (wantListeningRef.current && Date.now() >= ttsMuteUntilRef.current) {
                pendingInterimRef.current = '';
                submitVoicePhrase(phrase, 0.9);
              }
            }, 1400);
          }
        }
      };

      rec.onerror = (event: any) => {
        const errCode = event?.error || 'unknown';
        if (errCode === 'no-speech' || errCode === 'aborted') {
          return;
        }
        if (errCode === 'not-allowed' || errCode === 'service-not-allowed' || errCode === 'audio-capture') {
          wantListeningRef.current = false;
          setListening(false);
          const msg =
            errCode === 'audio-capture'
              ? 'No working microphone input detected (audio-capture). Check mic permissions.'
              : `Speech recognition blocked (${errCode}). Open in Google Chrome and allow microphone access.`;
          setSpeechError(msg);
          showToast(msg, 'error');
          return;
        }
        if (errCode === 'network') {
          speechNetworkErrCountRef.current += 1;
          if (speechNetworkErrCountRef.current >= 2) {
            wantListeningRef.current = false;
            setListening(false);
            const msg =
              'Speech-to-text network error: Web Speech API requires standard Google Chrome with internet access (embedded browser panes block Google Speech). Open http://127.0.0.1:8000 in Google Chrome or type below.';
            setSpeechError(msg);
            showToast(msg, 'error');
          }
          return;
        }
        const msg = `Voice recognition error: ${errCode}`;
        setSpeechError(msg);
        showToast(msg, 'error');
      };

      rec.onend = () => {
        recognitionRef.current = null;
        if (
          pendingInterimRef.current &&
          pendingInterimRef.current.split(/\s+/).length >= 2 &&
          Date.now() >= ttsMuteUntilRef.current
        ) {
          const leftover = pendingInterimRef.current;
          pendingInterimRef.current = '';
          submitVoicePhrase(leftover, 0.88);
        }
        if (wantListeningRef.current) {
          window.setTimeout(() => {
            if (wantListeningRef.current) {
              spawnRecognition();
            }
          }, 120);
        } else {
          setListening(false);
        }
      };

      rec.start();
      recognitionRef.current = rec;
    } catch (err) {
      setSpeechError(err instanceof Error ? err.message : 'Unable to start speech recognition.');
      if (wantListeningRef.current) {
        window.setTimeout(() => {
          if (wantListeningRef.current) spawnRecognition();
        }, 300);
      }
    }
  }, [showToast, submitVoicePhrase]);

  const startListening = useCallback(() => {
    const SpeechRec =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    speechNetworkErrCountRef.current = 0;
    pendingInterimRef.current = '';
    setSpeechError(null);
    setLiveTranscript('');
    wantListeningRef.current = true;
    setListening(true);

    if (!SpeechRec) {
      const msg =
        'Browser Web SpeechRecognition is unavailable in this browser; open in Google Chrome or use manual text input.';
      setSpeechError(msg);
      showToast(msg, 'error');
      return;
    }

    if (!recognitionRef.current) {
      spawnRecognition();
      showToast('Continuous hands-free voice listening active (auto-reconnecting).');
    }
  }, [showToast, spawnRecognition]);

  const stopListening = useCallback(() => {
    wantListeningRef.current = false;
    if (interimTimerRef.current !== null) {
      window.clearTimeout(interimTimerRef.current);
      interimTimerRef.current = null;
    }
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    recognitionRef.current = null;
    setListening(false);
  }, []);

  if (!appState) {
    return (
      <div className="min-h-screen bg-[#f3f6fb] flex items-center justify-center p-4 text-slate-800">
        <div className="glass-panel max-w-md w-full rounded-2xl p-6 text-center space-y-3">
          {!loadError ? (
            <>
              <div className="h-8 w-8 mx-auto rounded-full border-2 border-blue-600 border-t-transparent animate-spin" />
              <p className="text-sm font-mono font-semibold">
                Initializing ClashSense AI Control Center...
              </p>
            </>
          ) : (
            <>
              <h2 className="text-base font-extrabold text-rose-700">
                Cannot Connect to ClashSense Backend
              </h2>
              <p className="rounded-xl bg-rose-50 border border-rose-200 p-2.5 text-xs font-mono text-rose-800">
                {loadError}
              </p>
              <p className="text-xs text-slate-600">
                Make sure the FastAPI backend is running (<code>./start.sh</code> locally) or connect
                to your deployed Render/Railway backend URL below (or set <code>VITE_API_BASE</code>{' '}
                in Vercel).
              </p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setRuntimeApiBase(backendUrlInput);
                  setLoadError(null);
                  window.location.reload();
                }}
                className="space-y-2 pt-1 text-left"
              >
                <input
                  type="url"
                  value={backendUrlInput}
                  onChange={(e) => setBackendUrlInput(e.target.value)}
                  placeholder="https://your-backend.onrender.com"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900"
                />
                <div className="flex gap-2">
                  <button
                    type="submit"
                    className="game-btn flex-1 rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-bold text-white cursor-pointer"
                  >
                    Connect Backend
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRuntimeApiBase('');
                      setBackendUrlInput('');
                      setLoadError(null);
                      void refreshState();
                    }}
                    className="rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 cursor-pointer"
                  >
                    Retry
                  </button>
                </div>
              </form>
            </>
          )}
        </div>
      </div>
    );
  }

  const rootClass = [
    'min-h-screen bg-[#f3f6fb] text-slate-900 flex flex-col',
    appState.settings.large_text_mode ? 'large-text' : '',
    appState.settings.high_contrast_mode ? 'high-contrast' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={rootClass}>
      {/* Top Header */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-md shadow-xs">
        <div className="mx-auto max-w-7xl px-4 py-3 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 shadow-sm">
              <Shield className="h-5 w-5 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-extrabold tracking-tight text-slate-900">
                  ClashSense <span className="text-blue-600">AI</span>
                </h1>
                <span className="rounded-md bg-blue-50 border border-blue-200 px-2 py-0.5 text-[10px] font-mono font-bold uppercase text-blue-700">
                  Game Controller
                </span>
              </div>
              <p className="text-xs text-slate-500 font-medium">
                Voice-to-Action Clash Royale Accessibility & Hands-Free Assistant
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 text-xs">
            <button
              onClick={() => setHudVisible((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-bold cursor-pointer transition ${
                hudVisible
                  ? 'border-blue-300 bg-blue-50 text-blue-700'
                  : 'border-slate-200 bg-white text-slate-600 hover:text-slate-900'
              }`}
              title="Toggle floating Live Match HUD Overlay"
            >
              <Gauge className="h-3.5 w-3.5" />
              Live HUD
            </button>
            <div className="hidden sm:flex items-center gap-1.5 rounded-xl border border-fuchsia-200 bg-fuchsia-50 px-3 py-1.5">
              <Zap className="h-3.5 w-3.5 text-fuchsia-600" />
              <span className="font-mono font-extrabold text-fuchsia-900">
                {appState.game_state.elixir.toFixed(1)}
              </span>
              <span className="text-fuchsia-700 font-medium">/ {appState.game_state.max_elixir}</span>
            </div>
            <div
              className={`flex items-center gap-1.5 rounded-xl border px-3 py-1.5 font-semibold ${
                wsConnected
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                  : 'border-amber-200 bg-amber-50 text-amber-700'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  wsConnected ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'
                }`}
              />
              {wsConnected ? 'Live Sync' : 'Reconnecting'}
            </div>
          </div>
        </div>

        {/* 6 Connected Pages Navigation */}
        <nav
          aria-label="Primary Navigation"
          className="mx-auto max-w-7xl px-4 pb-2.5 flex gap-1.5 overflow-x-auto scrollbar-thin"
        >
          {NAV_ITEMS.map((item, idx) => {
            const Icon = item.icon;
            const active = page === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setPage(item.id)}
                title={`Alt+${idx + 1}`}
                className={`inline-flex items-center gap-2 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
                  active
                    ? 'bg-blue-600 text-white shadow-[0_3px_0_#1d4ed8]'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Toast Notification */}
      {toast && (
        <div className="mx-auto w-full max-w-7xl px-4 pt-4">
          <div
            className={`flex items-center justify-between rounded-xl border px-4 py-2.5 text-xs font-semibold ${
              toast.kind === 'error'
                ? 'border-rose-300 bg-rose-50 text-rose-800'
                : 'border-blue-300 bg-blue-50 text-blue-800'
            }`}
          >
            <span>{toast.text}</span>
            <button
              onClick={() => setToast(null)}
              className="ml-4 text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Active Page Content */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6">
        {page === 'dashboard' && (
          <MainDashboard
            wsConnected={wsConnected}
            listening={listening}
            transcript={liveTranscript}
            speechError={speechError}
            microphoneId={appState.settings.microphone_id}
            gameState={appState.game_state}
            calibration={appState.calibration}
            scenarios={appState.scenarios || []}
            analytics={appState.analytics}
            history={appState.history}
            queue={appState.queue}
            speechStatus={appState.speech}
            executionStatus={appState.execution_adapter}
            onStartListening={startListening}
            onStopListening={stopListening}
            onStartLiveMatch={async () => {
              await api.startLiveMatch();
              await refreshState();
              showToast('Live Clash Royale match started!');
            }}
            onResumeLiveMatch={async () => {
              await api.resumeLiveMatch();
              await refreshState();
              showToast('Resumed Live Clash Royale match mode.');
            }}
            onStopSimulation={async () => {
              await api.stopSimulation();
              await refreshState();
              showToast('Match paused.');
            }}
            onResetGameState={async () => {
              await api.resetSimulation(false);
              await api.startLiveMatch();
              await refreshState();
              showToast('Match reset & restarted.');
            }}
            onRunDemoScenario={async () => {
              const { compoundCommand } = buildHandPresets(
                appState.game_state.cards,
                appState.cards_catalog
              );
              await handleSubmitCommand(compoundCommand, 0.96, 'text');
            }}
            onSubmitCommand={handleSubmitCommand}
            onLoadScenario={async (scenarioId, autoRun) => {
              const res = await api.loadScenario(scenarioId, true, autoRun);
              await refreshState();
              showToast(
                autoRun
                  ? `Loaded "${res.scenario.title}" and executed voice command.`
                  : `Loaded scenario "${res.scenario.title}" (${res.scenario.elixir} elixir, ${res.scenario.regen_multiplier}x regen).`
              );
            }}
          />
        )}

        {page === 'voice' && (
          <VoiceCommandCenter
            listening={listening}
            transcript={liveTranscript}
            speechStatus={appState.speech}
            settings={appState.settings}
            history={appState.history}
            handCards={appState.game_state.cards}
            cardsCatalog={appState.cards_catalog}
            onStartListening={startListening}
            onStopListening={stopListening}
            onSubmitCommand={handleSubmitCommand}
            onResolveConfirmation={async (id, payload) => {
              await api.resolveCommand(id, payload);
              await refreshState();
            }}
            onCancelAction={async (id) => {
              await api.cancelCommand(id);
              await refreshState();
            }}
          />
        )}

        {page === 'vision' && (
          <LiveGameVision
            vision={appState.last_vision}
            gameState={appState.game_state}
            calibration={appState.calibration}
            templates={appState.templates}
            executionStatus={appState.execution_adapter}
            availableCards={appState.cards_catalog.map((c) => c.name)}
            onUploadScreenshot={async (file, mode) => {
              await api.analyzeScreenshot(file, file.name, mode);
              await refreshState();
              showToast(`Screenshot analyzed (${mode === 'live' ? 'Live detection' : 'Uploaded screenshot'}).`);
            }}
            onRunSyntheticTestFrame={async (registerTemplates) => {
              await api.runSyntheticTestFrame(registerTemplates);
              await refreshState();
              showToast('OpenCV pipeline analyzed calibrated test screenshot.');
            }}
            onRegisterTemplate={async (file, slot, cardName) => {
              await api.registerTemplate(file, slot, cardName);
              await refreshState();
              showToast(`Saved template for ${cardName} from Slot ${slot}.`);
            }}
            onAdbCapture={async () => {
              await api.adbCaptureFrame();
              await refreshState();
              showToast('Captured live frame from ADB Android/Emulator.');
            }}
            onResumeArena={async () => {
              await api.resumeLiveMatch();
              await refreshState();
              setPage('dashboard');
              showToast('Resumed 20 Hz arena simulation and unit movement.');
            }}
          />
        )}

        {page === 'cards' && (
          <CardElixirPage
            gameState={appState.game_state}
            cardsCatalog={appState.cards_catalog}
            queue={appState.queue}
            onUpdateHand={async (slots) => {
              await api.updateHand(slots);
              await refreshState();
              showToast('Card hand updated.');
            }}
            onUpdateElixir={async (elixir, regen) => {
              await api.updateElixir(elixir, regen);
              await refreshState();
              showToast(`Elixir set to ${elixir.toFixed(1)} (${regen}x regen).`);
            }}
            onCancelQueued={async (id) => {
              await api.cancelCommand(id);
              await refreshState();
            }}
          />
        )}

        {page === 'spatial' && (
          <SpatialArenaPage
            calibration={appState.calibration}
            cardsCatalog={appState.cards_catalog}
            handCards={appState.game_state.cards}
            units={appState.game_state.units}
            projectiles={appState.game_state.projectiles || []}
            spellEffects={appState.game_state.spell_effects || []}
            towersStatus={appState.game_state.towers}
            successRatePct={appState.analytics.success_rate_pct ?? 0}
            listening={listening}
            transcript={liveTranscript}
            speechError={speechError}
            microphoneId={appState.settings.microphone_id}
            lastAction={appState.history[0] || null}
            onStartListening={startListening}
            onStopListening={stopListening}
            onSubmitCommand={handleSubmitCommand}
            onUpdateTowers={async (payload) => {
              await api.updateTowers(payload);
              await refreshState();
              showToast('Updated enemy tower status.');
            }}
            onPreviewSpatial={(location, cardName) => api.previewSpatial(location, cardName)}
            onUpdateCalibration={async (payload) => {
              await api.updateCalibration(payload);
              await refreshState();
              showToast('Spatial arena calibration updated.');
            }}
            onResetCalibration={async () => {
              await api.resetCalibration();
              await refreshState();
              showToast('Reset to simulated default calibration.');
            }}
            onAddCustomLocation={async (key, label, nx, ny) => {
              await api.addCustomLocation(key, label, nx, ny);
              await refreshState();
              showToast(`Saved custom location "${label}".`);
            }}
          />
        )}

        {page === 'analytics' && (
          <AnalyticsSettingsPage
            analytics={appState.analytics}
            history={appState.history}
            settings={appState.settings}
            aliases={appState.aliases}
            cardsCatalog={appState.cards_catalog}
            speechStatus={appState.speech}
            executionStatus={appState.execution_adapter}
            onUpdateSettings={async (next: AppSettings) => {
              await api.updateSettings(next);
              await refreshState();
            }}
            onSetExecutionMode={async (mode) => {
              await api.setExecutionMode(mode);
              await refreshState();
              showToast(`Execution adapter switched to ${mode}.`);
            }}
            onAddAlias={async (alias, targetCard) => {
              await api.addAlias(alias, targetCard);
              await refreshState();
              showToast(`Alias "${alias}" → ${targetCard} saved.`);
            }}
            onDeleteAlias={async (alias) => {
              await api.deleteAlias(alias);
              await refreshState();
            }}
            onClearHistory={async () => {
              await api.clearHistory();
              await refreshState();
              showToast('Command history cleared.');
            }}
          />
        )}
      </main>

      <LiveOverlayHUD
        visible={hudVisible}
        listening={listening}
        transcript={liveTranscript}
        gameState={appState.game_state}
        lastAction={appState.history[0] || null}
        queue={appState.queue}
        successRatePct={appState.analytics.success_rate_pct ?? 0}
        executionStatus={appState.execution_adapter}
        onClose={() => setHudVisible(false)}
      />
    </div>
  );
}
