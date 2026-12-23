// Pestañas de listas del perfil: partidas, campeones, ítems y aumentos.

import { state } from '../state';
import { byChamp, recordsOf, type ChampGroup } from '../stats/aggregate';
import { byAugment } from '../stats/augments';
import { adjustedWr, baseWinrate, PRIORS } from '../stats/bayes';
import { filterGames } from '../stats/filters';
import { byItem } from '../stats/items';
import type { Friend, Game } from '../types';
import { champName, itemInfo } from '../ui/assets';
import { champCell, empty, moreButton, scoreTag, searchBox, segmented } from '../ui/components';
import { pct, short, wrClass } from '../ui/format';
import { matchRow } from '../ui/match';
import { sortable } from '../ui/sort';
import { normalize } from '../utils/text';
import { augTable } from './augments';
import { champColumns } from './champions';
import { itemCell } from './items';

export function playerMatches(f: Friend, ms: Game[]): string {
  const filter = { ...state.matchFilter, player: f.slug };
  const all = recordsOf(ms, f);
  const list = recordsOf(filterGames(ms, filter, champName), f);
  const active = Boolean(filter.q || filter.result);
  return `<div class="toolbar">
      ${searchBox('q', filter.q, 'Campeón…')}
      ${segmented('result', filter.result, [['', 'Todas'], ['w', 'Victorias'], ['l', 'Derrotas']])}
      ${active ? `<span class="muted">${list.length} de ${all.length}</span><button type="button" class="link-btn" data-clear="matches">Limpiar filtros</button>` : ''}
    </div>
    ${list.length
      ? `<div class="matches">${list.slice(0, state.limit).map((r) => matchRow(r.m, r.p)).join('')}</div>${moreButton(list.length)}`
      : empty('Ninguna partida coincide con los filtros.')}`;
}

export function playerChamps(f: Friend, ms: Game[]): string {
  const all = byChamp(recordsOf(ms, f));
  const base = baseWinrate(recordsOf(ms));
  const q = normalize(state.champQ);
  const table = sortable('playerChamps', champColumns(base), 'games', (c: ChampGroup) => c.s.games);
  const { th } = table;
  const champs = table.rows(all.filter((c) => !q || normalize(champName(c.p)).includes(q)));
  return `<section class="panel">
    <div class="panel-bar">
      <h2 class="panel-title">Campeones <span class="count">${q ? `${champs.length} de ${all.length}` : all.length}</span></h2>
      ${searchBox('champQ', state.champQ, 'Buscar campeón…')}
    </div>
    ${champs.length ? `<div class="table-scroll"><table class="tbl champ-tbl">
      <thead><tr>${th('name', 'Campeón')}${th('games', 'Partidas')}${th('wr', 'Winrate')}${th('adj', 'Ajustado')}${th('score', 'Puntaje')}${th('kda', 'KDA')}${th('dmg', 'Daño prom.')}</tr></thead>
      <tbody>${champs.map((c) => `<tr>
        <td>${champCell(c.p)}</td>
        <td>${c.s.games}</td>
        <td><b class="${c.s.games >= 3 ? wrClass(c.s.wr) : ''}">${pct(c.s.wr)}</b> <small class="muted">${c.s.wins}V ${c.s.losses}D</small></td>
        <td class="muted" title="Winrate sumando ${PRIORS.champion} partidas con el promedio del grupo">${pct(adjustedWr(c.s.wins, c.s.games, base, PRIORS.champion))}</td>
        <td>${scoreTag(c.s.avgScore)}</td>
        <td><b>${c.s.kda.toFixed(2)}</b> <small class="muted">${c.s.avgK.toFixed(1)} / ${c.s.avgD.toFixed(1)} / ${c.s.avgA.toFixed(1)}</small></td>
        <td>${short(c.s.avgDmg)}</td>
      </tr>`).join('')}</tbody>
    </table></div>` : '<p class="empty">Ningún campeón coincide con la búsqueda.</p>'}
  </section>`;
}

/** Ítems completos del jugador, comparando qué tan seguido los arma él y el resto del grupo. */
export function playerItems(f: Friend, ms: Game[]): string {
  const mine = recordsOf(ms, f);
  const others = recordsOf(ms).filter((r) => r.p.friend !== f);
  const base = baseWinrate(recordsOf(ms));
  const rest = new Map(byItem(others, itemInfo).map((e) => [e.id, e.n / others.length]));
  const q = normalize(state.itemQ);
  const found = byItem(mine, itemInfo)
    .filter((e) => (q ? normalize(e.info.name).includes(q) : e.info.kind === 'full'))
    .map((e) => ({ ...e, own: e.n / mine.length, rest: rest.get(e.id) ?? 0 }));
  const table = sortable<(typeof found)[number]>('playerItems', {
    name: (e) => e.info.name, n: (e) => e.n, rest: (e) => e.rest, diff: (e) => e.own - e.rest, wr: (e) => e.wr,
  }, 'n', (e) => e.n);
  const { th } = table;
  const list = table.rows(found);
  return `<section class="panel">
    <div class="panel-bar">
      <h2 class="panel-title">Ítems con que termina <span class="count">${list.length}</span></h2>
      ${searchBox('itemQ', state.itemQ, 'Buscar ítem…')}
    </div>
    ${list.length ? `<div class="table-scroll"><table class="tbl p-items">
      <thead><tr>${th('name', 'Ítem')}${th('n', 'De sus partidas')}${th('rest', 'El resto')}${others.length ? th('diff', 'Diferencia') : ''}${th('wr', 'Winrate')}</tr></thead>
      <tbody>${list.map((e) => {
        const d = Math.round((e.own - e.rest) * 100);
        return `<tr>
          <td>${itemCell(e.id)}</td>
          <td><b>${pct(e.own)}</b> <small class="muted">${e.n}</small></td>
          <td class="muted">${others.length ? pct(e.rest) : '—'}</td>
          ${others.length ? `<td>${d === 0 ? '<span class="muted">igual</span>' : `${d > 0 ? '+' : '−'}${Math.abs(d)} pts`}</td>` : ''}
          <td title="Ajustado: ${pct(adjustedWr(e.w, e.n, base, PRIORS.item))}">${pct(e.wr)} <small class="muted">${e.w}V ${e.n - e.w}D</small></td>
        </tr>`;
      }).join('')}</tbody>
    </table></div>` : '<p class="empty">Ningún ítem coincide con la búsqueda.</p>'}
  </section>`;
}

export function playerAugments(f: Friend, ms: Game[]): string {
  const augs = byAugment(recordsOf(ms, f));
  if (!augs.length) return empty('Sin aumentos en este periodo.');
  return `<section class="panel">
    <h2 class="panel-title">Aumentos <span class="count">${augs.length}</span></h2>
    <div class="table-scroll">${augTable(augs, false, baseWinrate(recordsOf(ms)))}</div>
  </section>`;
}
