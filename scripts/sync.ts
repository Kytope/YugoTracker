// Descarga las partidas de ARAM: Caos (queueId 2400) de cada amigo desde el cliente de League
// abierto en este PC y las guarda en public/data/matches.json. Es incremental.
//
// Se usa la API local del cliente (LCU) porque Riot no expone ARAM: Caos en su API pública.
//
//   npm run sync               sincroniza (avisa con error si el cliente está cerrado)
//   npm run sync -- --auto     modo tarea programada: cliente cerrado no es error
//   npm run sync -- --full     no corta en la primera partida ya conocida
//   npm run sync -- --backfill completa el archivo local de todas las partidas antiguas de una vez
//
// Además guarda en archive/ (solo en este PC, no se sube) la partida completa y su línea de tiempo.

import { execSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import https from 'node:https';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { cleanName, RARITIES, type AugmentFile } from '../src/shared/augments';
import type { MatchData, PlayerInfo, PlayersConfig } from '../src/shared/types';
import { compact, compactTimeline, matchId, type LcuGame, type LcuTimeline } from './lib/lcu';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PLAYERS_FILE = path.join(ROOT, 'config', 'players.json');
const DATA_FILE = path.join(ROOT, 'public', 'data', 'matches.json');
const AUG_FILE = path.join(ROOT, 'public', 'data', 'augments.json');
const AUG_DIR = path.join(ROOT, 'public', 'augments');
const CDRAGON_AUGMENTS = 'https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/es_mx/v1/cherry-augments.json';

const QUEUE_ID = Number(process.env.QUEUE_ID || 2400); // 2400 = ARAM: Caos (Mayhem)
const MAX_MATCHES = Number(process.env.MAX_MATCHES_PER_PLAYER || 300);
const PAGE = 20;
const FULL = process.argv.includes('--full');
const AUTO = process.argv.includes('--auto');
const BACKFILL = process.argv.includes('--backfill');
/** Partidas antiguas que se archivan por pasada, para que la tarea programada siga siendo corta. */
const ARCHIVE_PER_RUN = BACKFILL ? Infinity : 40;
const ARCHIVE_DIR = path.join(ROOT, 'archive');
const LOCK_FILE = path.join(ROOT, 'logs', 'sync.lock');

// ---------- Formato del cliente (la partida y la línea de tiempo están en lib/lcu.ts) ----------

interface LcuHistory {
  games?: { games?: Pick<LcuGame, 'gameId' | 'queueId'>[] };
}

// ---------- Cliente de League ----------

interface Client {
  port: string;
  password: string;
}

function findClient(): Client | null {
  const dirs = [process.env.LEAGUE_DIR, 'C:/Riot Games/League of Legends', 'D:/Riot Games/League of Legends'].filter(Boolean) as string[];
  for (const dir of dirs) {
    const file = path.join(dir, 'lockfile');
    if (existsSync(file)) {
      const [, , port, password] = readFileSync(file, 'utf8').split(':');
      return { port, password };
    }
  }
  // Instalación en otra ruta: se saca el puerto y la clave de la línea de comandos del proceso.
  try {
    const cmd = execSync(
      `powershell -NoProfile -Command "(Get-CimInstance Win32_Process -Filter \\"Name='LeagueClientUx.exe'\\").CommandLine"`,
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    );
    const port = cmd.match(/--app-port=(\d+)/)?.[1];
    const password = cmd.match(/--remoting-auth-token=([\w-]+)/)?.[1];
    return port && password ? { port, password } : null;
  } catch {
    return null;
  }
}

const lcu = findClient();
if (!lcu) {
  if (AUTO) {
    console.log('Cliente cerrado, nada que sincronizar.');
    process.exit(0);
  }
  console.error('No encontré el cliente de League abierto. Ábrelo, inicia sesión y vuelve a intentar.');
  console.error('Si está instalado en otra carpeta, indícala con LEAGUE_DIR="X:/ruta/League of Legends".');
  process.exit(1);
}
const client = lcu;

// El cliente usa un certificado autofirmado y solo escucha en 127.0.0.1.
const agent = new https.Agent({ rejectUnauthorized: false });
const auth = 'Basic ' + Buffer.from(`riot:${client.password}`).toString('base64');

/** Pide una ruta al cliente; reintenta errores temporales. null si no existe (404). */
function request(pathname: string, attempt = 0): Promise<Buffer | null> {
  return new Promise((resolve, reject) => {
    const req = https.get({ host: '127.0.0.1', port: client.port, path: pathname, agent, headers: { Authorization: auth } }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => {
        const status = res.statusCode ?? 0;
        const body = Buffer.concat(chunks);
        if (status === 404) return resolve(null);
        // El historial a veces responde 400 RPC_ERROR por una falla pasajera del servidor de Riot.
        if (status >= 500 || status === 429 || (status === 400 && body.includes('RPC_ERROR'))) {
          if (attempt >= 4) return reject(new Error(`${status} en ${pathname}`));
          setTimeout(() => request(pathname, attempt + 1).then(resolve, reject), 1500 * (attempt + 1));
          return;
        }
        if (status >= 400) return reject(new Error(`${status} en ${pathname}: ${body.toString('utf8', 0, 200)}`));
        resolve(body);
      });
    });
    req.on('error', (e: NodeJS.ErrnoException) => reject(new ClientDownError(`No pude conectar con el cliente (${e.code ?? e.message}). ¿Sigue abierto?`)));
  });
}

