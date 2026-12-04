import React, { useEffect, useState } from 'react';
import { Clock, Layers, RefreshCw, Sliders, XCircle, Zap } from 'lucide-react';
import type { ActionRecord, CardDefinition, GameState } from '../types';
import { CardHandBar } from '../components/CardHandBar';
import { ElixirBar } from '../components/ElixirBar';
import { StateBadge } from '../components/StatusBadge';

interface Props {
  gameState: GameState;
  cardsCatalog: CardDefinition[];
  queue: ActionRecord[];
  onUpdateHand: (slots: string[]) => Promise<void>;
  onUpdateElixir: (elixir: number, regenMultiplier: number) => Promise<void>;
  onCancelQueued: (actionId: string) => Promise<void>;
}

export const CardElixirPage: React.FC<Props> = ({
  gameState,
  cardsCatalog,
  queue,
  onUpdateHand,
  onUpdateElixir,
  onCancelQueued,
}) => {
  const [slotNames, setSlotNames] = useState<string[]>(
    gameState.cards.map((c) => (c.name === 'Unknown' ? 'Valkyrie' : c.name))
  );
  const [elixirInput, setElixirInput] = useState<number>(gameState.elixir);
  const [regenInput, setRegenInput] = useState<number>(gameState.regen_multiplier);

  useEffect(() => {
    setElixirInput(Number(gameState.elixir.toFixed(1)));
    setRegenInput(gameState.regen_multiplier);
    if (gameState.cards.length === 4) {
      setSlotNames(gameState.cards.map((c) => (c.name === 'Unknown' ? 'Valkyrie' : c.name)));
    }
  }, [gameState]);

  const playableCards = gameState.cards.filter(
    (c) => c.available && c.cost !== null && gameState.elixir + 1e-6 >= c.cost
  );
  const nextAffordable = [...gameState.cards]
    .filter((c) => c.available && c.cost !== null && c.cost > gameState.elixir)
    .sort((a, b) => (a.cost || 10) - (b.cost || 10))[0];

  const handleApplyHand = async () => {
    await onUpdateHand(slotNames);
  };

  return (
    <div className="space-y-6">
      {/* Dynamic Card Hand */}
      <div className="glass-panel rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
              <Layers className="h-5 w-5 text-blue-600" /> Dynamic Card Hand & Slot Intelligence
            </h2>
            <p className="text-sm text-slate-600">
              Cards update dynamically on play, CV detection, or simulation hand overrides.
            </p>
          </div>
          <span className="rounded-lg bg-blue-50 border border-blue-200 px-2.5 py-1 text-xs font-mono font-bold text-blue-700">
            Playable right now: {playableCards.length}/4
          </span>
        </div>

        <CardHandBar cards={gameState.cards} currentElixir={gameState.elixir} />

        {/* Simulation Hand Editor */}
        <div className="pt-4 border-t border-slate-200 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <Sliders className="h-3.5 w-3.5" /> Simulation Card Hand Override
            </span>
            <button
              onClick={handleApplyHand}
              className="game-btn inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 px-3.5 py-1.5 text-xs font-bold text-white cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Update Hand
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="space-y-1">
                <label className="text-[11px] font-semibold text-slate-500">Slot {idx + 1}</label>
                <select
                  value={slotNames[idx] || ''}
                  onChange={(e) => {
                    const copy = [...slotNames];
                    copy[idx] = e.target.value;
                    setSlotNames(copy);
                  }}
                  className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-900"
                >
                  {cardsCatalog.map((card) => (
                    <option key={card.name} value={card.name}>
                      {card.name} ({card.cost})
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Elixir Intelligence & Revalidation Queue */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="glass-panel rounded-2xl p-5 space-y-5">
          <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Zap className="h-4 w-4 text-fuchsia-600" /> Predictive Elixir Engine
          </h3>
          <ElixirBar gameState={gameState} />

          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
              <span className="text-slate-500">Estimated Elixir</span>
              <p className="text-lg font-extrabold font-mono text-slate-900 mt-0.5">
                {gameState.estimated_elixir.toFixed(2)}
              </p>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
              <span className="text-slate-500">Next Affordable Card</span>
              <p className="text-sm font-bold text-blue-700 mt-1">
                {nextAffordable
                  ? `${nextAffordable.name} (need ${((nextAffordable.cost || 0) - gameState.elixir).toFixed(1)} more)`
                  : playableCards.length > 0
                    ? `Ready: ${playableCards.map((c) => c.name).join(', ')}`
                    : 'Waiting for hand'}
              </p>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-200 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-700 font-semibold">
                Simulation Elixir Override: {elixirInput.toFixed(1)}
              </span>
              <span className="text-slate-500 font-medium">Regen Speed: {regenInput}x</span>
            </div>
            <input
              type="range"
              min={0}
              max={10}
              step={0.5}
              value={elixirInput}
              onChange={(e) => setElixirInput(Number(e.target.value))}
              className="w-full accent-fuchsia-600"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex gap-1.5">
                {[1, 2, 3].map((mult) => (
                  <button
                    key={mult}
                    onClick={() => {
                      setRegenInput(mult);
                      void onUpdateElixir(elixirInput, mult);
                    }}
                    className={`rounded-lg px-2.5 py-1 text-xs font-bold cursor-pointer border ${
                      regenInput === mult
                        ? 'bg-violet-600 border-violet-600 text-white'
                        : 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {mult}x Elixir
                  </button>
                ))}
              </div>
              <button
                onClick={() => onUpdateElixir(elixirInput, regenInput)}
                className="game-btn rounded-xl bg-fuchsia-600 hover:bg-fuchsia-700 px-3.5 py-1.5 text-xs font-bold text-white cursor-pointer"
              >
                Apply Elixir
              </button>
            </div>
          </div>
        </div>

        {/* Queued Actions Waiting for Revalidation */}
        <div className="glass-panel rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Clock className="h-4 w-4 text-amber-600" /> Action Queue & Revalidation
            </h3>
            <span className="rounded-full bg-amber-50 border border-amber-300 px-2.5 py-0.5 text-xs font-mono font-bold text-amber-800">
              {queue.length} Queued
            </span>
          </div>
          <p className="text-xs text-slate-600">
            Queued actions are never executed blindly on a timer. Each item revalidates latest card
            hand availability, spatial legality, and elixir before execution.
          </p>

          {queue.length === 0 ? (
            <div className="rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 p-8 text-center text-sm text-slate-500">
              No unaffordable commands queued right now. Try setting elixir to 5 and running
              “Drop Valkyrie in the middle, then Fireball the right bridge.”
            </div>
          ) : (
            <div className="space-y-3">
              {queue.map((item, idx) => (
                <div
                  key={item.id}
                  className="rounded-xl border-2 border-amber-200 bg-amber-50/50 p-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-mono font-bold text-amber-800">
                      Queue #{idx + 1} • {item.card} ({item.card_cost} elixir)
                    </span>
                    <StateBadge state={item.state} />
                  </div>
                  <div className="flex items-center justify-between text-xs text-slate-700">
                    <span className="font-medium">
                      {item.action} → {item.location_label || item.location}
                    </span>
                    <span className="font-mono font-bold text-amber-700">
                      Est. wait: {item.estimated_wait_seconds.toFixed(1)}s
                    </span>
                  </div>
                  <div className="flex justify-end">
                    <button
                      onClick={() => onCancelQueued(item.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white hover:bg-rose-50 hover:border-rose-300 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:text-rose-700 cursor-pointer transition"
                    >
                      <XCircle className="h-3.5 w-3.5" /> Cancel Queued Action
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
