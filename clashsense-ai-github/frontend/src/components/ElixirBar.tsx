import React from 'react';
import { Zap } from 'lucide-react';
import type { GameState } from '../types';

export const ElixirBar: React.FC<{ gameState: GameState }> = ({ gameState }) => {
  const maxElixir = gameState.max_elixir || 10;
  const current = Math.min(maxElixir, Math.max(0, gameState.elixir));

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-fuchsia-500 to-purple-600 text-white shadow-sm">
            <Zap className="h-4 w-4" />
          </div>
          <div className="flex items-baseline gap-1.5">
            <span className="text-2xl font-extrabold font-mono text-slate-900">
              {current.toFixed(1)}
            </span>
            <span className="text-xs font-semibold text-slate-500">/ {maxElixir} Elixir</span>
          </div>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span className="rounded-lg bg-slate-100 px-2.5 py-1 font-mono font-medium text-slate-700 border border-slate-200">
            Source: {gameState.elixir_source}
          </span>
          {gameState.detected_elixir !== null && (
            <span className="rounded-lg bg-fuchsia-50 px-2.5 py-1 font-mono font-semibold text-fuchsia-700 border border-fuchsia-200">
              CV: {gameState.detected_elixir.toFixed(1)}
            </span>
          )}
          <span className="rounded-lg bg-amber-50 px-2.5 py-1 font-mono font-bold text-amber-700 border border-amber-200">
            {gameState.regen_multiplier}x Speed
          </span>
        </div>
      </div>

      {/* 10-segment bright game elixir gauge */}
      <div className="grid grid-cols-10 gap-1.5 rounded-2xl bg-slate-100 p-2 border-2 border-slate-200 shadow-inner">
        {Array.from({ length: maxElixir }, (_, idx) => {
          const fill = Math.max(0, Math.min(1, current - idx));
          return (
            <div
              key={idx}
              className="relative h-4 overflow-hidden rounded-md bg-white border border-slate-200"
              title={`Elixir ${idx + 1}`}
            >
              <div
                className="h-full bg-gradient-to-r from-fuchsia-500 via-purple-500 to-violet-500 transition-all duration-200"
                style={{ width: `${fill * 100}%` }}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
};
