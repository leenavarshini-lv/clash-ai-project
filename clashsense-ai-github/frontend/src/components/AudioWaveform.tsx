import React, { useEffect, useRef, useState } from 'react';

interface Props {
  active: boolean;
  deviceId?: string;
}

export const AudioWaveform: React.FC<Props> = ({ active, deviceId }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [vadSpeech, setVadSpeech] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    let cancelled = false;
    let lastVad = false;
    let stream: MediaStream | null = null;
    let audioCtx: AudioContext | null = null;
    let analyser: AnalyserNode | null = null;
    let freqData: Uint8Array<ArrayBuffer> | null = null;
    let timeData: Uint8Array<ArrayBuffer> | null = null;

    const drawIdle = (phase: number) => {
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);
      const bars = 42;
      const barW = w / bars;
      for (let i = 0; i < bars; i++) {
        const amp = active
          ? 0.22 + 0.40 * Math.abs(Math.sin(phase * 0.08 + i * 0.35))
          : 0.08;
        const barH = Math.max(4, amp * (h - 10));
        ctx.fillStyle = active ? '#2563eb' : '#cbd5e1';
        ctx.fillRect(i * barW + 2, (h - barH) / 2, Math.max(2, barW - 4), barH);
      }
    };

    let tick = 0;
    const render = () => {
      tick += 1;
      if (analyser && freqData && timeData) {
        analyser.getByteFrequencyData(freqData);
        analyser.getByteTimeDomainData(timeData);

        // 20ms-frame RMS energy VAD
        let sumSq = 0;
        for (let i = 0; i < timeData.length; i++) {
          const norm = (timeData[i] - 128) / 128;
          sumSq += norm * norm;
        }
        const rms = Math.sqrt(sumSq / timeData.length);
        const speaking = rms > 0.025;
        if (tick % 4 === 0 && speaking !== lastVad) {
          lastVad = speaking;
          setVadSpeech(speaking);
        }

        const w = canvas.width;
        const h = canvas.height;
        ctx.clearRect(0, 0, w, h);
        const bars = 42;
        const step = Math.max(1, Math.floor(freqData.length / bars));
        const barW = w / bars;
        for (let i = 0; i < bars; i++) {
          const val = freqData[i * step] / 255;
          const barH = Math.max(5, val * (h - 8));
          const grad = ctx.createLinearGradient(0, 0, 0, h);
          grad.addColorStop(0, rms > 0.025 ? '#059669' : '#2563eb');
          grad.addColorStop(1, '#9333ea');
          ctx.fillStyle = grad;
          ctx.fillRect(i * barW + 2, (h - barH) / 2, Math.max(2, barW - 4), barH);
        }
      } else {
        if (!active && lastVad) {
          lastVad = false;
          setVadSpeech(false);
        }
        drawIdle(tick);
      }
      animId = requestAnimationFrame(render);
    };

    const startAudio = async () => {
      if (!active || !navigator.mediaDevices?.getUserMedia) {
        render();
        return;
      }
      try {
        const mediaStream = await navigator.mediaDevices.getUserMedia({
          audio: deviceId && deviceId !== 'default' ? { deviceId: { exact: deviceId } } : true,
        });
        if (cancelled) {
          mediaStream.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = mediaStream;
        audioCtx = new AudioContext();
        const source = audioCtx.createMediaStreamSource(stream);
        analyser = audioCtx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        freqData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
        timeData = new Uint8Array(new ArrayBuffer(analyser.fftSize));
      } catch {
        // Fallback smoothly to animated listening bar
      }
      if (!cancelled) render();
    };

    void startAudio();

    return () => {
      cancelled = true;
      cancelAnimationFrame(animId);
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
      if (audioCtx) {
        void audioCtx.close();
      }
    };
  }, [active, deviceId]);

  return (
    <div className="relative">
      <canvas
        ref={canvasRef}
        width={560}
        height={64}
        className="h-16 w-full rounded-xl border border-slate-200 bg-slate-50"
      />
      <span
        className={`absolute top-1.5 right-2 rounded-md px-1.5 py-0.5 text-[10px] font-mono font-bold border ${
          !active
            ? 'bg-slate-100 text-slate-500 border-slate-200'
            : vadSpeech
              ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
              : 'bg-blue-50 text-blue-700 border-blue-200'
        }`}
      >
        VAD: {!active ? 'IDLE' : vadSpeech ? 'SPEECH' : 'LISTENING'}
      </span>
    </div>
  );
};
