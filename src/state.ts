import { PAGE_SIZE, PERIODS, type Period } from './config';
import { patchOf } from './stats/patch';
import type { AugmentInfo, DDragon, Friend, Game, ItemKind } from './types';
import { EMPTY_FILTER, type MatchFilter } from './stats/filters';
import { store } from './utils/storage';

const saved = store('period');

export const state = {
  dd: { v: null, champs: new Map(), spells: new Map(), items: new Map() } as DDragon,
  augs: new Map<number, AugmentInfo>(),
  friends: [] as Friend[],
  matches: [] as Game[],
  byId: new Map<string, Game>(),
  period: (saved && saved in PERIODS ? saved : 'all') as Period,
  /** Columna y sentido elegidos en cada tabla (ui/sort.ts). */
  sort: {} as Record<string, { key: string; asc: boolean } | undefined>,
  /** Métrica de la comparativa del inicio y del gráfico de rendimiento del perfil. */
  compareMetric: 'score',
  perfMetric: 'score',
  /** Filtros de la página de partidas y textos de búsqueda de las tablas. */
  matchFilter: { ...EMPTY_FILTER } as MatchFilter,
  champQ: '',
  augQ: '',
  augRarity: '' as '' | 'silver' | 'gold' | 'prism',
  itemQ: '',
  itemKind: 'full' as ItemKind,
  /** Métrica de la página de una partida. */
  gameMetric: 'dmg',
  /** Parche elegido ("16.24"); '' = todos. */
  patch: '',
  limit: PAGE_SIZE,
};

export function currentMatches(): Game[] {
  const days = PERIODS[state.period].days;
  const cutoff = days ? Date.now() - days * 864e5 : 0;
  return state.matches.filter((m) => m.start >= cutoff && (!state.patch || patchOf(m.version) === state.patch));
}

/** "Hoy" para los gráficos por día: con un parche elegido, el día de su última partida. */
export const lastDay = (ms: Game[]): number => (state.patch && ms[0] ? ms[0].start : Date.now());
