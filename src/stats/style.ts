// Estilo de juego de cada jugador en cada partida, según qué parte del trabajo de su equipo hizo.
//
// Los 5 grupos no se definieron a mano: salieron de k-means sobre todas las partidas (los 10 jugadores).
// scripts/train-styles.ts los calcula y guarda en style-model.json; aquí solo se asigna el más cercano.

import type { Participant } from '../shared/types';
import model from './style-model.json';

export type StyleKey = 'tank' | 'fighter' | 'support' | 'ranged' | 'carry';

/** Orden y colores fijos (validados para daltonismo entre vecinos de la barra). */
export const STYLES: Record<StyleKey, { label: string; plural: string; color: string; desc: string }> = {
  tank: { label: 'Tanque', plural: 'tanque', color: '#3987e5', desc: 'Aguanta el daño y controla; mata poco' },
  fighter: { label: 'Luchador', plural: 'luchador', color: '#d95926', desc: 'Hace daño y también lo aguanta' },
  support: { label: 'Soporte', plural: 'soporte', color: '#199e70', desc: 'Poco daño propio, muchas asistencias' },
  ranged: { label: 'Daño a distancia', plural: 'daño a distancia', color: '#c98500', desc: 'Daño desde atrás con algo de control: magos y artilleros' },
  carry: { label: 'Carry', plural: 'carry', color: '#d55181', desc: 'Remata: mucho daño y kills, casi sin control' },
};
export const STYLE_KEYS = Object.keys(STYLES) as StyleKey[];

export type StyleInput = Pick<Participant, 'team' | 'k' | 'a' | 'dmg' | 'taken' | 'mitigated' | 'heal' | 'cc'>;

/**
 * Rasgos de cada jugador, en el mismo orden que `ps`: su parte del daño, aguante, curación y control de
 * su equipo (en log2: 0 ≈ lo que le tocaría a cada uno), y cuántas de sus participaciones fueron kills.
 */
export function styleFeatures(ps: StyleInput[]): number[][] {
  const share = (value: (p: StyleInput) => number) => {
    const total = new Map<number, number>(), size = new Map<number, number>();
    for (const p of ps) {
      total.set(p.team, (total.get(p.team) ?? 0) + value(p));
      size.set(p.team, (size.get(p.team) ?? 0) + 1);
    }
    return ps.map((p) => Math.log2((size.get(p.team)! * value(p)) / (total.get(p.team) || 1) + 0.15));
  };
  const cols = [share((p) => p.dmg), share((p) => p.taken + (p.mitigated ?? 0)), share((p) => p.heal), share((p) => p.cc || 0)];
  return ps.map((p, i) => [...cols.map((c) => c[i]), p.k / Math.max(1, p.k + p.a)]);
}

export const distance = (a: number[], b: number[]): number => a.reduce((s, v, j) => s + (v - b[j]) ** 2, 0);

/** Estilo de cada participante de una partida, en el mismo orden que `ps`. */
export function stylesOf(ps: StyleInput[]): StyleKey[] {
  return styleFeatures(ps).map((row) => {
    const z = row.map((v, j) => (v - model.mean[j]) / model.sd[j]);
    return STYLE_KEYS.reduce((best, k) => (distance(z, model.centers[k]) < distance(z, model.centers[best]) ? k : best));
  });
}

/** Proporción de partidas en cada estilo (suma 1). */
export function styleShare(list: { p: { style: StyleKey } }[]): Record<StyleKey, number> {
  const out = Object.fromEntries(STYLE_KEYS.map((k) => [k, 0])) as Record<StyleKey, number>;
  for (const r of list) out[r.p.style] += 1 / list.length;
  return out;
}
