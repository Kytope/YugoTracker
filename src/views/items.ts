import { state } from '../state';
import { agg, recordsOf } from '../stats/aggregate';
import { adjustedWr, baseWinrate, PRIORS } from '../stats/bayes';
import { byItem, type ItemStat } from '../stats/items';
import type { Friend, Game, ItemKind } from '../types';
import { itemImg, itemInfo } from '../ui/assets';
import { chip, empty, searchBox, segmented, sortHeader } from '../ui/components';
import { esc, pct, wrClass } from '../ui/format';
import { normalize } from '../utils/text';

const KINDS: [ItemKind, string][] = [['full', 'Completos'], ['boots', 'Botas'], ['part', 'A medio armar']];

export function viewItems(ms: Game[]): string {
  const recs = recordsOf(ms);
  const all = byItem(recs, itemInfo);
  if (!all.length) return empty('Sin ítems en este periodo.');
  const base = baseWinrate(recs);
  const adj = (e: ItemStat) => adjustedWr(e.w, e.n, base, PRIORS.item);
  const full = all.filter((e) => e.info.kind === 'full');
  const games = new Map(state.friends.map((f) => [f, agg(recordsOf(ms, f)).games]));

  const q = normalize(state.itemQ);
  // Al buscar se mira en todos los tipos: quien escribe "espada larga" no sabe que es un componente.
  const pool = q ? all.filter((e) => normalize(e.info.name).includes(q)) : all.filter((e) => e.info.kind === state.itemKind);
  const rows = [...pool];
  if (state.itemSort === 'name') rows.sort((a, b) => a.info.name.localeCompare(b.info.name));
  else if (state.itemSort === 'wr') rows.sort((a, b) => b.wr - a.wr || b.n - a.n);
  else if (state.itemSort === 'adj') rows.sort((a, b) => adj(b) - adj(a) || b.n - a.n);
  const th = sortHeader('itemsort', state.itemSort);

  return `
    <section class="hero">
      <h1>Ítems</h1>
      <p class="muted">Con qué terminó cada uno la partida: el cliente no guarda las compras, así que lo vendido no aparece.</p>
      <div class="duo-cards">
        ${itemCard('Más armado', full[0], recs.length)}
        ${itemCard('Mejor winrate', [...full].sort((a, b) => adj(b) - adj(a))[0], recs.length, adj)}
        ${itemCard('Peor winrate', [...full].sort((a, b) => adj(a) - adj(b))[0], recs.length, adj)}
        ${signatureCard(full, games, recs.length)}
      </div>
    </section>
    <section class="panel">
      <div class="panel-bar">
        <h2 class="panel-title">${q ? 'Resultados' : KINDS.find(([k]) => k === state.itemKind)![1]} <span class="count">${rows.length}</span></h2>
        <div class="toolbar tight">
          ${segmented('itemkind', q ? '' : state.itemKind, KINDS)}
          ${searchBox('itemQ', state.itemQ, 'Buscar ítem…')}
        </div>
      </div>
      ${rows.length ? `<div class="table-scroll"><table class="tbl">
        <thead><tr>${th('name', 'Ítem')}${th('n', 'Partidas')}${th('wr', 'Winrate')}${th('adj', 'Ajustado')}<th class="who-col">Quién lo arma más, según sus partidas</th></tr></thead>
        <tbody>${rows.map((e) => `<tr>
          <td>${itemCell(e.id)}</td>
          <td><b>${pct(e.n / recs.length)}</b> <small class="muted">${e.n}</small></td>
          <td>${pct(e.wr)} <small class="muted">${e.w}V ${e.n - e.w}D</small></td>
          <td class="${wrClass(adj(e))}" title="Winrate sumando ${PRIORS.item} partidas con el promedio del grupo">${pct(adj(e))}</td>
          <td class="who-list">${topUsers(e, games).map((x) => chip(x.f, pct(x.rate))).join('')}</td>
        </tr>`).join('')}</tbody>
      </table></div>` : '<p class="empty">Ningún ítem coincide con la búsqueda.</p>'}
      <p class="note">Por ahora las diferencias de winrate entre ítems son del tamaño que daría el azar: tómalas como curiosidad, no como recomendación. Por eso el ajustado queda siempre cerca del promedio.</p>
    </section>`;
}

export const itemCell = (id: number): string => `<span class="champ-cell item-cell">${itemImg(id)}${esc(itemInfo(id).name)}</span>`;

/** Por porcentaje de sus propias partidas, para que no aparezca siempre primero el que más juega. */
function topUsers(e: ItemStat, games: Map<Friend, number>): { f: Friend; rate: number }[] {
  return [...e.who]
    .map(([f, n]) => ({ f, rate: n / Math.max(1, games.get(f) ?? 0), enough: (games.get(f) ?? 0) >= 5 }))
    .filter((x) => x.enough)
    .sort((a, b) => b.rate - a.rate)
    .slice(0, 4);
}

function itemCard(title: string, e: ItemStat | undefined, total: number, adj?: (e: ItemStat) => number): string {
  if (!e) return '';
  return `<div class="duo-card">
    <span class="label">${title}</span>
    <div class="aug-big item-big">${itemImg(e.id)}<b>${esc(e.info.name)}</b></div>
    <b class="rval">${pct(adj ? e.wr : e.n / total)}</b>
    <span class="muted">${adj ? `de winrate · ${e.w}V ${e.n - e.w}D · ajustado ${pct(adj(e))}` : `de las partidas · ${e.n} veces · gana ${pct(e.wr)}`}</span>
  </div>`;
}

/** El ítem que un amigo arma mucho más que el resto del grupo. */
function signatureCard(full: ItemStat[], games: Map<Friend, number>, total: number): string {
  const best = full
    .flatMap((e) => [...e.who].map(([f, n]) => {
      const own = games.get(f) ?? 0;
      return { e, f, n, rate: n / Math.max(1, own), rest: (e.n - n) / Math.max(1, total - own) };
    }))
    .filter((x) => x.n >= 5)
    .sort((a, b) => b.rate - b.rest - (a.rate - a.rest))[0];
  if (!best) return '';
  return `<div class="duo-card">
    <span class="label">Sello personal</span>
    <div class="aug-big item-big">${itemImg(best.e.id)}<b>${esc(best.e.info.name)}</b></div>
    <b class="rval">${pct(best.rate)}</b>
    <span class="muted">de las partidas de <a class="who" href="#/p/${best.f.slug}/items" style="--c:${best.f.color}">${esc(best.f.alias)}</a> · el resto, ${pct(best.rest)}</span>
  </div>`;
}
