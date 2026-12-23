// Pestaña "Resumen" del perfil.

import { lastDay, state } from '../state';
import { byChamp, longestRun, recordsOf, streak, type ChampGroup } from '../stats/aggregate';
import type { PlayerExtras } from '../stats/awards';
import { adjustedWr, baseWinrate, PRIORS } from '../stats/bayes';
import { trend, versusGroup, type Trend } from '../stats/profile';
import { STYLE_KEYS, STYLES, styleShare } from '../stats/style';
import { matesOf } from '../stats/synergy';
import { activitySpan, byDay } from '../stats/timeline';
import type { Friend, FriendPlayer, Game, Rec } from '../types';
import { champName, profileIcon } from '../ui/assets';
import { chart, perGameLine, winLossBars } from '../ui/charts';
import { champCell, segmented } from '../ui/components';
import { ago, esc, longDate, pct, plural, short, shortDate, wrClass } from '../ui/format';
import { matchRow } from '../ui/match';
import { awards } from './awards';

const RECENT = 20;

export function playerOverview(f: Friend, ms: Game[]): string {
  const recs = recordsOf(ms, f);
  return `<div class="split player-split">
    <section class="main-col">
      ${recs.length > 1 ? perfChart(recs) : ''}
      ${versusPanel(f, ms)}
      <section>
        <h2 class="panel-title">Últimas partidas</h2>
        <div class="matches">${recs.slice(0, 6).map((r) => matchRow(r.m, r.p)).join('')}</div>
        ${recs.length > 6 ? `<a class="more" href="#/p/${f.slug}/partidas">Ver las ${recs.length} partidas</a>` : ''}
      </section>
    </section>
    <aside class="side">
      ${stylePanel(f, ms)}
      ${formPanel(recs)}
      ${champsPanel(f, ms)}
      ${trophiesPanel(f, ms)}
      ${matesPanel(f, ms)}
      <section class="panel">
        <h2 class="panel-title">Actividad</h2>
        ${activityChart(ms, recs)}
      </section>
    </aside>
  </div>`;
}

// ---------- Rendimiento ----------

interface PerfMetric {
  label: string;
  value: (p: FriendPlayer) => number;
  fmt: (v: number) => string;
}

const oneDecimal = (v: number) => String(Math.round(v * 10) / 10);
const PERF: Record<string, PerfMetric> = {
  score: { label: 'Puntaje', value: (p) => p.score, fmt: (v) => v.toFixed(1) },
  dmg: { label: 'Daño', value: (p) => p.dmg, fmt: short },
  kda: { label: 'KDA', value: (p) => (p.k + p.a) / Math.max(1, p.d), fmt: (v) => v.toFixed(2) },
  k: { label: 'Kills', value: (p) => p.k, fmt: oneDecimal },
  d: { label: 'Muertes', value: (p) => p.d, fmt: oneDecimal },
  a: { label: 'Asistencias', value: (p) => p.a, fmt: oneDecimal },
  gold: { label: 'Oro', value: (p) => p.gold, fmt: short },
};

/** Las últimas 30 partidas, de la más antigua a la más reciente. */
function perfChart(recs: Rec[]): string {
  const metric = PERF[state.perfMetric] ?? PERF.score;
  const games = recs.slice(0, 30).reverse();
  return `<section class="panel">
    <div class="panel-bar">
      <h2 class="panel-title">Rendimiento · últimas ${games.length}</h2>
      ${segmented('pmetric', state.perfMetric, Object.entries(PERF).map(([k, m]) => [k, m.label]))}
    </div>
    ${chart(
      perGameLine(
        games.map((r) => shortDate(r.m.start)),
        games.map((r) => metric.value(r.p)),
        games.map((r) => r.p.win),
        games.map((r) => [
          `${champName(r.p)} · ${r.p.win ? 'Victoria' : 'Derrota'}`,
          `${r.p.k}/${r.p.d}/${r.p.a} · ${short(r.p.dmg)} daño`,
          ago(r.m.start),
        ]),
        metric.fmt,
        metric.label,
      ),
      220,
      `${metric.label} por partida`,
    )}
  </section>`;
}

// ---------- Frente al grupo ----------

interface VersusMetric {
  label: string;
  value: (s: PlayerExtras) => number;
  fmt: (v: number) => string;
  low?: boolean;
}

const VERSUS: Record<string, VersusMetric> = {
  score: { label: 'Puntaje', value: (s) => s.avgScore, fmt: (v) => v.toFixed(1) },
  kda: { label: 'KDA', value: (s) => s.kda, fmt: (v) => v.toFixed(2) },
  dpm: { label: 'Daño por minuto', value: (s) => s.dpm, fmt: (v) => String(Math.round(v)) },
  kp: { label: 'Participación en kills', value: (s) => s.kp, fmt: pct },
  deaths: { label: 'Muertes', value: (s) => s.avgD, fmt: (v) => v.toFixed(1), low: true },
  taken: { label: 'Daño recibido', value: (s) => s.avgTaken, fmt: short },
  heal: { label: 'Curación', value: (s) => s.avgHeal, fmt: short },
  cc: { label: 'Control', value: (s) => s.cc, fmt: (v) => `${v.toFixed(0)} s` },
  gpm: { label: 'Oro por minuto', value: (s) => s.gpm, fmt: (v) => String(Math.round(v)) },
};

