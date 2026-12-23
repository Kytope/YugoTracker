// Recalcula los estilos de juego (src/stats/style-model.json) con todas las partidas guardadas.
//
//   npm run train:styles
//
// k-means con 5 grupos sobre los rasgos de stats/style.ts. Conviene repetirlo cada varios meses.

import { readFileSync, writeFileSync } from 'node:fs';
import type { MatchData } from '../src/shared/types';
import { distance, styleFeatures, type StyleKey } from '../src/stats/style';

const K = 5;
const data = JSON.parse(readFileSync('public/data/matches.json', 'utf8')) as MatchData;
const rows = data.matches.filter((m) => !m.remake).flatMap((m) => styleFeatures(m.participants));
const avg = (list: number[][], j: number) => list.reduce((s, r) => s + r[j], 0) / list.length;
const mean = rows[0].map((_, j) => avg(rows, j));
const sd = rows[0].map((_, j) => Math.sqrt(rows.reduce((s, r) => s + (r[j] - mean[j]) ** 2, 0) / rows.length));
const Z = rows.map((r) => r.map((v, j) => (v - mean[j]) / sd[j]));

// Azar con semilla: mismo resultado con los mismos datos.
let seed = 7;
const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const nearest = (x: number[], centers: number[][]) => centers.reduce((b, c, i) => (distance(x, c) < distance(x, centers[b]) ? i : b), 0);

function kmeans(): { centers: number[][]; error: number } {
  // k-means++: centros iniciales alejados entre sí.
  let centers = [Z[Math.floor(random() * Z.length)]];
  while (centers.length < K) {
    const w = Z.map((x) => Math.min(...centers.map((c) => distance(x, c))));
    let u = random() * w.reduce((a, b) => a + b, 0), i = 0;
    while (i < w.length - 1 && (u -= w[i]) > 0) i++;
    centers.push(Z[i]);
  }
  for (let it = 0; it < 80; it++) {
    const label = Z.map((x) => nearest(x, centers));
    centers = centers.map((c, i) => {
      const group = Z.filter((_, n) => label[n] === i);
      return group.length ? c.map((_, j) => avg(group, j)) : c;
    });
  }
  return { centers, error: Z.reduce((s, x) => s + distance(x, centers[nearest(x, centers)]), 0) };
}
const best = Array.from({ length: 15 }, kmeans).reduce((a, b) => (b.error < a.error ? b : a));

// Nombre de cada grupo según su rasgo más marcado. Columnas: daño, aguante, curación, control, kills.
const left = [...best.centers];
const take = (score: (c: number[]) => number) => left.splice(left.indexOf(left.reduce((a, b) => (score(b) > score(a) ? b : a))), 1)[0];
const centers: Record<StyleKey, number[]> = {
  support: take((c) => -c[0]),
  carry: take((c) => -c[3]),
  tank: take((c) => c[1] - c[4]),
  fighter: take((c) => c[1]),
  ranged: left[0],
};
const round = (v: number[]) => v.map((x) => Math.round(x * 1000) / 1000);
const out = { games: rows.length / 10, mean: round(mean), sd: round(sd), centers: Object.fromEntries(Object.entries(centers).map(([k, c]) => [k, round(c)])) };
writeFileSync('src/stats/style-model.json', JSON.stringify(out, null, 2) + '\n');
console.log(out);
