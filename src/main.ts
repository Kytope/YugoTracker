import './styles.css';
import { PAGE_SIZE, PERIODS, type Period } from './config';
import { loadAugments, loadRemoteAugments } from './data/augments';
import { loadDDragon } from './data/ddragon';
import { loadData, prepare } from './data/load';
import type { MatchData } from './shared/types';
import { currentMatches, state } from './state';
import type { Game, ItemKind } from './types';
import { mountCharts } from './ui/charts';
import { ago } from './ui/format';
import { scoreboard } from './ui/match';
import { setupSearch } from './ui/search';
import { EMPTY_FILTER } from './stats/filters';
import { patchesOf, patchLabel } from './stats/patch';
import { store } from './utils/storage';
import { viewAugments } from './views/augments';
import { viewAwards } from './views/awards';
import { viewChampion } from './views/champion';
import { viewChamps } from './views/champions';
import { viewGame } from './views/game';
import { viewHome } from './views/home';
import { viewItems } from './views/items';
import { viewMatches } from './views/matches';
import { viewPlayer } from './views/player';
import { viewRecords } from './views/records';
import { viewScore } from './views/score';
import { viewSynergy } from './views/synergy';

const app = document.getElementById('app')!;

const VIEWS: Record<string, (ms: Game[]) => string> = {
  partidas: viewMatches,
  sinergias: viewSynergy,
  campeones: viewChamps,
  aumentos: viewAugments,
  items: viewItems,
  logros: viewAwards,
  records: viewRecords,
  puntaje: viewScore,
};

init();

async function init() {
  // Partidas y aumentos vienen del mismo servidor que la página; Data Dragon tiene límite de tiempo.
  const [data, dd, augs] = await Promise.all([loadData(), loadDDragon(), loadAugments()]);
  state.dd = dd;
  state.augs = augs;
  if (!data?.matches.length) {
    app.innerHTML = emptyState(data);
    return;
  }
  const { friends, matches } = prepare(data);
  state.friends = friends;
  state.matches = matches;
  state.byId = new Map(matches.map((m) => [m.id, m]));
  // Sin Data Dragon, se deduce la versión de la última partida (ej. 16.21.829 → 16.21.1).
  if (!state.dd.v && matches[0]) state.dd.v = matches[0].version.split('.').slice(0, 2).join('.') + '.1';

  setupHeader(data);
  setupSearch((hash) => (location.hash === hash ? route() : (location.hash = hash)));
  document.addEventListener('click', onClick);
  document.addEventListener('input', onFilterInput);
  document.addEventListener('change', onFilterChange);
  document.addEventListener('error', (e) => {
    if (e.target instanceof HTMLImageElement) e.target.classList.add('broken');
  }, true);
  window.addEventListener('hashchange', () => {
    state.limit = PAGE_SIZE;
    scrollTo(0, 0);
    route();
  });
  route();

  // Sin catálogo local (aún no se sincronizó): respaldo en CommunityDragon, sin bloquear la página.
  if (!augs.size) {
    const remote = await loadRemoteAugments();
    if (remote) {
      state.augs = remote;
      route();
    }
  }
}

function setupHeader(data: MatchData) {
  const sel = document.getElementById('period') as HTMLSelectElement;
  sel.innerHTML = Object.entries(PERIODS)
    .map(([k, p]) => `<option value="${k}" ${k === state.period ? 'selected' : ''}>${p.label}</option>`)
    .join('');
  sel.addEventListener('change', () => {
    state.period = sel.value as Period;
    store('period', sel.value);
    route();
  });
  const patch = document.getElementById('patch') as HTMLSelectElement;
  patch.innerHTML = '<option value="">Todos los parches</option>' + patchesOf(state.matches)
    .map((x) => `<option value="${x.patch}">Parche ${patchLabel(x.patch)} (${x.n})</option>`)
    .join('');
  patch.addEventListener('change', () => {
    state.patch = patch.value;
    state.limit = PAGE_SIZE;
    route();
  });
  if (data.updatedAt) document.getElementById('updated')!.textContent = `Actualizado ${ago(data.updatedAt)}`;
}

function route() {
  const [, view = '', arg = '', tab = ''] = location.hash.slice(1).split('/');
  const ms = currentMatches();
  const friend = view === 'p' ? state.friends.find((x) => x.slug === decodeURIComponent(arg)) : undefined;
  // Los filtros vuelven a dibujar la vista: se guarda el foco y el cursor para no cortar la escritura.
  const focused = document.activeElement instanceof HTMLInputElement && app.contains(document.activeElement) ? document.activeElement : null;
  const caret = focused ? [focused.id, focused.selectionStart ?? 0] as const : null;

  app.innerHTML = friend ? viewPlayer(friend, ms, tab)
    : view === 'c' ? viewChampion(Number(arg), ms)
    : view === 'm' ? viewGame(arg)
    : (VIEWS[view] ?? viewHome)(ms);
  mountCharts(app);

  if (caret) {
    const el = document.getElementById(caret[0]);
    if (el instanceof HTMLInputElement) {
      el.focus();
      el.setSelectionRange(caret[1], caret[1]);
    }
  }
  const active = view === 'c' ? 'campeones' : view === 'm' ? 'partidas' : VIEWS[view] ? view : 'home';
  document.querySelectorAll<HTMLAnchorElement>('.nav a').forEach((a) => a.classList.toggle('active', a.dataset.view === active));
}