/** Barra hacia la derecha si está mejor que el promedio de los demás, hacia la izquierda si está peor. */
function versusPanel(f: Friend, ms: Game[]): string {
  const v = versusGroup(f, ms, state.friends, VERSUS);
  if (!v) return '';
  const rows = Object.entries(VERSUS).map(([k, m]) => {
    const x = v[k];
    const diff = x.others ? x.value / x.others - 1 : 0;
    const good = m.low ? -diff : diff;
    return { m, x, diff, good };
  });
  // Misma escala para todas las filas; ±40% llena la barra.
  const width = (good: number) => Math.min(50, (Math.abs(good) / 0.4) * 50);
  return `<section class="panel">
    <h2 class="panel-title">Frente al grupo</h2>
    <table class="tbl versus">
      <thead><tr><th></th><th class="num">${esc(f.alias)}</th><th class="num">Los demás</th><th class="vs-col">Diferencia</th><th class="num">Lugar</th></tr></thead>
      <tbody>${rows.map(({ m, x, diff, good }) => `<tr>
        <td>${m.label}</td>
        <td class="num"><b>${m.fmt(x.value)}</b></td>
        <td class="num muted">${m.fmt(x.others)}</td>
        <td class="vs-col"><span class="vs-bar"><i class="${good >= 0 ? 'up' : 'down'}" style="width:${width(good)}%"></i></span><small class="${Math.abs(diff) < 0.03 ? 'muted' : good >= 0 ? 'good' : 'bad'}">${diff >= 0 ? '+' : '−'}${Math.round(Math.abs(diff) * 100)}%</small></td>
        <td class="num">${x.rank ? `${x.rank}º <small class="muted">de ${x.of}</small>` : '<span class="muted">—</span>'}</td>
      </tr>`).join('')}</tbody>
    </table>
    <p class="note">Promedios por partida. A la derecha y en azul, mejor que el promedio de los demás; en muertes, mejor es tener menos.</p>
  </section>`;
}

// ---------- Estilo ----------

function stylePanel(f: Friend, ms: Game[]): string {
  const recs = recordsOf(ms, f);
  const mine = styleShare(recs);
  const others = styleShare(recordsOf(ms).filter((r) => r.p.friend !== f));
  const top = STYLE_KEYS.reduce((a, b) => (mine[b] > mine[a] ? b : a));
  const max = Math.max(...STYLE_KEYS.flatMap((k) => [mine[k], others[k] || 0]), 0.01);
  return `<section class="panel">
    <h2 class="panel-title">Estilo de juego</h2>
    <p class="style-top">Lo que más juega: <b>${STYLES[top].plural}</b>, en el ${pct(mine[top])} de sus partidas.</p>
    <ul class="style-list">${STYLE_KEYS.map((k) => {
      const own = recs.filter((r) => r.p.style === k);
      const wins = own.filter((r) => r.p.win).length;
      return `<li title="${STYLES[k].desc}">
        <span>${STYLES[k].label}</span><b>${pct(mine[k])}</b>
        <span class="style-bar"><i style="width:${(mine[k] / max) * 100}%;background:${STYLES[k].color}"></i>${Number.isFinite(others[k]) ? `<u style="left:${(others[k] / max) * 100}%"></u>` : ''}</span>
        <small class="muted">${own.length ? `gana ${pct(wins / own.length)} de ${own.length}` : 'nunca'}</small>
      </li>`;
    }).join('')}</ul>
    <p class="note"><u class="style-mark"></u> Promedio de los demás · <a href="#/puntaje">cómo se calcula</a></p>
  </section>`;
}

// ---------- Forma ----------

