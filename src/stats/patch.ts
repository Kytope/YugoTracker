import type { Game } from '../types';

/** "16.24.812.1234" → "16.24". */
export const patchOf = (version: string): string => version.split('.').slice(0, 2).join('.');

/** Riot muestra el parche con el año (26.24) aunque el juego por dentro diga 16.24. */
export const patchLabel = (patch: string): string => {
  const [major, minor] = patch.split('.');
  return `${Number(major) + 10}.${minor}`;
};

/** Parches con partidas, del más nuevo al más antiguo. */
export const patchesOf = (ms: Game[]): { patch: string; n: number }[] => {
  const count = new Map<string, number>();
  for (const m of ms) count.set(patchOf(m.version), (count.get(patchOf(m.version)) ?? 0) + 1);
  return [...count]
    .map(([patch, n]) => ({ patch, n }))
    .sort((a, b) => b.patch.localeCompare(a.patch, 'en', { numeric: true }));
};
