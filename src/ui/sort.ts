// Tablas ordenables: un clic ordena por esa columna y otro clic invierte el orden.

import { state } from '../state';

export interface SortState {
  key: string;
  asc: boolean;
}

export type Columns<T> = Record<string, (row: T) => number | string>;

/** Orden tras hacer clic en `key`: si ya estaba elegida se invierte; si no, parte en `firstAsc`. */
export const nextSort = (current: SortState | undefined, key: string, firstAsc: boolean): SortState =>
  current?.key === key ? { key, asc: !current.asc } : { key, asc: firstAsc };

/**
 * Copia ordenada. Los empates van siempre de más a menos según `weight` (normalmente, cantidad de
 * partidas) en los dos sentidos: entre varios con 0% interesa primero el que tiene más muestra.
 */
export function sortRows<T>(rows: T[], columns: Columns<T>, sort: SortState, weight: (row: T) => number): T[] {
  const value = columns[sort.key];
  const dir = sort.asc ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = value(a), y = value(b);
    const order = typeof x === 'string' ? x.localeCompare(String(y), 'es', { sensitivity: 'base' }) : x - Number(y);
    return order * dir || weight(b) - weight(a);
  });
}

/**
 * Prepara una tabla ordenable. `id` la identifica (cada una recuerda su orden) e `initial` es la columna
 * con que parte. Las numéricas parten de mayor a menor; las de `texts`, de la A a la Z.
 */
export function sortable<T>(id: string, columns: Columns<T>, initial: string, weight: (row: T) => number, texts: string[] = ['name']) {
  const saved = state.sort[id];
  const current: SortState = saved && columns[saved.key] ? saved : { key: initial, asc: texts.includes(initial) };
  return {
    rows: (list: T[]): T[] => sortRows(list, columns, current, weight),
    /** `<th>` con botón. El clic lo maneja main.ts leyendo data-sort. */
    th: (key: string, label: string, cls = '', extra = ''): string => {
      const on = current.key === key;
      const next = nextSort(current, key, texts.includes(key));
      const text = texts.includes(key) ? (next.asc ? 'de la A a la Z' : 'de la Z a la A') : next.asc ? 'de menor a mayor' : 'de mayor a menor';
      return `<th${cls ? ` class="${cls}"` : ''}${on ? ` aria-sort="${current.asc ? 'ascending' : 'descending'}"` : ''}><button type="button" class="sort ${on ? (current.asc ? 'on asc' : 'on') : ''}" data-sort="${id}" data-key="${key}" data-asc="${next.asc}" title="Ordenar ${text}">${label}</button>${extra}</th>`;
    },
  };
}
