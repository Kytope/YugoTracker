import { lastDay, state } from '../state';
import { agg, byChamp, recordsOf, streak } from '../stats/aggregate';
import { playerExtras, type PlayerExtras } from '../stats/awards';
import { adjustedWr, baseWinrate, PRIORS } from '../stats/bayes';
import { STYLE_KEYS, STYLES, styleShare } from '../stats/style';
import { squadStats } from '../stats/synergy';
import { activitySpan, byDay, byHour, groupRecord } from '../stats/timeline';
import type { Friend, Game, Rec } from '../types';
import { champIcon, champName, profileIcon } from '../ui/assets';
import { chart, rankingBars, winLossBars } from '../ui/charts';
import { scoreTag, segmented, stat, who } from '../ui/components';
import { sortable } from '../ui/sort';
import { esc, longDate, pct, short, shortDate, wrClass } from '../ui/format';

interface Metric {
  label: string;
  value: (s: PlayerExtras) => number;
  fmt: (v: number) => string;
}

const COMPARE: Record<string, Metric> = {
  score: { label: 'Puntaje', value: (s) => s.avgScore, fmt: (v) => v.toFixed(1) },
  mvps: { label: '% MVP', value: (s) => s.mvps / s.games, fmt: pct },
  worsts: { label: '% Peor', value: (s) => s.worsts / s.games, fmt: pct },
  wr: { label: 'Winrate', value: (s) => s.wr, fmt: pct },
  kda: { label: 'KDA', value: (s) => s.kda, fmt: (v) => v.toFixed(2) },
  dpm: { label: 'Daño/min', value: (s) => s.dpm, fmt: (v) => String(Math.round(v)) },
  kills: { label: 'Kills', value: (s) => s.avgK, fmt: (v) => v.toFixed(1) },
  deaths: { label: 'Muertes', value: (s) => s.avgD, fmt: (v) => v.toFixed(1) },
  assists: { label: 'Asistencias', value: (s) => s.avgA, fmt: (v) => v.toFixed(1) },
  kp: { label: 'Participación', value: (s) => s.kp, fmt: pct },
  gpm: { label: 'Oro/min', value: (s) => s.gpm, fmt: (v) => String(Math.round(v)) },
};


export function viewHome(ms: Game[]): string {
  const all = recordsOf(ms);
  const s = agg(all);
  // Winrate del grupo: una vez por partida. `s` es por jugador-partida (sirve para promedios, no para esto).
  const g = groupRecord(ms);
  const gwr = g.w / Math.max(1, g.w + g.l);
  const board = state.friends.map((f) => {
    const recs = all.filter((r) => r.p.friend === f);
    return { f, recs, s: agg(recs) };
  });
  const table = sortable<(typeof board)[number]>('board', {
    name: (x) => x.f.alias, games: (x) => x.s.games, wr: (x) => x.s.wr, kda: (x) => x.s.kda, score: (x) => x.s.avgScore,
    mvp: (x) => x.s.mvps / x.s.games, worst: (x) => x.s.worsts / x.s.games, dmg: (x) => x.s.avgDmg,
  }, 'games', (x) => x.s.games);
  const { th } = table;
  // Quien no jugó en el periodo va siempre al final, sin importar el orden.
  const rows = [...table.rows(board.filter((x) => x.s.games)), ...board.filter((x) => !x.s.games)];
  const base = baseWinrate(all);
  const bestDuo = squadStats(ms, 2, state.friends)
    .sort((a, b) => adjustedWr(b.w, b.n, base, PRIORS.squad) - adjustedWr(a.w, a.n, base, PRIORS.squad) || b.n - a.n)[0];

  return `
    <section class="panel summary">
      ${stat('Partidas del grupo', ms.length)}
      ${stat('Winrate del grupo', `<span class="${wrClass(gwr)}">${pct(gwr)}</span>`, `${g.w}V ${g.l}D${g.civil ? ` · ${g.civil} ${g.civil === 1 ? 'guerra civil' : 'guerras civiles'}` : ''}`)}
      ${stat('KDA promedio', s.kda.toFixed(2), `${s.avgK.toFixed(1)} / ${s.avgD.toFixed(1)} / ${s.avgA.toFixed(1)}`)}
      ${stat('Pentakills', s.pentas, `${s.quadras} quadras`)}
      ${bestDuo ? stat('Mejor dúo', pct(bestDuo.wr), `${bestDuo.friends.map((f) => esc(f.alias)).join(' + ')} · ${bestDuo.n} partidas`) : ''}
    </section>
    ${ms.length ? `<div class="grid2">
      <section class="panel">
        <h2 class="panel-title">Actividad del grupo</h2>
        ${activityChart(ms)}
      </section>
      <section class="panel">
        <h2 class="panel-title">¿A qué hora jugamos?</h2>
        ${hourChart(ms)}
      </section>
    </div>` : ''}
    <section class="panel flush">
      <h2 class="panel-title pad-x">Jugadores</h2>
      <div class="table-scroll">
        <table class="tbl board">
          <thead><tr>
            <th class="num">#</th>${th('name', 'Jugador')}<th>Main</th>${th('games', 'Partidas', 'num')}${th('wr', 'Winrate')}
            ${th('kda', 'KDA')}${th('score', 'Puntaje', 'num', ' <a href="#/puntaje" class="th-help" title="¿Cómo se calcula?" aria-label="Cómo se calcula el puntaje">?</a>')}${th('mvp', 'MVP', 'num')}${th('worst', 'Peor', 'num')}${th('dmg', 'Daño', 'num')}<th>Últimas 10</th>
          </tr></thead>
          <tbody>${rows.map(({ f, recs }, i) => boardRow(i + 1, f, recs)).join('')}</tbody>
        </table>
      </div>
    </section>
    ${ms.length ? compareChart(ms) + stylesPanel(ms) : ''}`;
}

