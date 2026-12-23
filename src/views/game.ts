// Página de una partida (#/m/<id>), pensada para compartir el enlace.

import { state } from '../state';
import { comeback } from '../stats/comeback';
import { patchLabel, patchOf } from '../stats/patch';
import { groupWin } from '../stats/timeline';
import type { Game, GamePlayer } from '../types';
import { champIcon, champName } from '../ui/assets';
import { advantageLine, C, chart, rankingBars } from '../ui/charts';
import { medal, scoreTag, segmented } from '../ui/components';
import { ago, dateTime, dur, esc, short } from '../ui/format';
import { scoreboard } from '../ui/match';

interface Metric {
  label: string;
  value: (p: GamePlayer) => number;
  fmt: (v: number) => string;
}

const METRICS: Record<string, Metric> = {
  dmg: { label: 'Daño', value: (p) => p.dmg, fmt: short },
  score: { label: 'Puntaje', value: (p) => p.score, fmt: (v) => v.toFixed(1) },
  taken: { label: 'Aguante', value: (p) => p.taken + (p.mitigated ?? 0), fmt: short },
  heal: { label: 'Curación', value: (p) => p.heal, fmt: short },
  gold: { label: 'Oro', value: (p) => p.gold, fmt: short },
  cc: { label: 'Control', value: (p) => p.cc || 0, fmt: (v) => `${Math.round(v)} s` },
};

const nameOf = (p: GamePlayer) => (p.friend ? p.friend.alias : p.name || champName(p));

export function viewGame(id: string): string {
  const m = state.byId.get(id);
  if (!m) {
    return `<section class="panel empty-state"><h1>No encontré esta partida</h1>
      <p>Puede que el enlace esté incompleto o que todavía no se haya sincronizado.</p>
      <p><a class="link-btn" href="#/partidas">Ver todas las partidas</a></p></section>`;
  }
  const i = state.matches.indexOf(m);
  const newer = state.matches[i - 1], older = state.matches[i + 1];
  const win = groupWin(m);
  const res = win === null ? 'civil' : win ? 'win' : 'loss';

  return `
    <nav class="crumbs">
      <a href="#/partidas">← Partidas</a>
      <span class="crumb-nav">
        ${older ? `<a href="#/m/${older.id}">Anterior</a>` : ''}
        ${newer ? `<a href="#/m/${newer.id}">Siguiente</a>` : ''}
      </span>
    </nav>
    <section class="game-head ${res}">
      <div>
        <h1>${{ win: 'Victoria', loss: 'Derrota', civil: 'Guerra civil' }[res]}</h1>
        <p class="muted">${dateTime(m.start)} · ${dur(m.duration)} · parche ${patchLabel(patchOf(m.version))} <span class="nowrap">(${ago(m.start)})</span></p>
      </div>
      <button type="button" class="btn" data-share="1">Compartir</button>
      <ul class="game-squad">${[...m.mine].sort((a, b) => b.score - a.score).map((p) => `<li style="--c:${p.friend.color}">
        <img class="ci" src="${champIcon(p)}" alt="">
        <div><a href="#/p/${p.friend.slug}"><b>${esc(p.friend.alias)}</b></a><span>${esc(champName(p))} · ${p.k}/${p.d}/${p.a}</span></div>
        <div class="gs-score">${scoreTag(p.score, p.parts)}${medal(p.badge)}</div>
      </li>`).join('')}</ul>
    </section>
    ${advantagePanel(m)}
    <section class="panel">
      <h2 class="panel-title">Marcador</h2>
      <div class="scoreboard full">${scoreboard(m, false)}</div>
    </section>
    ${comparePanel(m)}`;
}

/** Ventaja de oro minuto a minuto, desde el lado del grupo (o del equipo azul en una guerra civil). */
function advantagePanel(m: Game): string {
  const t = m.timeline;
  if (!t || t.gold.length < 3) return '';
  const side = m.mine[0].team;
  const sign = side === 100 ? 1 : -1;
  const lead = t.gold.map((g) => g * sign);
  const [us, them] = side === 100 ? [0, 1] : [1, 0];
  const civil = groupWin(m) === null;
  const last = lead.length - 1;
  const when = (n: number) => (n === last ? 'Final' : `Minuto ${n}`);
  const built = t.buildings.map(([sec, team, kind]) => ({ min: Math.min(last, Math.ceil(sec / 60)), ours: team === side, kind }));
  const count = (ours: boolean, kind: 't' | 'i') => built.filter((b) => b.ours === ours && b.kind === kind).length;
  const tips = lead.map((g, n) => [
    when(n),
    g === 0 ? 'Empate en oro' : `${civil ? 'Equipo azul' : 'El grupo'} ${g > 0 ? 'arriba' : 'abajo'} por ${short(Math.abs(g))} de oro`,
    `Kills ${t.kills[n][us]} – ${t.kills[n][them]}`,
    ...built.filter((b) => b.min === n).map((b) => `${b.kind === 'i' ? 'Inhibidor' : 'Torre'} ${b.ours ? 'destruido por el grupo' : 'perdido'}`.replace('Torre destruido', 'Torre destruida').replace('Torre perdido', 'Torre perdida')),
  ]);
  return `<section class="panel">
    <h2 class="panel-title">Ventaja de oro</h2>
    <p class="game-story">${story(m, civil)}</p>
    ${chart(advantageLine(lead.map((_, n) => (n === last ? 'Fin' : String(n))), lead, tips), 230, 'Ventaja de oro del grupo por minuto')}
    <p class="note">Torres ${count(true, 't')} – ${count(false, 't')} · Inhibidores ${count(true, 'i')} – ${count(false, 'i')}${civil ? ' (equipo azul primero)' : ' (el grupo primero)'}</p>
  </section>`;
}

function story(m: Game, civil: boolean): string {
  const c = comeback(m);
  const won = groupWin(m);
  if (!c || c.gold < 1000) return civil ? 'El que ganó casi nunca estuvo abajo en oro.' : won ? 'El grupo casi nunca estuvo abajo en oro.' : 'El rival casi nunca estuvo abajo en oro.';
  const gold = `<b>${short(c.gold)} de oro</b>`;
  if (civil) return `El equipo ganador llegó a ir ${gold} abajo, al minuto ${c.minute}.`;
  return won ? `Remontada: el grupo llegó a ir ${gold} abajo, al minuto ${c.minute}, y lo dio vuelta.` : `El grupo llegó a ir ${gold} arriba, al minuto ${c.minute}, y se le escapó.`;
}

function comparePanel(m: Game): string {
  const key = METRICS[state.gameMetric] ? state.gameMetric : 'dmg';
  const metric = METRICS[key];
  const ps = [...m.participants].sort((a, b) => metric.value(b) - metric.value(a));
  // Azul/rojo = ganó/perdió; los del grupo van en color pleno y el resto atenuado.
  const color = (p: GamePlayer) => (p.win ? C.win : C.loss) + (p.friend ? '' : '66');
  return `<section class="panel">
    <div class="panel-bar">
      <h2 class="panel-title">Los 10 jugadores</h2>
      ${segmented('gmetric', key, Object.entries(METRICS).map(([k, x]) => [k, x.label]))}
    </div>
    ${chart(rankingBars(ps.map((p) => `${nameOf(p)} · ${champName(p)}`), ps.map(metric.value), ps.map(color), metric.fmt), ps.length * 30 + 30, `${metric.label} de cada jugador`)}
    <p class="note"><i class="dot win"></i> Equipo ganador <i class="dot loss"></i> Equipo perdedor · en color pleno, los del grupo</p>
  </section>`;
}
