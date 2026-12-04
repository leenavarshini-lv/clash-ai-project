import React from 'react';
import type { CommandState } from '../types';

const STATE_STYLES: Record<CommandState, string> = {
  LISTENING: 'bg-sky-50 text-sky-700 border-sky-300',
  RECOGNIZED: 'bg-indigo-50 text-indigo-700 border-indigo-300',
  PARSED: 'bg-blue-50 text-blue-700 border-blue-300',
  VALIDATING: 'bg-violet-50 text-violet-700 border-violet-300',
  WAITING_FOR_ELIXIR: 'bg-amber-50 text-amber-800 border-amber-300',
  AWAITING_CONFIRMATION: 'bg-fuchsia-50 text-fuchsia-700 border-fuchsia-300',
  READY: 'bg-cyan-50 text-cyan-700 border-cyan-300',
  EXECUTED: 'bg-emerald-50 text-emerald-700 border-emerald-300',
  REJECTED: 'bg-rose-50 text-rose-700 border-rose-300',
  CANCELLED: 'bg-slate-100 text-slate-600 border-slate-300',
  FAILED: 'bg-red-100 text-red-700 border-red-300',
};

export const StateBadge: React.FC<{ state: CommandState }> = ({ state }) => {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold tracking-wide uppercase ${STATE_STYLES[state]}`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {state.replace(/_/g, ' ')}
    </span>
  );
};

export const SourceBadge: React.FC<{ source: string }> = ({ source }) => {
  const lower = source.toLowerCase();
  const cls = lower.includes('live')
    ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
    : lower.includes('uploaded')
      ? 'bg-violet-50 text-violet-700 border-violet-300'
      : 'bg-blue-50 text-blue-700 border-blue-300';
  return (
    <span
      className={`inline-flex items-center rounded-lg border px-2.5 py-0.5 text-xs font-semibold ${cls}`}
    >
      {source}
    </span>
  );
};
