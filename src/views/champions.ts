import { state } from '../state';
import { byChamp, recordsOf, type ChampGroup } from '../stats/aggregate';
import { adjustedWr, baseWinrate, PRIORS } from '../stats/bayes';
import type { Game } from '../types';
import { champName } from '../ui/assets';
import { champCell, chip, searchBox } from '../ui/components';
import { pct, short, wrClass } from '../ui/format';
import { sortable, type Columns } from '../ui/sort';
import { normalize } from '../utils/text';

/** Columnas por las que se puede ordenar; las usan esta página y el perfil. */
export const champColumns = (base: number): Columns<ChampGroup> => ({
  name: (c) => champName(c.p),
  games: (c) => c.s.games,
  wr: (c) => c.s.wr,
  adj: (c) => adjustedWr(c.s.wins, c.s.games, base, PRIORS.champion),
  score: (c) => c.s.avgScore,
  kda: (c) => c.s.kda,
  dmg: (c) => c.s.avgDmg,
});

export function viewChamps(ms: Game[]): string {
  const q = normalize(state.champQ);
  const recs = recordsOf(ms);
  const all = byChamp(recs);
  const base = baseWinrate(recs);
  const adj = (c: ChampGroup) => adjustedWr(c.s.wins, c.s.games, base, PRIORS.champion);
  const table = sortable('champs', champColumns(base), 'games', (c: ChampGroup) => c.s.games);
  const { th } = table;
  const rows = table.rows(all.filter((c) => !q || normalize(champName(c.p)).includes(q))).map((c) => ({
    ...c,
    players: state.friends
      .map((f) => ({ f, n: c.recs.filter((r) => r.p.friend === f).length }))
      .filter((x) => x.n)
      .sort((a, b) => b.n - a.n),
  }));
  return `<section class="panel">
    <div class="panel-bar">
      <h2 class="panel-title">Campeones jugados <span class="count">${q ? `${rows.length} de ${all.length}` : all.length}</span></h2>
      ${searchBox('champQ', state.champQ, 'Buscar campeón…')}
    </div>
    ${rows.length ? `<div class="table-scroll"><table class="tbl">
      <thead><tr>${th('name', 'Campeón')}${th('games', 'Partidas')}${th('wr', 'Winrate')}${th('adj', 'Ajustado')}${th('kda', 'KDA')}${th('dmg', 'Daño prom.')}<th class="who-col">Lo juegan</th></tr></thead>
      <tbody>${rows.map((c) => `<tr>
        <td>${champCell(c.p)}</td>
        <td class="num">${c.s.games}</td>
        <td class="${wrClass(c.s.wr)}">${pct(c.s.wr)}</td>
        <td class="${wrClass(adj(c))}" title="Winrate sumando ${PRIORS.champion} partidas con el promedio del grupo">${pct(adj(c))}</td>
        <td>${c.s.kda.toFixed(2)}</td>
        <td>${short(c.s.avgDmg)}</td>
        <td class="who-list">${c.players.map((x) => chip(x.f, x.n)).join('')}</td>
      </tr>`).join('')}</tbody>
    </table></div>` : '<p class="empty">Ningún campeón coincide con la búsqueda.</p>'}
  </section>`;
}
