// Cálculos del perfil: cómo está un jugador frente al resto del grupo y frente a sí mismo.

import type { Friend, Game, Rec } from '../types';
import { recordsOf } from './aggregate';
import { minForAverages, playerExtras, type PlayerExtras } from './awards';

export interface Versus {
  value: number;
  /** Promedio de los demás amigos: cada uno pesa igual, juegue lo que juegue. */
  others: number;
  /** Lugar entre los amigos con suficientes partidas (1 = mejor); 0 si él mismo tiene muy pocas. */
  rank: number;
  of: number;
}

/** Compara a `f` con los demás en cada métrica. `low`: gana el valor más bajo (muertes). */
export function versusGroup<K extends string>(
  f: Friend, ms: Game[], friends: Friend[], metrics: Record<K, { value: (s: PlayerExtras) => number; low?: boolean }>,
): Record<K, Versus> | null {
  const all = friends.map((g) => ({ g, s: playerExtras(recordsOf(ms, g)) })).filter((x) => x.s.games);
  const min = minForAverages(Math.max(0, ...all.map((x) => x.s.games)));
  const me = all.find((x) => x.g === f);
  const others = all.filter((x) => x.g !== f && x.s.games >= min);
  if (!me || !others.length) return null;
  const pool = me.s.games >= min ? [me, ...others] : others;
  return Object.fromEntries((Object.entries(metrics) as [K, { value: (s: PlayerExtras) => number; low?: boolean }][]).map(([k, m]) => {
    const value = m.value(me.s);
    const better = pool.filter((x) => (m.low ? m.value(x.s) < value : m.value(x.s) > value)).length;
    return [k, {
      value,
      others: others.reduce((n, x) => n + m.value(x.s), 0) / others.length,
      rank: pool.includes(me) ? better + 1 : 0,
      of: pool.length,
    }];
  })) as Record<K, Versus>;
}

export interface Trend {
  recent: number;
  before: number;
  /** 'up'/'down' solo si el cambio es difícil de explicar por azar; si no, 'flat'. */
  dir: 'up' | 'down' | 'flat';
}

/**
 * Últimas `n` partidas contra todas las anteriores. Se marca subida o bajada recién cuando la diferencia
 * supera 1,64 errores estándar (~90% de confianza): un par de partidas buenas no es una tendencia.
 */
export function trend(recs: Rec[], value: (r: Rec) => number, n = 20): Trend | null {
  if (recs.length < n * 2) return null;
  const stats = (list: Rec[]) => {
    const v = list.map(value);
    const mean = v.reduce((a, b) => a + b, 0) / v.length;
    return { mean, se2: v.reduce((s, x) => s + (x - mean) ** 2, 0) / (v.length - 1) / v.length };
  };
  const a = stats(recs.slice(0, n)), b = stats(recs.slice(n));
  const limit = 1.64 * Math.sqrt(a.se2 + b.se2);
  const diff = a.mean - b.mean;
  return { recent: a.mean, before: b.mean, dir: Math.abs(diff) <= limit ? 'flat' : diff > 0 ? 'up' : 'down' };
}
