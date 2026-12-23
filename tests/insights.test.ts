import { describe, expect, it } from 'vitest';
import { recordsOf } from '../src/stats/aggregate';
import { comeback } from '../src/stats/comeback';
import { byItem, itemKind } from '../src/stats/items';
import { patchesOf, patchLabel, patchOf } from '../src/stats/patch';
import { trend, versusGroup } from '../src/stats/profile';
import { styleShare, stylesOf } from '../src/stats/style';
import type { ItemInfo } from '../src/types';
import { build, match, participant } from './fixtures';

describe('estilos de juego', () => {
  const team = [
    participant({ who: 'tanque', k: 1, a: 25, dmg: 12000, taken: 90000, mitigated: 90000, heal: 9000, cc: 60 }),
    participant({ who: 'luchador', k: 16, a: 10, dmg: 42000, taken: 60000, mitigated: 40000, heal: 20000, cc: 12 }),
    participant({ who: 'soporte', k: 1, a: 32, dmg: 8000, taken: 16000, mitigated: 8000, heal: 7000, cc: 20 }),
    participant({ who: 'mago', k: 9, a: 18, dmg: 42000, taken: 17000, mitigated: 8000, heal: 1500, cc: 30 }),
    participant({ who: 'carry', k: 22, a: 8, dmg: 52000, taken: 20000, mitigated: 9000, heal: 5000, cc: 1 }),
  ];

  it('reconoce los cinco estilos en un equipo típico', () => {
    expect(stylesOf(team)).toEqual(['tank', 'fighter', 'support', 'ranged', 'carry']);
  });

  it('cada equipo se mide aparte y los estilos suman 100%', () => {
    const rival = team.map((p) => ({ ...p, team: 200 as const, dmg: p.dmg * 3 }));
    expect(stylesOf([...team, ...rival]).slice(5)).toEqual(stylesOf(team));
    const share = styleShare(stylesOf(team).map((style) => ({ p: { style } })));
    expect(Object.values(share).reduce((a, b) => a + b, 0)).toBeCloseTo(1);
  });

  it('una partida sin estadísticas no rompe', () => {
    expect(stylesOf([participant({ who: 'x', k: 0, a: 0, dmg: 0, taken: 0, heal: 0, cc: 0 })])).toHaveLength(1);
  });
});

describe('ítems', () => {
  it('clasifica por lo que son', () => {
    expect(itemKind({ name: 'Poción', tags: ['Consumable'] })).toBe('consumable');
    expect(itemKind({ name: 'Botas', tags: ['Boots'], into: ['3006'], gold: { total: 300 } })).toBe('boots');
    expect(itemKind({ name: 'Espadón', tags: ['Damage'], into: ['3031'], gold: { total: 1300 } })).toBe('part');
    expect(itemKind({ name: 'Filo', tags: ['Damage'], gold: { total: 3500 } })).toBe('full');
  });

  it('cuenta partidas (no copias), winrate y quién, sin consumibles', () => {
    const info = (id: number): ItemInfo => ({ name: String(id), kind: id === 9 ? 'consumable' : 'full' });
    const { matches, friends } = build([
      match([{ who: 'ana', items: [1, 1, 9, 0, 0, 0, 0] }, { who: 'beto', items: [1, 0, 0, 0, 0, 0, 0] }], { blueWins: true }),
      match([{ who: 'ana', items: [1, 2, 0, 0, 0, 0, 0] }], { blueWins: false }),
    ]);
    const list = byItem(recordsOf(matches), info);
    expect(list.map((e) => [e.id, e.n, e.w])).toEqual([[1, 3, 2], [2, 1, 0]]);
    expect(list[0].who.get(friends[0])).toBe(2);
  });
});

describe('remontadas', () => {
  const withGold = (gold: number[], blueWins: boolean) => {
    const m = match([{ who: 'ana' }, { who: 'x', team: 200 }], { blueWins });
    return build([{ ...m, timeline: { gold, kills: gold.map(() => [0, 0]), buildings: [] } }]).matches[0];
  };
  it('es la peor desventaja del que ganó, sea cual sea su equipo', () => {
    expect(comeback(withGold([0, -500, -3000, 1000], true))).toEqual({ gold: 3000, minute: 2 });
    expect(comeback(withGold([0, 2500, -4000], false))).toEqual({ gold: 2500, minute: 1 });
    expect(comeback(withGold([0, 100, 200], true))).toBeNull();
  });
  it('sin línea de tiempo no hay dato', () => {
    expect(comeback(build([match([{ who: 'ana' }])]).matches[0])).toBeNull();
  });
});

describe('parches', () => {
  it('ordena 16.9 antes que 16.10 y muestra el número de Riot', () => {
    const ms = ['16.9.1', '16.10.1', '16.10.2'].map((version) => ({ ...match([{ who: 'ana' }]), version }));
    expect(patchesOf(build(ms).matches)).toEqual([{ patch: '16.10', n: 2 }, { patch: '16.9', n: 1 }]);
    expect(patchLabel(patchOf('16.24.812.1'))).toBe('26.24');
  });
});

describe('perfil', () => {
  it('compara con el promedio de los demás, donde cada amigo pesa igual', () => {
    const many = (who: string, n: number, k: number, d: number) => Array.from({ length: n }, () => match([{ who, k, d }]));
    const { matches, friends } = build([...many('ana', 10, 10, 4), ...many('beto', 30, 4, 8), ...many('cata', 10, 8, 6)]);
    const v = versusGroup(friends[0], matches, friends, { k: { value: (s) => s.avgK }, d: { value: (s) => s.avgD, low: true } })!;
    expect(v.k).toEqual({ value: 10, others: 6, rank: 1, of: 3 });
    expect(v.d).toMatchObject({ others: 7, rank: 1 });
  });

  it('solo marca tendencia si el cambio no se explica por azar', () => {
    const games = (values: number[]) => recordsOf(build(values.map((k, i) => match([{ who: 'ana', k }], { start: 1e6 - i }))).matches);
    const noisy = Array.from({ length: 60 }, (_, i) => (i % 2 ? 4 : 8));
    expect(trend(games(noisy), (r) => r.p.k)?.dir).toBe('flat');
    expect(trend(games(noisy.map((k, i) => (i < 20 ? k + 5 : k))), (r) => r.p.k)?.dir).toBe('up');
    expect(trend(games(noisy.slice(0, 30)), (r) => r.p.k)).toBeNull();
  });
});
