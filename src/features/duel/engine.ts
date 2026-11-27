import { CELL_COUNT, SIZE, adjacent, position } from '../../shared/board';
import { playTurn } from '../swap';
import { isColumnFull, openDuelGrid, topFreeCell } from './grid';
import type {
  Commitment, DuelEvent, DuelMatch, LedgerLine,
  LegalityReport, PlayerId, PlayerRuntime, QueuedFrost, Resolution, RestorableSource, Violation,
} from './types';

export const DUEL_ROUNDS = 6;
const PLAYERS: PlayerId[] = ['A', 'B'];
const opponent = (id: PlayerId): PlayerId => (id === 'A' ? 'B' : 'A');

export interface StartedMatch {
  match: DuelMatch;
  sources: Record<PlayerId, RestorableSource>;
}

/** 开局：两名玩家各开一块互不相同的盘，各持独立随机源。 */
export function startMatch(seed: number, maxRounds = DUEL_ROUNDS): StartedMatch {
  const sources = {} as Record<PlayerId, RestorableSource>;
  const players = {} as Record<PlayerId, PlayerRuntime>;
  PLAYERS.forEach((id, i) => {
    const { grid, source } = openDuelGrid((seed ^ Math.imul(0x9e3779b9, i + 1)) >>> 0);
    sources[id] = source;
    players[id] = { id, grid, gold: 0, score: 0, bestChain: 0, queue: [], ledger: [] };
  });
  return {
    match: { round: 1, maxRounds, phase: 'commit', seed, players, blockSeq: 0, lineSeq: 0, winner: null },
    sources,
  };
}

function line(match: DuelMatch, player: PlayerId, stage: LedgerLine['stage'], kind: LedgerLine['kind'], text: string, amount?: number): LedgerLine {
  return { id: `L${++match.lineSeq}`, round: match.round, stage, kind, player, text, amount };
}

function block(match: DuelMatch, from: PlayerId, column: number): QueuedFrost {
  return { id: ++match.blockSeq, from, column, queuedRound: match.round };
}

/** 针对当前盘面的合法性预览（落霜前的即时反馈，结算时还会按落霜后盘面复核）。 */
export function previewCommitment(grid: PlayerRuntime['grid'], c: Omit<Commitment, 'player'>): Violation[] {
  return checkSwap(grid, c);
}

function checkSwap(grid: PlayerRuntime['grid'], c: Omit<Commitment, 'player'>): Violation[] {
  const violations: Violation[] = [];
  if (c.guard < 0 || c.guard >= SIZE) {
    violations.push({ code: 'guard', text: `防护列 ${c.guard + 1} 不存在，必须在 1–${SIZE} 列之间` });
  }
  const { from, to } = c;
  if (from < 0 || from >= CELL_COUNT || to < 0 || to >= CELL_COUNT || !adjacent(from, to)) {
    violations.push({ code: 'swap', text: '交换必须发生在上下左右相邻的两个晶石之间' });
    return violations;
  }
  if (!grid.pieces[from] || !grid.pieces[to]) {
    violations.push({ code: 'swap', text: '交换的两个格子都必须有晶石' });
  }
  for (const index of [from, to].filter(i => grid.armor[i] > 0)) {
    const { x, y } = position(index);
    violations.push({ code: 'sealed', text: `第 ${y + 1} 行第 ${x + 1} 列已被霜块封冻，无法参与交换` });
  }
  return violations;
}

/** 第一阶段：上轮排队霜块按来路顺序投放；只有已承诺防护列能用存量防护拦截。 */
function landOldFrost(match: DuelMatch, commitments: Record<PlayerId, Commitment>, events: DuelEvent[]): void {
  for (const id of PLAYERS) {
    const rt = match.players[id];
    const guard = commitments[id].guard;
    const remaining: QueuedFrost[] = [];
    for (const frost of rt.queue) {
      if (frost.column === guard && rt.grid.shields[guard] > 0) {
        rt.grid.shields[guard] -= 1;
        rt.ledger.push(line(match, id, 'old', 'oldShield', `存量防护拦截来自 ${frost.from} 的霜块（第 ${guard + 1} 列）`, -1));
        events.push({ type: 'oldFrost', player: id, blockId: frost.id, column: frost.column, from: frost.from, outcome: 'blocked' });
      } else if (isColumnFull(rt.grid, frost.column)) {
        remaining.push(frost);
        rt.ledger.push(line(match, id, 'old', 'requeue', `来自 ${frost.from} 的霜块遇上满列（第 ${frost.column + 1} 列），保留来路排入下轮`));
        events.push({ type: 'oldFrost', player: id, blockId: frost.id, column: frost.column, from: frost.from, outcome: 'requeued' });
      } else {
        const cell = topFreeCell(rt.grid, frost.column)!;
        rt.grid.armor[cell] += 1;
        rt.ledger.push(line(match, id, 'old', 'place', `来自 ${frost.from} 的霜块落入第 ${frost.column + 1} 列`, 1));
        events.push({ type: 'oldFrost', player: id, blockId: frost.id, column: frost.column, from: frost.from, outcome: 'placed', cell });
      }
    }
    rt.queue = remaining;
  }
}