function activityChart(ms: Game[]): string {
  const now = lastDay(ms);
  const days = byDay(ms, activitySpan(ms, now), now);
  return chart(
    winLossBars(
      days.map((d) => shortDate(String(d.key))),
      days.map((d) => d.w),
      days.map((d) => d.l),
      days.map((d) => longDate(String(d.key))),
    ),
    200,
    'Victorias y derrotas del grupo por día',
  );
}

function hourChart(ms: Game[]): string {
  const hours = byHour(ms);
  // Solo el tramo de horas con partidas, para no dibujar 20 columnas vacías.
  const used = hours.filter((h) => h.w + h.l).map((h) => Number(h.key));
  const span = used.length ? hours.slice(Math.min(...used), Math.max(...used) + 1) : hours;
  return chart(
    winLossBars(
      span.map((h) => `${h.key}h`),
      span.map((h) => h.w),
      span.map((h) => h.l),
      span.map((h) => `${h.key}:00 – ${h.key}:59`),
    ),
    200,
    'Victorias y derrotas del grupo según la hora',
  );
}

function compareChart(ms: Game[]): string {
  const metric = COMPARE[state.compareMetric] ?? COMPARE.dpm;
  const rows = state.friends
    .map((f) => ({ f, s: playerExtras(recordsOf(ms, f)) }))
    .filter((x) => x.s.games)
    .map((x) => ({ ...x, v: metric.value(x.s) }))
    .sort((a, b) => b.v - a.v);
  return `<section class="panel">
    <div class="panel-bar">
      <h2 class="panel-title">Comparativa</h2>
      ${segmented('metric', state.compareMetric, Object.entries(COMPARE).map(([k, m]) => [k, m.label]))}
    </div>
    ${chart(
      rankingBars(rows.map((x) => x.f.alias), rows.map((x) => x.v), rows.map((x) => x.f.color), metric.fmt),
      rows.length * 34 + 30,
      `Comparativa de ${metric.label} por jugador`,
    )}
  </section>`;
}

/** Qué parte de sus partidas juega cada uno en cada estilo. */
function stylesPanel(ms: Game[]): string {
  const rows = state.friends.map((f) => ({ f, recs: recordsOf(ms, f) })).filter((x) => x.recs.length).sort((a, b) => b.recs.length - a.recs.length);
  return `<section class="panel">
    <div class="panel-bar">
      <h2 class="panel-title">Estilos de juego</h2>
      <div class="style-legend">${STYLE_KEYS.map((k) => `<span title="${STYLES[k].desc}"><i style="background:${STYLES[k].color}"></i>${STYLES[k].label}</span>`).join('')}</div>
    </div>
    <div class="style-rows">${rows.map(({ f, recs }) => {
      const s = styleShare(recs);
      return `${who(f)}<div class="style-stack">${STYLE_KEYS.filter((k) => s[k] > 0).map((k) => `<i style="flex-grow:${s[k]};background:${STYLES[k].color}" title="${esc(f.alias)}: ${STYLES[k].label}, ${pct(s[k])}">${s[k] >= 0.1 ? pct(s[k]) : ''}</i>`).join('')}</div>`;
    }).join('')}</div>
    <p class="note">Según cómo jugó cada partida, no según el campeón. <a href="#/puntaje">Cómo se calcula</a>.</p>
  </section>`;
}

function boardRow(rank: number, f: Friend, recs: Rec[]): string {
  const id = `<a class="player" href="#/p/${f.slug}">
      <img class="avatar sm" src="${profileIcon(f.icon)}" style="--c:${f.color}" alt="">
      <span><b>${esc(f.alias)}</b><small>${esc(f.gameName)}#${esc(f.tagLine)}</small></span>
    </a>`;
  if (!recs.length) {
    return `<tr class="dim"><td class="num muted">${rank}</td><td>${id}</td><td colspan="9" class="muted">Sin partidas en este periodo</td></tr>`;
  }
  const s = agg(recs);
  const main = byChamp(recs)[0];
  const st = streak(recs);
  return `<tr>
    <td class="num muted">${rank}</td>
    <td>${id}</td>
    <td><span class="champ-cell"><img class="ci sm" src="${champIcon(main.p)}" alt="">${esc(champName(main.p))}<small class="muted">${main.s.games}</small></span></td>
    <td class="num">${s.games}</td>
    <td><span class="wr"><b class="${wrClass(s.wr)}">${pct(s.wr)}</b><i class="wr-bar"><i style="width:${s.wr * 100}%"></i></i><small class="muted">${s.wins}V ${s.losses}D</small></span></td>
    <td><b>${s.kda.toFixed(2)}</b> <small class="muted">${s.avgK.toFixed(1)} / ${s.avgD.toFixed(1)} / ${s.avgA.toFixed(1)}</small></td>
    <td class="num">${scoreTag(s.avgScore)}</td>
    <td class="num" title="${s.mvps} de ${s.games} partidas">${pct(s.mvps / s.games)}</td>
    <td class="num" title="${s.worsts} de ${s.games} partidas">${pct(s.worsts / s.games)}</td>
    <td class="num">${short(s.avgDmg)}</td>
    <td><span class="form">${recs.slice(0, 10).map((r) => `<i class="${r.p.win ? 'w' : 'l'}"></i>`).join('')}</span>${st && st.n >= 3 ? `<span class="streak ${st.win ? 'w' : 'l'}">${st.n}${st.win ? 'V' : 'D'}</span>` : ''}</td>
  </tr>`;
}
