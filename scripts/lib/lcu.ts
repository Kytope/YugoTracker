// Formato del cliente de League (solo los campos que usamos) y su conversión al formato de la página.
// Sin red ni disco: se prueba en tests/lcu.test.ts.

import type { Match, MatchTimeline, Participant, TeamId } from '../../src/shared/types';

export interface LcuPlayer {
  puuid: string;
  gameName?: string;
  summonerName?: string;
  tagLine?: string;
  profileIcon?: number;
}

export interface LcuStats {
  win: boolean;
  kills: number;
  deaths: number;
  assists: number;
  champLevel: number;
  totalDamageDealtToChampions: number;
  totalDamageTaken: number;
  totalHeal: number;
  damageSelfMitigated: number;
  goldEarned: number;
  totalMinionsKilled: number;
  neutralMinionsKilled: number;
  timeCCingOthers: number;
  doubleKills: number;
  tripleKills: number;
  quadraKills: number;
  pentaKills: number;
  gameEndedInEarlySurrender: boolean;
  [key: `item${number}` | `playerAugment${number}`]: number;
}

export interface LcuGame {
  gameId: number;
  gameCreation: number;
  gameDuration: number;
  gameVersion: string;
  gameMode: string;
  queueId: number;
  endOfGameResult: string;
  participantIdentities: { participantId: number; player: LcuPlayer }[];
  participants: { participantId: number; championId: number; teamId: TeamId; spell1Id: number; spell2Id: number; stats: LcuStats }[];
}

export interface LcuEvent {
  type: string;
  timestamp: number;
  killerId: number;
  victimId: number;
  /** En BUILDING_KILL, el equipo dueño de la estructura destruida. */
  teamId: number;
  buildingType: string;
}

export interface LcuTimeline {
  frames: { timestamp: number; events: LcuEvent[]; participantFrames: Record<string, { participantId: number; totalGold: number }> }[];
}

export const matchId = (gameId: number): string => `LA2_${gameId}`;

export function compact(g: LcuGame): Match {
  const who = new Map(g.participantIdentities.map((x) => [x.participantId, x.player]));
  return {
    id: matchId(g.gameId),
    start: g.gameCreation,
    duration: g.gameDuration,
    version: g.gameVersion,
    queue: g.queueId,
    mode: g.gameMode,
    remake: g.endOfGameResult !== 'GameComplete' || g.participants.some((p) => p.stats.gameEndedInEarlySurrender),
    participants: g.participants.map(({ participantId, championId, teamId, spell1Id, spell2Id, stats: s }): Participant => {
      const pl = who.get(participantId);
      return {
        puuid: pl?.puuid ?? '',
        name: pl?.gameName || pl?.summonerName || '',
        tag: pl?.tagLine || '',
        icon: pl?.profileIcon,
        champ: String(championId),
        champId: championId,
        level: s.champLevel,
        team: teamId,
        win: s.win,
        k: s.kills,
        d: s.deaths,
        a: s.assists,
        dmg: s.totalDamageDealtToChampions,
        taken: s.totalDamageTaken,
        heal: s.totalHeal,
        mitigated: s.damageSelfMitigated,
        gold: s.goldEarned,
        cs: (s.totalMinionsKilled || 0) + (s.neutralMinionsKilled || 0),
        cc: s.timeCCingOthers,
        doubles: s.doubleKills,
        triples: s.tripleKills,
        quadras: s.quadraKills,
        pentas: s.pentaKills,
        items: [0, 1, 2, 3, 4, 5, 6].map((n) => s[`item${n}`]),
        spells: [spell1Id, spell2Id],
        augments: [1, 2, 3, 4, 5, 6].map((n) => s[`playerAugment${n}`]).filter(Boolean),
      };
    }),
  };
}

/**
 * Resumen por minuto de la línea de tiempo: ventaja de oro del equipo 100 (negativa si va ganando el
 * 200), kills acumuladas de cada equipo y torres/inhibidores destruidos. null si vino vacía.
 * El cliente no entrega compras de ítems en este modo.
 */
export function compactTimeline(t: LcuTimeline | null, g: LcuGame): MatchTimeline | null {
  if (!t?.frames?.length) return null;
  const team = new Map(g.participants.map((p) => [p.participantId, p.teamId]));
  const events = t.frames.flatMap((f) => f.events ?? []);
  const kills = events.filter((e) => e.type === 'CHAMPION_KILL' && team.has(e.victimId));
  // La kill se le cuenta al equipo rival de la víctima: así entran también las ejecuciones por torre.
  const killsOf = (id: TeamId, until: number) => kills.filter((e) => team.get(e.victimId) !== id && e.timestamp <= until).length;
  return {
    gold: t.frames.map((f) =>
      Object.values(f.participantFrames).reduce((n, p) => n + (team.get(p.participantId) === 100 ? p.totalGold : -p.totalGold), 0)),
    kills: t.frames.map((f) => [killsOf(100, f.timestamp), killsOf(200, f.timestamp)]),
    buildings: events
      .filter((e) => e.type === 'BUILDING_KILL')
      .map((e) => [Math.round(e.timestamp / 1000), e.teamId === 100 ? 200 : 100, e.buildingType === 'INHIBITOR_BUILDING' ? 'i' : 't']),
  };
}
