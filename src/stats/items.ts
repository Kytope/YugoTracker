import type { Friend, ItemInfo, ItemKind, Rec } from '../types';

/** Corazón de Acero (Heartsteel). 223084 es la variante de algunos modos. */
export const HEARTSTEEL = [3084, 223084];

/**
 * Partidas en que el jugador terminó con alguno de esos ítems. Solo tenemos el inventario final:
 * si lo compró y lo vendió antes de que terminara, no cuenta.
 */
export const gamesWithItem = (recs: Rec[], ids: number[]): number =>
  recs.filter((r) => r.p.items.some((id) => ids.includes(id))).length;

/** Datos de Data Dragon necesarios para clasificar un ítem. */
export interface RawItem {
  name: string;
  tags?: string[];
  into?: string[];
  consumed?: boolean;
  gold?: { total: number };
}

/** Consumibles y trinkets no dicen nada del jugador; los componentes son ítems a medio armar. */
export function itemKind(it: RawItem): ItemKind {
  const tags = it.tags ?? [];
  if (it.consumed || tags.includes('Consumable') || tags.includes('Trinket')) return 'consumable';
  if (tags.includes('Boots')) return 'boots';
  return !it.into?.length && (it.gold?.total ?? 0) >= 2000 ? 'full' : 'part';
}

export interface ItemStat {
  id: number;
  info: ItemInfo;
  /** Partidas en que alguien del grupo terminó con él, y victorias en ellas. */
  n: number;
  w: number;
  wr: number;
  who: Map<Friend, number>;
}

/** Ítems del inventario final, del más al menos usado. Un ítem repetido en la misma partida cuenta una vez. */
export function byItem(recs: Rec[], infoOf: (id: number) => ItemInfo): ItemStat[] {
  const map = new Map<number, Omit<ItemStat, 'wr'>>();
  for (const r of recs) {
    for (const id of new Set(r.p.items)) {
      if (!id) continue;
      const e = map.get(id) ?? { id, info: infoOf(id), n: 0, w: 0, who: new Map<Friend, number>() };
      e.n++;
      e.w += r.p.win ? 1 : 0;
      e.who.set(r.p.friend, (e.who.get(r.p.friend) ?? 0) + 1);
      map.set(id, e);
    }
  }
  return [...map.values()]
    .filter((e) => e.info.kind !== 'consumable')
    .map((e) => ({ ...e, wr: e.w / e.n }))
    .sort((a, b) => b.n - a.n || b.wr - a.wr);
}
