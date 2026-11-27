import { COLORS, type Color, type Piece } from '../../shared/board';
import type { RestorableSource } from './types';

/** 可回档的随机源：非法轮预演消耗的随机数可全部退还，重试结果确定。 */
export function makeRestorableSource(seed: number): RestorableSource {
  let state = seed >>> 0;
  let sequence = 0;

  return {
    color() {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return COLORS[Math.floor((state / 4294967296) * COLORS.length)];
    },
    piece(color: Color): Piece {
      return { id: ++sequence, color };
    },
    snapshot() {
      return { state, sequence };
    },
    restore(save) {
      state = save.state;
      sequence = save.sequence;
    },
  };
}
