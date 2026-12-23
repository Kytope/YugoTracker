// Perfil de un jugador: cabecera y pestañas. El contenido está en player-overview.ts y player-tabs.ts.

import { state } from '../state';
import { agg, byChamp, recordsOf } from '../stats/aggregate';
import type { Friend, Game } from '../types';
import { profileIcon, splash } from '../ui/assets';
import { empty, stat } from '../ui/components';
import { esc, pct, wrClass } from '../ui/format';
import { playerOverview } from './player-overview';
import { playerAugments, playerChamps, playerItems, playerMatches } from './player-tabs';

const TABS: Record<string, { label: string; view: (f: Friend, ms: Game[]) => string }> = {
  '': { label: 'Resumen', view: playerOverview },
  partidas: { label: 'Partidas', view: playerMatches },
  campeones: { label: 'Campeones', view: playerChamps },
  items: { label: 'Ítems', view: playerItems },
  aumentos: { label: 'Aumentos', view: playerAugments },
};

export function viewPlayer(f: Friend, ms: Game[], tab = ''): string {
  const recs = recordsOf(ms, f);
  const s = agg(recs);
  const main = byChamp(recs)[0];
  const current = TABS[tab] ? tab : '';
  const i = state.friends.indexOf(f);
  const near = (step: number) => state.friends[(i + step + state.friends.length) % state.friends.length];

  return `
    <section class="profile" style="--c:${f.color}">
      ${main ? `<div class="profile-banner" style="background-image:url('${splash(main.p)}')"></div>` : ''}
      <div class="profile-id">
        <img class="avatar xl" src="${profileIcon(f.icon)}" alt="">
        <div class="profile-name">
          <h1>${esc(f.alias)} <span class="tag">#${esc(f.tagLine)}</span></h1>
          <div class="profile-meta">
            <span class="pill">LAS</span>
            ${f.alias !== f.gameName ? `<span class="muted">${esc(f.gameName)}</span>` : ''}
            <a class="muted" href="#/p/${near(-1).slug}/${current}">← ${esc(near(-1).alias)}</a>
            <a class="muted" href="#/p/${near(1).slug}/${current}">${esc(near(1).alias)} →</a>
          </div>
        </div>
        ${recs.length ? `<div class="profile-stats">
          ${stat('Partidas', s.games, `${s.wins}V ${s.losses}D`)}
          ${stat('Winrate', `<span class="${wrClass(s.wr)}">${pct(s.wr)}</span>`)}
          ${stat('KDA', s.kda.toFixed(2), `${s.avgK.toFixed(1)} / ${s.avgD.toFixed(1)} / ${s.avgA.toFixed(1)}`)}
          ${stat('Puntaje', s.avgScore.toFixed(1), '<a href="#/puntaje">¿cómo se calcula?</a>')}
          ${stat('MVP', pct(s.mvps / s.games), `ACE ${pct(s.aces / s.games)} · Peor ${pct(s.worsts / s.games)}`)}
        </div>` : ''}
      </div>
      <nav class="tabs">${Object.entries(TABS).map(([key, t]) => `<a href="#/p/${f.slug}${key ? `/${key}` : ''}" class="${current === key ? 'active' : ''}">${t.label}</a>`).join('')}</nav>
    </section>
    ${recs.length ? TABS[current].view(f, ms) : empty()}`;
}
