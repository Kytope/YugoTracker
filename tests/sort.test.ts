import { describe, expect, it } from 'vitest';
import { nextSort, sortRows } from '../src/ui/sort';

const rows = [{ name: 'Ñandú', wr: 0.5, n: 4 }, { name: 'Árbol', wr: 0, n: 1 }, { name: 'zorro', wr: 1, n: 2 }, { name: 'Barco', wr: 0, n: 9 }];
const cols = { name: (r: (typeof rows)[number]) => r.name, wr: (r: (typeof rows)[number]) => r.wr };
const names = (key: string, asc: boolean) => sortRows(rows, cols, { key, asc }, (r) => r.n).map((r) => r.name);

describe('orden de tablas', () => {
  it('el segundo clic en la misma columna invierte; otra columna parte de cero', () => {
    const first = nextSort(undefined, 'wr', false);
    expect(first).toEqual({ key: 'wr', asc: false });
    expect(nextSort(first, 'wr', false)).toEqual({ key: 'wr', asc: true });
    expect(nextSort(nextSort(first, 'wr', false), 'wr', false)).toEqual(first);
    expect(nextSort(first, 'name', true)).toEqual({ key: 'name', asc: true });
  });
  it('ordena números en los dos sentidos y desempata siempre por más partidas', () => {
    expect(names('wr', false)).toEqual(['zorro', 'Ñandú', 'Barco', 'Árbol']);
    expect(names('wr', true)).toEqual(['Barco', 'Árbol', 'Ñandú', 'zorro']);
  });
  it('ordena nombres en español, sin importar tildes ni mayúsculas, y no toca la lista original', () => {
    expect(names('name', true)).toEqual(['Árbol', 'Barco', 'Ñandú', 'zorro']);
    expect(names('name', false)).toEqual(['zorro', 'Ñandú', 'Barco', 'Árbol']);
    expect(rows[0].name).toBe('Ñandú');
  });
});
