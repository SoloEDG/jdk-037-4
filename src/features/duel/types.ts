import type { Grid, Piece } from '../../shared/board';
import type { PieceSource } from '../board';

export type PlayerId = 'A' | 'B';
/** 承诺锁定 → 落霜/连锁非法时进入改招 → 全部轮次完成。 */
export type Phase = 'commit' | 'remedy' | 'finished';

/** 可存档/回档的随机源：非法轮预演不会消耗正式随机序列，保证重试结果确定。 */
export interface RestorableSource extends PieceSource {
  snapshot(): { state: number; sequence: number };
  restore(save: { state: number; sequence: number }): void;
}

/** 双盘盘面：在标准棋盘上额外记录每列的存量防护（上一轮留下、可预先拦截的部分）。 */
export interface DuelGrid extends Grid {
  /** shields[x] = 第 x 列当前可用的存量防护数。 */
  shields: number[];
}

/** 上一轮排着队、本轮要投放的霜块；来路必须可追溯。 */
export interface QueuedFrost {
  id: number;
  from: PlayerId;
  column: number;
  queuedRound: number;
}

/** 结算流水里的每一行，资金与霜块去向都看得见。 */
export interface LedgerLine {
  id: string;
  round: number;
  stage: 'old' | 'new';
  kind: 'oldShield' | 'place' | 'requeue' | 'newShield' | 'gold';
  player: PlayerId;
  text: string;
  amount?: number;
}

export interface PlayerRuntime {
  id: PlayerId;
  grid: DuelGrid;
  gold: number;
  score: number;
  bestChain: number;
  /** 上一轮排着的霜块，按来路顺序投放。 */
  queue: QueuedFrost[];
  ledger: LedgerLine[];
}

export interface DuelMatch {
  round: number;
  maxRounds: number;
  phase: Phase;
  seed: number;
  players: Record<PlayerId, PlayerRuntime>;
  blockSeq: number;
  lineSeq: number;
  winner: PlayerId | 'draw' | null;
}

/** 玩家在同一轮里的一次承诺：一次交换 + 一个预先防护列，然后锁定。 */
export interface Commitment {
  player: PlayerId;
  from: number;
  to: number;
  guard: number;
}

export interface Violation {
  code: 'guard' | 'swap' | 'sealed';
  text: string;
}

export interface LegalityReport {
  player: PlayerId;
  legal: boolean;
  violations: Violation[];
  preview: number[] | null;
}

export interface Resolution {
  aborted: boolean;
  reports: Record<PlayerId, LegalityReport>;
  /** 结算后两名玩家的完整运行时快照（盘面、队列、资金、流水都以它为准）。 */
  players: Record<PlayerId, PlayerRuntime>;
  events: DuelEvent[];
  round: number;
  phase: Phase;
  winner: PlayerId | 'draw' | null;
  roundAdvanced: boolean;
  blockSeq: number;
  lineSeq: number;
}

export type DuelEvent =
  | { type: 'swap'; player: PlayerId; from: number; to: number }
  | { type: 'oldFrost'; player: PlayerId; blockId: number; column: number; from: PlayerId; outcome: 'blocked' | 'placed' | 'requeued'; cell?: number }
  | { type: 'remedy'; player: PlayerId; violations: Violation[] }
  | { type: 'wave'; player: PlayerId; depth: number; cleared: number[]; armorHits: number[]; created: { index: number; special: NonNullable<Piece['special']> }[] }
  | { type: 'produce'; player: PlayerId; gold: number; shields: number; frost: number }
  | { type: 'newShield'; player: PlayerId; column: number; amount: number }
  | { type: 'finish'; winner: PlayerId | 'draw' | null };