function remedy(match: DuelMatch, reports: Record<PlayerId, LegalityReport>, events: DuelEvent[]): Resolution {
  match.phase = 'remedy';
  return {
    aborted: true,
    reports,
    players: { A: structuredClone(match.players.A), B: structuredClone(match.players.B) },
    events,
    round: match.round,
    phase: 'remedy',
    winner: null,
    roundAdvanced: false,
    blockSeq: match.blockSeq,
    lineSeq: match.lineSeq,
  };
}

/** 结算一轮：固定按 A→B 顺序处理，双方锁定先后不影响结果。 */
export function resolveRound(
  matchIn: DuelMatch,
  sources: Record<PlayerId, RestorableSource>,
  commitmentsIn: Record<PlayerId, Commitment>,
): Resolution {
  const match: DuelMatch = structuredClone(matchIn);
  const commitments = commitmentsIn;
  const events: DuelEvent[] = [];
  const reports = {} as Record<PlayerId, LegalityReport>;
  const rngSave = { A: sources.A.snapshot(), B: sources.B.snapshot() };

  // 1) 上轮排队霜块先投放（旧防护即时核销，不可再被消费）。
  landOldFrost(match, commitments, events);

  // 2) 在落霜后的真实盘面上复核双方交换的合法性，反馈详略一致。
  let structuralAbort = false;
  for (const id of PLAYERS) {
    const violations = checkSwap(match.players[id].grid, commitments[id]);
    reports[id] = {
      player: id,
      legal: violations.length === 0,
      violations,
      preview: violations.length === 0 ? [commitments[id].from, commitments[id].to] : null,
    };
    if (violations.length) {
      structuralAbort = true;
      events.push({ type: 'remedy', player: id, violations });
    }
  }
  if (structuralAbort) {
    sources.A.restore(rngSave.A);
    sources.B.restore(rngSave.B);
    return remedy(match, reports, events);
  }

  // 3) 先预演双方交换：任一无法形成消除则整轮回退到落霜后状态，双方各自改招。
  // 预演只用于判定合法性，必须退还随机数；否则正式执行时补盘晶石会与被校验的盘面不一致。
  const turns = {} as Record<PlayerId, ReturnType<typeof playTurn>>;
  let chainAbort = false;
  const preDryRun = { A: sources.A.snapshot(), B: sources.B.snapshot() };
  for (const id of PLAYERS) {
    const rt = match.players[id];
    const c = commitments[id];
    const turn = playTurn(rt.grid, c.from, c.to, sources[id]);
    turns[id] = turn;
    if (!turn.legal) {
      const violations: Violation[] = [{ code: 'swap', text: '旧霜块改变盘面后，这次交换已无法形成消除，请改招' }];
      reports[id] = { player: id, legal: false, violations, preview: null };
      chainAbort = true;
      events.push({ type: 'remedy', player: id, violations });
    }
  }
  if (chainAbort) {
    sources.A.restore(rngSave.A);
    sources.B.restore(rngSave.B);
    for (const id of PLAYERS) {
      reports[id] ??= { player: id, legal: true, violations: [], preview: null };
    }
    return remedy(match, reports, events);
  }
  // 预演通过：把随机源退回到预演前，再用同一条序列正式执行，保证“被校验的盘面 == 实际落盘”。
  sources.A.restore(preDryRun.A);
  sources.B.restore(preDryRun.B);
  for (const id of PLAYERS) {
    const c = commitments[id];
    turns[id] = playTurn(match.players[id].grid, c.from, c.to, sources[id]);
  }

  // 双方交换都合法，才真正把连锁与资金入账（本轮产出在此之前不可预支）。
  const produced = {} as Record<PlayerId, { shields: number; frost: number }>;
  for (const id of PLAYERS) {
    const rt = match.players[id];
    const c = commitments[id];
    const turn = turns[id];
    if (!turn.legal) continue;
    events.push({ type: 'swap', player: id, from: c.from, to: c.to });
    for (const wave of turn.waves) {
      events.push({
        type: 'wave', player: id, depth: wave.depth, cleared: wave.cleared,
        armorHits: wave.armorHits, created: wave.created,
      });
      const gain = wave.depth * (10 * wave.cleared.length + 16 * wave.armorHits.length + 25 * wave.created.length);
      rt.ledger.push(line(match, id, 'new', 'gold',
        `第 ${wave.depth} 连锁：清除 ${wave.cleared.length} 枚、击碎霜层 ${wave.armorHits.length} 层、生成特殊晶石 ${wave.created.length} 个`, gain));
      rt.score += gain;
      rt.gold += gain;
      rt.bestChain = Math.max(rt.bestChain, wave.depth);
    }
    const shields = turn.waves.reduce(
      (sum, wave) => sum + wave.created.filter(item => item.special === 'row' || item.special === 'column').length, 0);
    const frost = turn.waves.reduce((sum, wave) => sum + wave.armorHits.length, 0);
    produced[id] = { shields, frost };
    rt.grid = { ...turn.final, shields: rt.grid.shields };
    events.push({ type: 'produce', player: id, gold: rt.gold, shields, frost });
  }

  // 4a) 共同结算·防护入账：本轮防护只进承诺列，未承诺列的存量保持不动。
  for (const id of PLAYERS) {
    const rt = match.players[id];
    const guard = commitments[id].guard;
    if (produced[id].shields > 0) {
      rt.grid.shields[guard] += produced[id].shields;
      rt.ledger.push(line(match, id, 'new', 'newShield', `本轮 ${produced[id].shields} 份防护入列第 ${guard + 1} 列`, produced[id].shields));
      events.push({ type: 'newShield', player: id, column: guard, amount: produced[id].shields });
    }
  }

  // 4b) 共同结算·霜块：防护只能自动抵扣发往已承诺列的货；满列保留来路排入下轮。
  // 目标列只由全局序号决定，与双方处理顺序无关。
  for (const id of PLAYERS) {
    const rt = match.players[id];
    const guard = commitments[id].guard;
    const sender = opponent(id);
    for (let i = 0; i < produced[sender].frost; i++) {
      const column = match.blockSeq % SIZE;
      const frost = block(match, sender, column);
      if (column === guard && rt.grid.shields[guard] > 0) {
        rt.grid.shields[guard] -= 1;
        rt.ledger.push(line(match, id, 'new', 'newShield', `防护自动抵扣 ${sender} 本轮发来的霜块（第 ${column + 1} 列）`, -1));
        events.push({ type: 'oldFrost', player: id, blockId: frost.id, column, from: sender, outcome: 'blocked' });
      } else if (isColumnFull(rt.grid, column)) {
        rt.queue.push(frost);
        rt.ledger.push(line(match, id, 'new', 'requeue', `${sender} 本轮发来的霜块遇上满列（第 ${column + 1} 列），保留来路排入下轮`));
        events.push({ type: 'oldFrost', player: id, blockId: frost.id, column, from: sender, outcome: 'requeued' });
      } else {
        const cell = topFreeCell(rt.grid, column)!;
        rt.grid.armor[cell] += 1;
        rt.ledger.push(line(match, id, 'new', 'place', `${sender} 本轮发来的霜块落入第 ${column + 1} 列`, 1));
        events.push({ type: 'oldFrost', player: id, blockId: frost.id, column, from: sender, outcome: 'placed', cell });
      }
    }
  }

  // 5) 轮次推进与名次：资金与真实落点都已入账，按总分定胜负，平分算和局。
  const lastRound = match.round >= match.maxRounds;
  let winner: DuelMatch['winner'] = null;
  if (lastRound) {
    const a = match.players.A.score;
    const b = match.players.B.score;
    winner = a === b ? 'draw' : a > b ? 'A' : 'B';
    match.winner = winner;
    match.phase = 'finished';
    events.push({ type: 'finish', winner });
  } else {
    match.round += 1;
    match.phase = 'commit';
  }

  for (const id of PLAYERS) {
    reports[id] = { player: id, legal: true, violations: [], preview: null };
  }
  return {
    aborted: false,
    reports,
    players: { A: structuredClone(match.players.A), B: structuredClone(match.players.B) },
    events,
    round: match.round,
    phase: match.phase,
    winner,
    roundAdvanced: !lastRound,
    blockSeq: match.blockSeq,
    lineSeq: match.lineSeq,
  };
}
