import { state } from '../state';
import { computeAwards, type AwardDef, type AwardResult, type PlayerExtras } from '../stats/awards';
import type { FriendPlayer, Game } from '../types';
import { champName, profileIcon, splash } from '../ui/assets';
import { empty, who } from '../ui/components';
import { esc, pct, plural, short } from '../ui/format';

interface Award extends AwardDef {
  fmt: (s: PlayerExtras) => string;
  /** Campeón para el fondo de la tarjeta. */
  champ?: (s: PlayerExtras) => FriendPlayer | undefined;
}

const rate = (n: number, s: PlayerExtras) => pct(n / s.games);
/** "15% · 12 de 78": el porcentaje decide, el conteo da contexto. */
const share = (n: number, s: PlayerExtras) => `${rate(n, s)} · ${n} de ${s.games}`;

// Agregar un premio = agregar una línea aquí. Si cuenta "cuántas veces", va dividido por las partidas
// (avg: true) para que no gane el que más juega; los totales quedan solo donde acumular es la gracia.
const AWARDS: Award[] = [
  { id: 'coleccionista', title: 'Coleccionista', desc: 'Más campeones distintos jugados', value: (s) => s.distinct, fmt: (s) => `${s.distinct} campeones` },
  { id: 'onetrick', title: 'One-trick', desc: 'Más partidas con un mismo campeón', value: (s) => s.top?.s.games ?? 0, fmt: (s) => (s.top ? `${s.top.s.games} con ${esc(champName(s.top.p))} (${rate(s.top.s.games, s)} de las suyas)` : ''), champ: (s) => s.top?.p },
  { id: 'adicto', title: 'Adicto al caos', desc: 'Más partidas jugadas', value: (s) => s.games, fmt: (s) => `${s.games} partidas` },
  { id: 'mvp', title: 'MVP del grupo', desc: 'Mayor porcentaje de partidas como MVP', avg: true, value: (s) => s.mvps / s.games, fmt: (s) => share(s.mvps, s) },
  { id: 'completo', title: 'El más completo', desc: 'Mejor puntaje promedio', avg: true, value: (s) => s.avgScore, fmt: (s) => `${s.avgScore.toFixed(1)} de puntaje` },
  { id: 'lastre', title: 'El lastre', desc: 'Mayor porcentaje de partidas como PEOR', avg: true, value: (s) => s.worsts / s.games, fmt: (s) => share(s.worsts, s) },
  { id: 'heroe', title: 'Héroe trágico', desc: 'Mayor porcentaje de partidas como ACE (el mejor del equipo que perdió)', avg: true, value: (s) => s.aces / s.games, fmt: (s) => share(s.aces, s) },
  { id: 'talisman', title: 'Talismán', desc: 'Mejor winrate (ajustado por cantidad de partidas)', avg: true, value: (s) => s.adjWr, fmt: (s) => `${pct(s.wr)} · ${s.wins}V ${s.losses}D · ajustado ${pct(s.adjWr)}` },
  { id: 'carnicero', title: 'Carnicero', desc: 'Más kills por partida', avg: true, value: (s) => s.avgK, fmt: (s) => `${s.avgK.toFixed(1)} kills` },
  { id: 'samaritano', title: 'Buen samaritano', desc: 'Más asistencias por partida', avg: true, value: (s) => s.avgA, fmt: (s) => `${s.avgA.toFixed(1)} asistencias` },
  { id: 'presente', title: 'Siempre presente', desc: 'Mayor participación en kills del equipo', avg: true, value: (s) => s.kp, fmt: (s) => `${pct(s.kp)} de participación` },
  { id: 'canon', title: 'Cañón de cristal', desc: 'Más daño a campeones por minuto', avg: true, value: (s) => s.dpm, fmt: (s) => `${Math.round(s.dpm)} daño/min` },
  { id: 'saco', title: 'Saco de boxeo', desc: 'Más daño recibido por partida', avg: true, value: (s) => s.avgTaken, fmt: (s) => `${short(s.avgTaken)} recibido` },
  { id: 'enfermero', title: 'Enfermero', desc: 'Más curación por partida', avg: true, value: (s) => s.avgHeal, fmt: (s) => `${short(s.avgHeal)} curado` },
  { id: 'carcelero', title: 'Carcelero', desc: 'Más segundos de control por partida', avg: true, value: (s) => s.cc, fmt: (s) => `${s.cc.toFixed(1)} s de CC` },
  { id: 'millonario', title: 'Millonario', desc: 'Más oro por minuto', avg: true, value: (s) => s.gpm, fmt: (s) => `${Math.round(s.gpm)} oro/min` },
  { id: 'inmortal', title: 'Inmortal', desc: 'Menos muertes por partida', avg: true, low: true, value: (s) => s.avgD, fmt: (s) => `${s.avgD.toFixed(1)} muertes` },
  { id: 'kamikaze', title: 'Kamikaze', desc: 'Más muertes por partida', avg: true, value: (s) => s.avgD, fmt: (s) => `${s.avgD.toFixed(1)} muertes` },
  { id: 'intocable', title: 'Intocable', desc: 'Mayor porcentaje de partidas sin morir', avg: true, value: (s) => s.perfect / s.games, fmt: (s) => share(s.perfect, s) },
  { id: 'multis', title: 'Rey de las multis', desc: 'Más pentakills por partida (desempata por quadras)', avg: true, value: (s) => (s.pentas + s.quadras / 1000) / s.games, fmt: (s) => `${plural(s.pentas, 'penta')} y ${plural(s.quadras, 'quadra')} en ${s.games}` },
  { id: 'imparable', title: 'Imparable', desc: 'Racha de victorias más larga', value: (s) => s.best, fmt: (s) => `${s.best} seguidas` },
  { id: 'maldito', title: 'Maldito', desc: 'Racha de derrotas más larga', value: (s) => s.worstRun, fmt: (s) => `${s.worstRun} seguidas` },
  { id: 'corazon', title: 'Corazón de acero', desc: 'Mayor porcentaje de partidas terminadas con Corazón de Acero', avg: true, value: (s) => s.heartsteel / s.games, fmt: (s) => share(s.heartsteel, s) },
  { id: 'noctambulo', title: 'Noctámbulo', desc: 'Mayor porcentaje de partidas entre las 00:00 y las 06:00', avg: true, value: (s) => s.night / s.games, fmt: (s) => share(s.night, s) },
];

