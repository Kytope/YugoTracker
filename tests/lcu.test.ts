import { describe, expect, it } from 'vitest';
import { compactTimeline, type LcuGame, type LcuTimeline } from '../scripts/lib/lcu';

const game = { participants: [{ participantId: 1, teamId: 100 }, { participantId: 6, teamId: 200 }] } as unknown as LcuGame;
const gold = (a: number, b: number) => ({ 1: { participantId: 1, totalGold: a }, 6: { participantId: 6, totalGold: b } });
const ev = (type: string, timestamp: number, rest = {}) => ({ type, timestamp, killerId: 0, victimId: 0, teamId: 0, buildingType: '', ...rest });

describe('compactTimeline', () => {
  it('resume oro, kills acumuladas y estructuras por minuto', () => {
    const t: LcuTimeline = {
      frames: [
        { timestamp: 0, participantFrames: gold(500, 500), events: [] },
        { timestamp: 60000, participantFrames: gold(900, 1400), events: [ev('CHAMPION_KILL', 30000, { killerId: 6, victimId: 1 })] },
        { timestamp: 90000, participantFrames: gold(2000, 1500), events: [
          ev('CHAMPION_KILL', 70000, { killerId: 1, victimId: 6 }),
          ev('CHAMPION_KILL', 80000, { killerId: 0, victimId: 6 }), // ejecutado por torre: cuenta para el rival
          ev('BUILDING_KILL', 85000, { killerId: 1, teamId: 200, buildingType: 'TOWER_BUILDING' }),
          ev('BUILDING_KILL', 88000, { killerId: 1, teamId: 200, buildingType: 'INHIBITOR_BUILDING' }),
        ] },
      ],
    };
    expect(compactTimeline(t, game)).toEqual({ gold: [0, -500, 500], kills: [[0, 0], [0, 1], [2, 1]], buildings: [[85, 100, 't'], [88, 100, 'i']] });
  });
  it('sin datos devuelve null', () => {
    expect(compactTimeline(null, game)).toBeNull();
    expect(compactTimeline({ frames: [] }, game)).toBeNull();
  });
});