function formPanel(recs: Rec[]): string {
  const rows: [string, Trend | null, (v: number) => string, boolean?][] = [
    ['Winrate', trend(recs, (r) => (r.p.win ? 1 : 0), RECENT), pct],
    ['Puntaje', trend(recs, (r) => r.p.score, RECENT), (v) => v.toFixed(1)],
    ['Muertes', trend(recs, (r) => r.p.d, RECENT), (v) => v.toFixed(1), true],
    ['Daño', trend(recs, (r) => r.p.dmg, RECENT), short],
  ];
  const st = streak(recs)!;
  const word = (t: Trend, low?: boolean) => (t.dir === 'flat' ? '<span class="muted">sin cambio claro</span>'
    : (t.dir === 'up') !== Boolean(low) ? `<span class="good">${low ? 'bajó' : 'subió'}</span>` : `<span class="bad">${low ? 'subió' : 'bajó'}</span>`);
  return `<section class="panel">
    <h2 class="panel-title">Forma actual</h2>
    <p class="style-top">${plural(st.n, st.win ? 'victoria' : 'derrota')} ${st.n === 1 ? 'en la última' : 'seguidas'} · mejor racha: ${longestRun(recs)}</p>
    ${rows[0][1] ? `<table class="tbl form-tbl">
      <thead><tr><th></th><th class="num">Últimas ${RECENT}</th><th class="num">Antes</th><th></th></tr></thead>
      <tbody>${rows.map(([label, t, fmt, low]) => t ? `<tr><td>${label}</td><td class="num"><b>${fmt(t.recent)}</b></td><td class="num muted">${fmt(t.before)}</td><td>${word(t, low)}</td></tr>` : '').join('')}</tbody>
    </table>
    <p class="note">Solo dice que subió o bajó si es difícil que sea casualidad.</p>` : `<p class="note">Con ${RECENT * 2} partidas o más se compara cómo viene jugando.</p>`}
  </section>`;
}

// ---------- Campeones, logros y amigos ----------

function champsPanel(f: Friend, ms: Game[]): string {
  const champs = byChamp(recordsOf(ms, f));
  const base = baseWinrate(recordsOf(ms));
  const adj = (c: ChampGroup) => adjustedWr(c.s.wins, c.s.games, base, PRIORS.champion);
  const enough = champs.filter((c) => c.s.games >= 3).sort((a, b) => adj(b) - adj(a));
  const good = enough.filter((c) => c.s.wr > base).slice(0, 3);
  const bad = enough.filter((c) => c.s.wr < base && !good.includes(c)).slice(-3).reverse();
  const row = (c: ChampGroup) => `<li>
      ${champCell(c.p)}
      <span class="${wrClass(c.s.wr)}">${pct(c.s.wr)}</span>
      <span class="muted">${plural(c.s.games, 'partida')} · ${c.s.kda.toFixed(1)} KDA</span>
    </li>`;
  const block = (title: string, list: ChampGroup[]) => (list.length ? `<h3 class="mini-title">${title}</h3><ul class="mini-list">${list.map(row).join('')}</ul>` : '');
  return `<section class="panel flush">
    <h2 class="panel-title pad-x">Campeones</h2>
    ${good.length || bad.length ? block('Le van bien', good) + block('Le cuestan', bad) : block('Más jugados', champs.slice(0, 5))}
    <a class="panel-link" href="#/p/${f.slug}/campeones">${champs.length === 1 ? 'Ver el campeón' : `Ver los ${champs.length} campeones`}</a>
  </section>`;
}

function trophiesPanel(f: Friend, ms: Game[]): string {
  const won = awards(ms).filter((a) => a.ranking[0].f === f);
  if (!won.length) return '';
  return `<section class="panel">
    <h2 class="panel-title">Logros</h2>
    <div class="trophies">${won.map((a) => `<a class="trophy" href="#/logros" title="${a.def.desc}: ${a.def.fmt(a.ranking[0].s)}">${a.def.title}</a>`).join('')}</div>
  </section>`;
}

function matesPanel(f: Friend, ms: Game[]): string {
  const base = baseWinrate(recordsOf(ms));
  const mates = matesOf(f, ms, state.friends)
    .sort((a, b) => adjustedWr(b.w, b.n, base, PRIORS.squad) - adjustedWr(a.w, a.n, base, PRIORS.squad));
  if (!mates.length) return '';
  return `<section class="panel flush">
    <h2 class="panel-title pad-x">Con quién gana más</h2>
    <ul class="mini-list">${mates.map((x) => `<li>
      <a class="player" href="#/p/${x.g.slug}"><img class="avatar xs" src="${profileIcon(x.g.icon)}" style="--c:${x.g.color}" alt=""><b>${esc(x.g.alias)}</b></a>
      <span class="${x.n ? wrClass(x.w / x.n) : ''}">${x.n ? pct(x.w / x.n) : '—'}</span>
      <span class="muted">${x.n} juntos${x.vs ? ` · ${x.vs} en contra` : ''}</span>
    </li>`).join('')}</ul>
    <p class="note pad-x pad-bottom">Ordenados por winrate ajustado: pocas partidas juntos pesan menos.</p>
  </section>`;
}

function activityChart(ms: Game[], recs: Rec[]): string {
  const now = lastDay(ms);
  const days = byDay(ms, Math.min(14, activitySpan(ms, now)), now, recs);
  return chart(
    winLossBars(
      days.map((d) => shortDate(String(d.key))),
      days.map((d) => d.w),
      days.map((d) => d.l),
      days.map((d) => longDate(String(d.key))),
    ),
    160,
    'Victorias y derrotas por día',
  );
}