export const awards = (ms: Game[]): AwardResult<Award>[] => computeAwards(AWARDS, ms, state.friends);

export function viewAwards(ms: Game[]): string {
  const list = awards(ms);
  if (!list.length) return empty();
  return `
    <section class="hero">
      <h1>Logros</h1>
      <p class="muted">Los premios por promedio o porcentaje exigen al menos ${list[0].min} partidas, para que jugar más (o muy poco) no dé ventaja.</p>
    </section>
    <section class="awards">${list.map(awardCard).join('')}</section>`;
}

function awardCard({ def, ranking }: AwardResult<Award>): string {
  const [first, ...rest] = ranking;
  const champ = def.champ?.(first.s);
  return `<div class="award" style="--c:${first.f.color}">
    ${champ ? `<div class="rcard-bg" style="background-image:url('${splash(champ)}')"></div>` : ''}
    <span class="label">${def.title}</span>
    <span class="muted award-desc">${def.desc}</span>
    <a class="award-win" href="#/p/${first.f.slug}">
      <img class="avatar" src="${profileIcon(first.f.icon)}" alt="">
      <div><b>${esc(first.f.alias)}</b><span>${def.fmt(first.s)}</span></div>
    </a>
    ${rest.length ? `<ol class="podium" start="2">${rest.slice(0, 2).map((x) => `<li>${who(x.f)} <span class="muted">${def.fmt(x.s)}</span></li>`).join('')}</ol>` : ''}
  </div>`;
}
