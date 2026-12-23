import type { Game } from '../types';

export interface Comeback {
  /** Peor desventaja de oro que tuvo el equipo que terminó ganando. */
  gold: number;
  minute: number;
}

/** Cuánto oro llegó a ir perdiendo el ganador; null si nunca fue abajo o no hay línea de tiempo. */
export function comeback(m: Game): Comeback | null {
  if (!m.timeline) return null;
  const sign = m.participants.find((p) => p.win)?.team === 100 ? 1 : -1;
  const lead = m.timeline.gold.map((g) => g * sign);
  const minute = lead.reduce((b, v, i) => (v < lead[b] ? i : b), 0);
  return lead[minute] < 0 ? { gold: -lead[minute], minute } : null;
}
