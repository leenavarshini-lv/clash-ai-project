import React from 'react';
import { Flame, HelpCircle, Shield, Swords } from 'lucide-react';
import type { CardSlotState } from '../types';

interface Props {
  cards: CardSlotState[];
  currentElixir: number;
  compact?: boolean;
  selectedCard?: string | null;
  onSelectCard?: (cardName: string) => void;
}

export const CardHandBar: React.FC<Props> = ({
  cards,
  currentElixir,
  compact = false,
  selectedCard = null,
  onSelectCard,
}) => {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
      {cards.map((slot) => {
        const isUnknown = !slot.available || slot.name === 'Unknown';
        const affordable = slot.cost !== null && currentElixir + 1e-6 >= slot.cost;
        const isSelected = !isUnknown && selectedCard === slot.name;
        const Icon =
          slot.card_type === 'spell'
            ? Flame
            : slot.card_type === 'building'
              ? Shield
              : isUnknown
                ? HelpCircle
                : Swords;

        return (
          <button
            key={slot.slot}
            type="button"
            disabled={isUnknown || !onSelectCard}
            onClick={() => !isUnknown && onSelectCard?.(slot.name)}
            className={`relative rounded-2xl border-2 p-3 text-left transition-all ${
              onSelectCard && !isUnknown ? 'cursor-pointer hover:-translate-y-0.5' : ''
            } ${
              isUnknown
                ? 'border-slate-200 bg-slate-50'
                : isSelected
                  ? 'border-blue-600 bg-blue-50 ring-2 ring-blue-500/30 shadow-[0_4px_0_#2563eb]'
                  : affordable
                    ? 'border-blue-300 bg-gradient-to-b from-white to-blue-50/70 shadow-[0_4px_0_#bfdbfe]'
                    : 'border-amber-200 bg-slate-50/90 opacity-85 shadow-[0_3px_0_#fde68a]'
            }`}
          >
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-slate-500">
                {isSelected ? '★ Selected' : `Slot ${slot.slot}`}
              </span>
              <span
                className={`inline-flex h-7 min-w-7 items-center justify-center rounded-full px-1.5 text-xs font-extrabold shadow-sm ${
                  slot.cost === null
                    ? 'bg-slate-200 text-slate-600'
                    : affordable
                      ? 'bg-gradient-to-b from-fuchsia-500 to-purple-600 text-white'
                      : 'bg-amber-100 text-amber-800 border border-amber-300'
                }`}
              >
                {slot.cost ?? '?'}
              </span>
            </div>

            <div className={`flex items-center gap-2.5 ${compact ? 'my-1' : 'my-2'}`}>
              <div
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                  isUnknown
                    ? 'bg-slate-100 border-slate-200 text-slate-400'
                    : slot.card_type === 'spell'
                      ? 'bg-violet-100 border-violet-200 text-violet-700'
                      : slot.card_type === 'building'
                        ? 'bg-cyan-100 border-cyan-200 text-cyan-700'
                        : 'bg-blue-100 border-blue-200 text-blue-700'
                }`}
              >
                <Icon className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="truncate font-bold text-sm text-slate-900">{slot.name}</p>
                <p className="text-[11px] font-medium capitalize text-slate-500">
                  {slot.card_type || 'Unmatched'}
                </p>
              </div>
            </div>

            <div className="mt-2 pt-1.5 border-t border-slate-200/80 flex items-center justify-between text-[11px]">
              <span
                className={
                  isUnknown
                    ? 'text-slate-500 font-medium'
                    : affordable
                      ? 'text-emerald-600 font-bold'
                      : 'text-amber-600 font-semibold'
                }
              >
                {isUnknown ? 'Not identified' : affordable ? 'Ready' : 'Low elixir'}
              </span>
              <span className="font-mono font-semibold text-slate-500">
                {Math.round(slot.confidence * 100)}%
              </span>
            </div>
          </button>
        );
      })}
    </div>
  );
};