function onClick(e: MouseEvent) {
  const t = (e.target as Element).closest<HTMLElement>('[data-toggle],[data-sort],[data-more],[data-metric],[data-pmetric],[data-result],[data-rarity],[data-clear],[data-itemkind],[data-gmetric],[data-share]');
  if (!t) return;
  const { toggle, sort, itemkind, more, metric, pmetric, gmetric } = t.dataset;
  if (t.dataset.share) {
    share(t);
    return;
  }
  if (toggle) {
    const sb = document.getElementById(`sb-${toggle}`)!;
    const m = state.byId.get(toggle);
    if (!sb.innerHTML && m) sb.innerHTML = scoreboard(m);
    sb.hidden = !sb.hidden;
    t.closest('.match')?.classList.toggle('open', !sb.hidden);
    return;
  }
  if (sort) {
    sortBy(t, sort);
    return;
  }
  if (itemkind) [state.itemKind, state.itemQ] = [itemkind as ItemKind, ''];
  else if (gmetric) state.gameMetric = gmetric;
  else if (more) state.limit += PAGE_SIZE;
  else if (metric) state.compareMetric = metric;
  else if (pmetric) state.perfMetric = pmetric;
  // Estas opciones pueden valer '' ("Todas"), así que se revisa que el atributo exista.
  else if (t.dataset.result !== undefined) state.matchFilter.result = t.dataset.result as typeof state.matchFilter.result;
  else if (t.dataset.rarity !== undefined) state.augRarity = t.dataset.rarity as typeof state.augRarity;
  else if (t.dataset.clear) state.matchFilter = { ...EMPTY_FILTER };
  if (!more) state.limit = PAGE_SIZE;
  route();
}

/** Ordena una tabla sin perder el lugar: al redibujar se reponen el foco y el desplazamiento lateral. */
function sortBy(btn: HTMLElement, table: string) {
  const { key = '', asc } = btn.dataset;
  const left = btn.closest('.table-scroll')?.scrollLeft ?? 0;
  state.sort[table] = { key, asc: asc === 'true' };
  state.limit = PAGE_SIZE;
  route();
  const again = app.querySelector<HTMLElement>(`[data-sort="${table}"][data-key="${key}"]`);
  const scroller = again?.closest('.table-scroll');
  if (scroller) scroller.scrollLeft = left;
  again?.focus({ preventScroll: true });
}

/** Menú de compartir del celular; en el computador, copia el enlace. */
async function share(btn: HTMLElement) {
  const url = location.href;
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    await navigator.share({ title: 'Caos Tracker', url }).catch(() => {}); // cancelar no es un error
    return;
  }
  const ok = await navigator.clipboard.writeText(url).then(() => true, () => false);
  btn.textContent = ok ? 'Enlace copiado' : 'No se pudo copiar';
  setTimeout(() => (btn.textContent = 'Compartir'), 2000);
}

let filterTimer = 0;

/** Texto de los buscadores de cada vista (data-filter). Se espera un instante entre teclas. */
function onFilterInput(e: Event) {
  const el = e.target as HTMLInputElement;
  const key = el.dataset?.filter;
  if (!key || el.tagName !== 'INPUT') return;
  if (key === 'q') state.matchFilter.q = el.value;
  else if (key === 'champQ') state.champQ = el.value;
  else if (key === 'augQ') state.augQ = el.value;
  else if (key === 'itemQ') state.itemQ = el.value;
  clearTimeout(filterTimer);
  filterTimer = window.setTimeout(() => {
    state.limit = PAGE_SIZE;
    route();
  }, 120);
}

function onFilterChange(e: Event) {
  const el = e.target as HTMLSelectElement;
  if (el.tagName !== 'SELECT' || el.dataset?.filter !== 'player') return;
  state.matchFilter.player = el.value;
  state.limit = PAGE_SIZE;
  route();
}

function emptyState(data: MatchData | null): string {
  return `<section class="panel empty-state">
    <h1>${data ? 'Sin partidas de ARAM: Caos' : 'Todavía no hay datos'}</h1>
    <p>${data
      ? 'La sincronización corrió pero no encontró partidas de ARAM: Caos para los jugadores configurados.'
      : 'Abre el cliente de League, inicia sesión y ejecuta la sincronización:'}</p>
    <pre>npm run sync</pre>
    <p class="muted">Los jugadores se editan en <code>config/players.json</code>.</p>
  </section>`;
}