async function get<T>(pathname: string): Promise<T | null> {
  const body = await request(pathname);
  if (!body) return null;
  try {
    return JSON.parse(body.toString('utf8')) as T;
  } catch {
    throw new Error(`Respuesta inválida en ${pathname}`);
  }
}

// ---------- Una sola sincronización a la vez ----------

class ClientDownError extends Error {}

// La tarea programada y una corrida a mano escribirían el mismo archivo y se perderían datos.
await mkdir(path.dirname(LOCK_FILE), { recursive: true });
if (!(await takeLock())) {
  console.log('Ya hay otra sincronización en curso.');
  process.exit(0);
}
process.on('exit', () => rmSync(LOCK_FILE, { force: true }));

async function takeLock(): Promise<boolean> {
  for (let i = 0; i < 2; i++) {
    try {
      await writeFile(LOCK_FILE, String(process.pid), { flag: 'wx' });
      return true;
    } catch {
      const pid = Number(await readFile(LOCK_FILE, 'utf8').catch(() => '0'));
      if (isRunning(pid)) return false;
      await rm(LOCK_FILE, { force: true }); // quedó de una corrida interrumpida
    }
  }
  return false;
}

function isRunning(pid: number): boolean {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

// ---------- Sincronización ----------

const config = JSON.parse(await readFile(PLAYERS_FILE, 'utf8')) as PlayersConfig;
const data: MatchData = existsSync(DATA_FILE)
  ? (JSON.parse(await readFile(DATA_FILE, 'utf8')) as MatchData)
  : { updatedAt: null, players: [], matches: [] };

const known = new Set(data.matches.map((m) => m.id));
let changed = false;
const players: PlayerInfo[] = [];

try {
  for (const entry of config.players) {
    const { riotId, alias } = typeof entry === 'string' ? { riotId: entry, alias: undefined } : entry;
    const [gameName, tagLine] = riotId.split('#');
    if (!gameName || !tagLine) {
      console.warn(`⚠ "${riotId}" no tiene formato Nombre#TAG, lo salto.`);
      continue;
    }
    const previous = data.players.find((p) => p.riotId === riotId);
    const acc = await get<{ puuid: string; gameName?: string; tagLine?: string }>(
      `/lol-summoner/v1/alias/lookup?gameName=${encodeURIComponent(gameName)}&tagLine=${encodeURIComponent(tagLine)}`,
    ).catch(skipUnlessClientDown(riotId));
    if (acc?.puuid) {
      players.push({ puuid: acc.puuid, riotId, gameName: acc.gameName || gameName, tagLine: acc.tagLine || tagLine, alias: alias || gameName });
    } else if (previous) {
      // Ya lo conocíamos: se mantiene, para que no desaparezca de la página por una falla pasajera.
      players.push({ ...previous, alias: alias || previous.alias });
    } else {
      console.log(`⚠ No encontré la cuenta ${riotId}, la salto.`);
    }
  }
  if (JSON.stringify(players) !== JSON.stringify(data.players)) changed = true;

  const newIds = new Set<number>();
  for (const p of players) {
    // Si falla el historial de una persona, se sigue con las demás: sus partidas entran en la próxima pasada.
    const ids = await fetchGameIds(p.puuid).catch(skipUnlessClientDown(p.riotId));
    if (!ids) continue;
    const fresh = ids.filter((id) => !known.has(matchId(id)));
    fresh.forEach((id) => newIds.add(id));
    console.log(`${p.riotId}: ${ids.length} partidas de Caos revisadas, ${fresh.length} nuevas`);
  }

  let i = 0;
  for (const id of newIds) {
    i++;
    const game = await get<LcuGame>(`/lol-match-history/v1/games/${id}`).catch(skipUnlessClientDown(`partida ${id}`));
    if (!game?.participants?.length) continue;
    data.matches.push(compact(game));
    known.add(matchId(id));
    changed = true;
    if (i % 10 === 0 || i === newIds.size) console.log(`  descargadas ${i}/${newIds.size}`);
  }
  await archiveMatches();
} catch (e) {
  console.error(`✖ ${(e as Error).message}`);
  process.exitCode = 1;
} finally {
  if (players.length) data.players = players;
  if (changed) {
    data.updatedAt = Date.now();
    await save();
    console.log(`✔ Guardadas ${data.matches.length} partidas en total.`);
  } else {
    console.log('Sin cambios.');
  }
}

await syncAugments().catch((e: Error) => console.log(`⚠ Aumentos: ${e.message}`));

/** Deja pasar la falla de un solo elemento (avisando); si el cliente se cerró, corta todo. */
function skipUnlessClientDown(what: string) {
  return (e: Error): null => {
    if (e instanceof ClientDownError) throw e;
    console.log(`⚠ ${what}: ${e.message.split('\n')[0].slice(0, 160)}`);
    return null;
  };
}

// ---------- Archivo local ----------

interface Archived {
  game: LcuGame;
  timeline: LcuTimeline | null;
}

function archiveFile(id: string): string {
  return path.join(ARCHIVE_DIR, `${id}.json.gz`);
}

/**
 * Guarda en archive/<id>.json.gz la partida completa y su línea de tiempo (~11 KB cada una) y agrega el
 * resumen por minuto a matches.json. Primero las más nuevas; las antiguas de a poco en cada pasada.
 */
async function archiveMatches(): Promise<void> {
  await mkdir(ARCHIVE_DIR, { recursive: true });
  const pending = data.matches
    .filter((m) => !m.remake && (!m.timeline || !existsSync(archiveFile(m.id))))
    .sort((a, b) => b.start - a.start)
    .slice(0, ARCHIVE_PER_RUN);
  if (!pending.length) return;
  let done = 0, stored = 0;
  const work = async () => {
    for (let m = pending.shift(); m; m = pending.shift()) {
      const saved = await archived(m.id);
      const timeline = saved && compactTimeline(saved.timeline, saved.game);
      if (timeline) {
        m.timeline = timeline;
        changed = true;
        stored++;
      }
      if (++done % 50 === 0) console.log(`  archivadas ${done}`);
    }
  };
  // De a 3: rápido sin bombardear el servicio de historial.
  await Promise.all([work(), work(), work()]);
  console.log(`✔ Archivo local: ${stored} partidas con línea de tiempo.`);
}

/** La partida desde archive/ o, si no está, desde el cliente (y la guarda). */
async function archived(id: string): Promise<Archived | null> {
  const file = archiveFile(id);
  if (existsSync(file)) return JSON.parse(gunzipSync(await readFile(file)).toString('utf8')) as Archived;
  const gameId = id.split('_')[1];
  const game = await get<LcuGame>(`/lol-match-history/v1/games/${gameId}`).catch(skipUnlessClientDown(`archivo ${id}`));
  if (!game?.participants?.length) return null;
  const timeline = await get<LcuTimeline>(`/lol-match-history/v1/game-timelines/${gameId}`).catch(skipUnlessClientDown(`línea de tiempo ${id}`));
  // Sin línea de tiempo no se guarda todavía: se vuelve a intentar en la próxima pasada.
  if (!timeline?.frames?.length) return null;
  const saved: Archived = { game, timeline };
  await writeAtomic(file, gzipSync(JSON.stringify(saved)));
  return saved;
}

/** Escribe a un temporal y lo renombra: un corte a la mitad no deja el archivo roto. */
async function writeAtomic(file: string, body: string | Buffer): Promise<void> {
  await writeFile(`${file}.tmp`, body);
  await rename(`${file}.tmp`, file);
}

// El historial del cliente trae todas las colas mezcladas: se pagina y se filtra por QUEUE_ID.
// Ojo: hoy el cliente ignora la paginación y solo devuelve las ~20 partidas más recientes,
// por eso conviene sincronizar seguido. El corte por página repetida evita pedir lo mismo.
async function fetchGameIds(puuid: string): Promise<number[]> {
  const seen = new Set<number>();
  const ids: number[] = [];
  for (let beg = 0; beg < MAX_MATCHES * 3; beg += PAGE) {
    const res = await get<LcuHistory>(`/lol-match-history/v1/products/lol/${puuid}/matches?begIndex=${beg}&endIndex=${beg + PAGE - 1}`);
    const games = (res?.games?.games ?? []).filter((g) => !seen.has(g.gameId));
    if (!games.length) break;
    games.forEach((g) => seen.add(g.gameId));
    const caos = games.filter((g) => g.queueId === QUEUE_ID).map((g) => g.gameId);
    ids.push(...caos);
    if (games.length < PAGE || ids.length >= MAX_MATCHES) break;
    if (!FULL && caos.some((id) => known.has(matchId(id)))) break;
  }
  return ids.slice(0, MAX_MATCHES);
}

// ---------- Aumentos ----------

interface LcuAugment {
  id: number;
  nameTRA: string;
  augmentNameId: string;
  augmentSmallIconPath?: string;
  rarity: string;
}

/**
 * Guarda el catálogo de los aumentos usados (public/data/augments.json) y sus íconos (public/augments/),
 * para que la página no dependa de CommunityDragon. El catálogo y los íconos salen del cliente; los
 * nombres en español, de CommunityDragon cuando responde (si no, quedan los que ya había o los del cliente).
 */
async function syncAugments(): Promise<void> {
  const used = new Set(data.matches.flatMap((m) => m.participants.flatMap((p) => p.augments)));
  if (!used.size) return;
  const file: AugmentFile = existsSync(AUG_FILE) ? (JSON.parse(await readFile(AUG_FILE, 'utf8')) as AugmentFile) : {};
  const before = JSON.stringify(file);

  const lcu = new Map(((await get<LcuAugment[]>('/lol-game-data/assets/v1/cherry-augments.json')) ?? []).map((a) => [a.id, a]));
  const spanish = [...used].some((id) => !file[id]?.es) ? await spanishNames() : null;

  await mkdir(AUG_DIR, { recursive: true });
  let icons = 0;
  for (const id of used) {
    const a = lcu.get(id);
    const prev = file[id];
    if (!a && !prev) continue;
    const es = spanish?.get(id);
    file[id] = {
      name: es ?? (prev?.es ? prev.name : a ? cleanName(a.nameTRA, a.augmentNameId) : prev!.name),
      rarity: a ? (RARITIES[a.rarity] ?? 'silver') : prev!.rarity,
      es: Boolean(es) || Boolean(prev?.es),
    };
    const icon = path.join(AUG_DIR, `${id}.png`);
    if (!existsSync(icon) && a?.augmentSmallIconPath) {
      const png = await request(a.augmentSmallIconPath).catch(() => null);
      if (png) {
        await writeFile(icon, png);
        icons++;
      }
    }
  }

  const sorted = Object.fromEntries(Object.entries(file).sort(([x], [y]) => Number(x) - Number(y)));
  if (JSON.stringify(sorted) !== before || icons) {
    await writeFile(AUG_FILE, JSON.stringify(sorted, null, 1) + '\n');
    const missing = Object.values(sorted).filter((x) => !x.es).length;
    console.log(`✔ Aumentos: ${Object.keys(sorted).length} en el catálogo, ${icons} íconos nuevos${missing ? `, ${missing} sin nombre en español` : ''}.`);
  }
}

/** Nombres en español desde CommunityDragon; null si no responde (suele caerse). */
async function spanishNames(): Promise<Map<number, string> | null> {
  try {
    const res = await fetch(CDRAGON_AUGMENTS, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) return null;
    const list = (await res.json()) as LcuAugment[];
    return new Map(list.map((a) => [a.id, cleanName(a.nameTRA, a.augmentNameId)]));
  } catch {
    return null;
  }
}

async function save() {
  data.matches.sort((a, b) => b.start - a.start);
  await mkdir(path.dirname(DATA_FILE), { recursive: true });
  // Una partida por línea: diffs legibles en git.
  const body =
    `{"updatedAt":${data.updatedAt},"players":${JSON.stringify(data.players)},"matches":[\n` +
    data.matches.map((m) => JSON.stringify(m)).join(',\n') +
    '\n]}\n';
  await writeAtomic(DATA_FILE, body);
}
