import type {
  ActionRecord,
  AnalyticsSummary,
  AppSettings,
  CalibrationConfig,
  ClashScenario,
  FullAppState,
  GameState,
  ParseResult,
  SpatialCoordinate,
  VisionAnalysisResult,
} from './types';

const RUNTIME_API_STORAGE_KEY = 'clashsense_api_base';

export function getApiBase(): string {
  const saved =
    typeof window !== 'undefined' ? window.localStorage.getItem(RUNTIME_API_STORAGE_KEY) || '' : '';
  const raw = saved || import.meta.env.VITE_API_BASE || '';
  return raw.trim().replace(/\/+$/, '');
}

export function setRuntimeApiBase(url: string): void {
  if (typeof window === 'undefined') return;
  const cleaned = url.trim().replace(/\/+$/, '');
  if (cleaned) {
    window.localStorage.setItem(RUNTIME_API_STORAGE_KEY, cleaned);
  } else {
    window.localStorage.removeItem(RUNTIME_API_STORAGE_KEY);
  }
}

export function getWebSocketUrl(): string {
  const base = getApiBase();
  if (base) {
    return `${base.replace(/^http/i, 'ws')}/ws`;
  }
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const base = getApiBase();
  const fullUrl = url.startsWith('http') ? url : `${base}${url}`;
  const res = await fetch(fullUrl, init);
  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const err = await res.json();
      detail = err.detail || detail;
    } catch {
      // ignore json parse error
    }
    throw new Error(detail);
  }
  return res.json() as Promise<T>;
}

export const api = {
  getState: () => request<FullAppState>('/api/state'),

  startSimulation: () =>
    request<{ game_state: GameState }>('/api/simulation/start', { method: 'POST' }),

  startLiveMatch: () =>
    request<{ game_state: GameState }>('/api/match/start', { method: 'POST' }),

  resumeLiveMatch: () =>
    request<{ game_state: GameState }>('/api/match/resume', { method: 'POST' }),

  stopSimulation: () =>
    request<{ game_state: GameState }>('/api/simulation/stop', { method: 'POST' }),

  resetSimulation: (clearHistory = false) =>
    request<{ game_state: GameState; queue: ActionRecord[]; analytics: AnalyticsSummary }>(
      `/api/simulation/reset?clear_history=${clearHistory}`,
      { method: 'POST' }
    ),

  updateHand: (slots: string[]) =>
    request<{ game_state: GameState }>('/api/simulation/hand', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slots }),
    }),

  updateElixir: (elixir: number, regen_multiplier?: number) =>
    request<{ game_state: GameState }>('/api/simulation/elixir', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ elixir, regen_multiplier }),
    }),

  updateTowers: (payload: {
    enemy_left_broken?: boolean;
    enemy_right_broken?: boolean;
    enemy_king_broken?: boolean;
  }) =>
    request<{ game_state: GameState }>('/api/simulation/towers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  submitCommand: (
    text: string,
    speech_confidence = 0.95,
    input_mode: 'text' | 'voice_browser' | 'voice_local' = 'text',
    expected_location?: string
  ) =>
    request<{ parse: ParseResult; actions: ActionRecord[]; game_state: GameState }>(
      '/api/commands',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, speech_confidence, input_mode, expected_location }),
      }
    ),

  resolveCommand: (
    actionId: string,
    payload: { location?: string; card?: string; confirm: boolean }
  ) =>
    request<{ action: ActionRecord; game_state: GameState }>(
      `/api/commands/${actionId}/resolve`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    ),

  cancelCommand: (actionId: string) =>
    request<{ action: ActionRecord }>(`/api/commands/${actionId}/cancel`, {
      method: 'POST',
    }),

  analyzeScreenshot: (file: Blob, filename: string, sourceMode: 'uploaded' | 'live' = 'uploaded') => {
    const fd = new FormData();
    fd.append('file', file, filename);
    fd.append('source_mode', sourceMode);
    return request<{ vision: VisionAnalysisResult; game_state: GameState }>(
      '/api/vision/analyze',
      { method: 'POST', body: fd }
    );
  },

  runSyntheticTestFrame: (registerTemplates = true, cards?: string[], elixir?: number) =>
    request<{ vision: VisionAnalysisResult; game_state: GameState; templates: string[] }>(
      '/api/vision/test-frame',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ register_templates: registerTemplates, cards, elixir }),
      }
    ),

  registerTemplate: (file: Blob, slot: number, cardName: string) => {
    const fd = new FormData();
    fd.append('file', file, 'screenshot.png');
    fd.append('slot', String(slot));
    fd.append('card_name', cardName);
    return request<{ saved: boolean; templates: string[] }>('/api/vision/register-template', {
      method: 'POST',
      body: fd,
    });
  },

  previewSpatial: (location: string, cardName?: string) =>
    request<{
      matched_key: string | null;
      matched_label: string | null;
      confidence: number;
      ambiguous: boolean;
      options: string[];
      clarification_question: string | null;
      spatial: SpatialCoordinate;
    }>('/api/spatial/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ location, card_name: cardName || null }),
    }),

  updateCalibration: (payload: Partial<CalibrationConfig>) =>
    request<{ calibration: CalibrationConfig }>('/api/spatial/calibration', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  resetCalibration: () =>
    request<{ calibration: CalibrationConfig }>('/api/spatial/calibration/reset', {
      method: 'POST',
    }),

  addCustomLocation: (key: string, label: string, norm_x: number, norm_y: number) =>
    request<{ calibration: CalibrationConfig }>('/api/spatial/locations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, label, norm_x, norm_y }),
    }),

  updateSettings: (settings: AppSettings) =>
    request<{ settings: AppSettings }>('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(settings),
    }),

  addAlias: (alias: string, target_card: string) =>
    request<{ aliases: Record<string, string> }>('/api/aliases', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ alias, target_card }),
    }),

  deleteAlias: (alias: string) =>
    request<{ aliases: Record<string, string> }>(
      `/api/aliases/${encodeURIComponent(alias)}`,
      { method: 'DELETE' }
    ),

  clearHistory: () =>
    request<{ ok: boolean; analytics: AnalyticsSummary }>('/api/analytics/history', {
      method: 'DELETE',
    }),

  loadScenario: (scenarioId: string, startSimulation = true, autoRun = false) =>
    request<{
      scenario: ClashScenario;
      game_state: GameState;
      command_result: { parse: ParseResult; actions: ActionRecord[]; game_state: GameState } | null;
    }>(
      `/api/scenarios/${encodeURIComponent(scenarioId)}/load?start_simulation=${startSimulation}&auto_run=${autoRun}`,
      { method: 'POST' }
    ),

  setExecutionMode: (mode: 'mock_simulation' | 'adb_android') =>
    request<{ execution_adapter: Record<string, unknown> }>('/api/execution/mode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode }),
    }),

  adbCaptureFrame: () =>
    request<{ vision: VisionAnalysisResult; game_state: GameState }>('/api/vision/adb-capture', {
      method: 'POST',
    }),
};

export function speakFeedback(text: string, enabled: boolean): void {
  if (!enabled || typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return;
  }
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = 1.05;
    utter.volume = 0.85;
    window.speechSynthesis.speak(utter);
  } catch {
    // ignore speech synthesis restrictions
  }
}
