import { CELL_COUNT, SIZE, cellIndex, type Grid } from '../../shared/board';
import { replacePieces } from '../board';
import { makeRestorableSource } from './rng';
import type { DuelGrid, RestorableSource } from './types';

/** 用与单机模式相同的开局算法开一块带防护列的新盘（不含初始霜层）。 */
export function openDuelGrid(seed: number): { grid: DuelGrid; source: RestorableSource } {
  const source = makeRestorableSource(seed);
  const base: Grid = replacePieces(source, Array<number>(CELL_COUNT).fill(0));
  return {
    grid: { ...base, shields: Array<number>(SIZE).fill(0) },
    source,
  };
}

const columnCells = (x: number) => Array.from({ length: SIZE }, (_, y) => cellIndex(x, y));

export const columnOf = (index: number) => index % SIZE;

/** 该列最顶部（y 最小）的空位索引；满列返回 null。 */
export function topFreeCell(grid: DuelGrid, x: number): number | null {
  for (const index of columnCells(x)) {
    if (grid.armor[index] === 0) return index;
  }
  return null;
}

/** 列是否已被霜块占满。 */
export const isColumnFull = (grid: DuelGrid, x: number) => topFreeCell(grid, x) === null;
