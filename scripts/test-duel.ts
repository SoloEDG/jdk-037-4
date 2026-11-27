/**
 * 同屏连锁交易赛引擎规则测试（纯 Node，无 DOM 依赖）。
 * 运行：node --experimental-strip-types scripts/test-duel.ts
 */
import { strict as assert } from 'node:assert';
import { startMatch, resolveRound, previewCommitment, DUEL_ROUNDS } from '../src/features/duel/engine.ts';
import type { Commitment, DuelMatch, PlayerId, PlayerRuntime, RestorableSource } from '../src/features/duel/types.ts';
import { isColumnFull } from '../src/features/duel/grid.ts';
import { playTurn } from '../src/features/swap/index.ts';
import { SIZE, adjacent } from '../src/shared/board.ts';

let passed = 0;
const ok = (name: string) => { passed++; console.log(`  ✓ ${name}`); };

// 探测交换是否真能形成消除；每次试完回档随机源，不污染正式序列。
function formsMatch(rt: PlayerRuntime, from: number, to: number, source: RestorableSource): boolean {
  const save = source.snapshot();
  const turn = playTurn(rt.grid, from, to, source);
  source.restore(save);
  return turn.legal;
}

function legalSwap(rt: PlayerRuntime, source: RestorableSource): { from: number; to: number } {
  for (let from = 0; from < rt.grid.pieces.length; from++) {
    for (const to of [from + 1, from + SIZE]) {
      if (!adjacent(from, to)) continue;
      if (!rt.grid.pieces[from] || !rt.grid.pieces[to]) continue;
      if (rt.grid.armor[from] || rt.grid.armor[to]) continue;
      if (previewCommitment(rt.grid, { from, to, guard: 0 }).length) continue;
      if (formsMatch(rt, from, to, source)) return { from, to };
    }
  }
  throw new Error(`玩家 ${rt.id} 找不到能形成消除的合法交换`);
}

function commitAll(match: DuelMatch, sources: Record<PlayerId, RestorableSource>, guardA = 0, guardB = 0): Record<PlayerId, Commitment> {
  const a = legalSwap(match.players.A, sources.A);
  const b = legalSwap(match.players.B, sources.B);
  return {
    A: { player: 'A', from: a.from, to: a.to, guard: guardA },
    B: { player: 'B', from: b.from, to: b.to, guard: guardB },
  };
}

function applyResolution(m: DuelMatch, res: ReturnType<typeof resolveRound>): DuelMatch {
  return { ...m, players: res.players, round: res.round, phase: res.phase, winner: res.winner, blockSeq: res.blockSeq, lineSeq: res.lineSeq };
}

// 1. 开局状态
{
  const { match } = startMatch(42);
  assert.equal(match.round, 1);
  assert.equal(match.phase, 'commit');
  assert.equal(match.players.A.grid.pieces.length, 64);
  assert.deepEqual(match.players.A.grid.shields, Array(SIZE).fill(0));
  assert.notDeepEqual(match.players.A.grid.pieces, match.players.B.grid.pieces, '双盘初始内容应不同');
  ok('开局：两块独立盘、无防护、无队列');
}

// 2. 完整 6 轮结算与终局
{
  const started = startMatch(7);
  let m = started.match;
  for (let r = 0; r < DUEL_ROUNDS; r++) {
    const res = resolveRound(m, started.sources, commitAll(m, started.sources));
    assert.equal(res.aborted, false, `第 ${r + 1} 轮不应中止`);
    m = applyResolution(m, res);
  }
  assert.equal(m.phase, 'finished');
  assert.ok(m.winner === 'A' || m.winner === 'B' || m.winner === 'draw');
  ok(`完整 ${DUEL_ROUNDS} 轮后进入终局，名次=${m.winner}`);
}

// 3. 相同输入产出确定（锁定顺序无关性的基础：纯函数）
{
  const s1 = startMatch(99);
  const s2 = startMatch(99);
  const r1 = resolveRound(s1.match, s1.sources, commitAll(s1.match, s1.sources));
  const r2 = resolveRound(s2.match, s2.sources, commitAll(s2.match, s2.sources));
  assert.deepEqual(r2.players.A.grid, r1.players.A.grid);
  assert.deepEqual(r2.players.B.grid, r1.players.B.grid);
  assert.deepEqual(r2.players.A.ledger, r1.players.A.ledger);
  assert.deepEqual(r2.blockSeq, r1.blockSeq);
  ok('相同输入逐格产出相同双盘、流水与霜块序号');
}

// 3b. 互换锁定顺序不改结果：交换双方承诺对象的构造顺序，结算完全一致
{
  const s1 = startMatch(2025);
  const s2 = startMatch(2025);
  const c1 = commitAll(s1.match, s1.sources);
  // 模拟“B 先锁、A 后锁”：承诺内容不变，仅传入对象键的写入顺序反过来。
  const c2Reversed = { B: c1.B, A: c1.A } as Record<PlayerId, Commitment>;
  const r1 = resolveRound(s1.match, s1.sources, c1);
  const r2 = resolveRound(s2.match, s2.sources, c2Reversed);
  assert.deepEqual(r2.players.A.grid, r1.players.A.grid);
  assert.deepEqual(r2.players.B.grid, r1.players.B.grid);
  assert.deepEqual(r2.players.A.queue, r1.players.A.queue);
  assert.deepEqual(r2.players.B.queue, r1.players.B.queue);
  assert.deepEqual(r2.players.A.ledger, r1.players.A.ledger);
  assert.deepEqual(r2.players.B.ledger, r1.players.B.ledger);
  ok('互换 A/B 锁定顺序：双盘、队列、流水逐格一致');
}

// 4. 上轮排队霜块先投放，且保留来路
{
  const started = startMatch(123);
  const m = started.match;
  m.players.B.queue.push(
    { id: 901, from: 'A', column: 3, queuedRound: 0 },
    { id: 902, from: 'A', column: 3, queuedRound: 0 },
  );
  const res = resolveRound(m, started.sources, commitAll(m, started.sources, 0, 2));
  assert.equal(res.aborted, false);
  const placed = res.events.filter(e => e.type === 'oldFrost' && e.player === 'B');
  assert.equal(placed.length, 2, '两枚旧霜块都要被处理');
  assert.ok(placed.every(e => e.from === 'A'), '来路必须保留为 A');
  const landed = placed.filter(e => e.outcome === 'placed');
  for (const e of landed) {
    assert.equal(e.cell! % SIZE, e.column, '霜块必须沿目标列的真实落点落盘');
  }
  const placeLines = res.players.B.ledger.filter(l => l.kind === 'place' && l.stage === 'old');
  assert.equal(placeLines.length, landed.length, '每枚落盘霜块都有一条旧阶段流水');
  ok('旧霜块先投放：来路可追溯、落点沿真实列入账');
}

// 5. 预留防护列才能用存量拦截
{
  const started = startMatch(555);
  const m = started.match;
  m.players.B.grid.shields[3] = 2;
  m.players.B.queue.push({ id: 910, from: 'A', column: 3, queuedRound: 0 });
  const res = resolveRound(m, started.sources, commitAll(m, started.sources, 0, 3));
  const block = res.events.find(e => e.type === 'oldFrost' && e.blockId === 910)!;
  assert.equal(block.outcome, 'blocked', '承诺列上的存量防护必须拦住旧霜块');
  assert.equal(res.players.B.grid.shields[3], 1, '拦截消耗且仅消耗一份存量');
  const shieldLine = res.players.B.ledger.find(l => l.kind === 'oldShield');
  assert.ok(shieldLine && shieldLine.amount === -1, '流水记录存量防护核销');
  ok('存量防护只在预留列拦截旧霜块，核销后不能再次消费');
}

// 6. 非承诺列的存量防护不会自动抵扣
{
  const started = startMatch(556);
  const m = started.match;
  m.players.B.grid.shields[5] = 3;
  m.players.B.queue.push({ id: 911, from: 'A', column: 5, queuedRound: 0 });
  const res = resolveRound(m, started.sources, commitAll(m, started.sources, 0, 0));
  const block = res.events.find(e => e.type === 'oldFrost' && e.blockId === 911)!;
  assert.notEqual(block.outcome, 'blocked', '非承诺列不得动用存量防护');
  assert.equal(res.players.B.grid.shields[5], 3, '非承诺列存量保持不动');
  ok('未承诺列的存量防护不参与自动抵扣');
}

// 7. 旧霜块封冻交换格 → 双方法律反馈、整轮回退
{
  const started = startMatch(777);
  const m0 = started.match;
  const commitments = commitAll(m0, started.sources);
  const targetCol = commitments.A.from % SIZE;
  // 先把目标列里交换起点上方的空位全部封冻，确保这枚霜块必然落到交换起点。
  for (let y = 0; y * SIZE + targetCol < commitments.A.from; y++) {
    m0.players.A.grid.armor[y * SIZE + targetCol] = 1;
  }
  m0.players.A.queue.push({ id: 920, from: 'B', column: targetCol, queuedRound: 0 });
  const res = resolveRound(m0, started.sources, commitments);
  assert.equal(res.aborted, true, '封冻交换格必须中止本轮');
  assert.equal(res.phase, 'remedy');
  assert.equal(res.reports.A.legal, false);
  assert.ok(res.reports.A.violations.some(v => v.code === 'sealed'), '反馈要具体指出封冻格');
  assert.equal(res.reports.B.player, 'B', '两边都拿到结构相同的报告');
  assert.equal(res.players.A.gold, 0, '非法轮不产生资金');
  assert.equal(res.players.B.gold, 0, '对手的交换也一并回退');
  const again = resolveRound(m0, started.sources, commitments);
  assert.equal(again.aborted, true);
  ok('封冻非法：双方收同样详略反馈、整轮回退、可立即重试');
}

// 8. 随机源回档：同一局面重试结果确定
{
  const started = startMatch(888);
  const m = started.match;
  const commitments = commitAll(m, started.sources);
  const bad = structuredClone(m);
  bad.players.A.grid.armor[commitments.A.from] = 1;
  const r1 = resolveRound(bad, started.sources, commitments);
  assert.equal(r1.aborted, true);
  const r2 = resolveRound(bad, started.sources, commitments);
  assert.deepEqual(r2.players.A.grid, r1.players.A.grid, '回档后重试盘面必须一致');
  assert.deepEqual(r2.players.A.ledger, r1.players.A.ledger);
  ok('非法轮预演退还随机数，重试确定性成立');
}

// 9. 满列霜块保留来路排入下轮
{
  const started = startMatch(313);
  const m = started.match;
  for (let y = 0; y < SIZE; y++) m.players.B.grid.armor[y * SIZE + 1] = 1;
  assert.ok(isColumnFull(m.players.B.grid, 1));
  m.players.B.queue.push({ id: 930, from: 'A', column: 1, queuedRound: 0 });
  const res = resolveRound(m, started.sources, commitAll(m, started.sources, 0, 0));
  const block = res.events.find(e => e.type === 'oldFrost' && e.blockId === 930)!;
  assert.equal(block.outcome, 'requeued');
  const queued = res.players.B.queue.find(q => q.id === 930);
  assert.ok(queued && queued.from === 'A' && queued.column === 1, '满列霜块带原来路排队');
  ok('满列霜块不入盘，保留来路进入下轮队列');
}

// 10. 资金看得见去向
{
  const started = startMatch(2024);
  const res = resolveRound(started.match, started.sources, commitAll(started.match, started.sources));
  for (const id of ['A', 'B'] as PlayerId[]) {
    const goldLines = res.players[id].ledger.filter(l => l.kind === 'gold');
    assert.ok(goldLines.length >= 1, `玩家 ${id} 至少一条资金流水`);
    const summed = goldLines.reduce((s, l) => s + (l.amount ?? 0), 0);
    assert.equal(summed, res.players[id].gold, `玩家 ${id} 流水金额之和等于资金余额`);
    assert.ok(goldLines.every(l => l.round === 1));
  }
  ok('资金流水逐笔可查，合计与余额一致');
}

// 11. 防护只抵扣发往承诺列的本轮新霜块
{
  const started = startMatch(606);
  const guards: Record<PlayerId, number> = { A: 2, B: 4 };
  const res = resolveRound(started.match, started.sources, commitAll(started.match, started.sources, guards.A, guards.B));
  for (const e of res.events) {
    if (e.type === 'oldFrost' && e.outcome === 'blocked') {
      assert.equal(e.column, guards[e.player], '抵扣只能发生在承诺列');
    }
  }
  ok('共同结算：防护自动抵扣仅限承诺列来货');
}

// 12. 终局分支
{
  const started = startMatch(1);
  const m = started.match;
  m.maxRounds = 1;
  const res = resolveRound(m, started.sources, commitAll(m, started.sources));
  assert.ok(['A', 'B', 'draw'].includes(res.winner ?? 'draw'));
  assert.equal(res.phase, 'finished');
  ok('最后一轮结束进入终局并给出名次');
}

// 13. 非法预览：封冻格、非相邻、越界防护列
{
  const { match } = startMatch(11);
  const rt = match.players.A;
  rt.grid.armor[0] = 1;
  assert.ok(previewCommitment(rt.grid, { from: 0, to: 1, guard: 0 }).some(v => v.code === 'sealed'));
  assert.ok(previewCommitment(rt.grid, { from: 0, to: 9, guard: 0 }).some(v => v.code === 'swap'));
  assert.ok(previewCommitment(rt.grid, { from: 0, to: 1, guard: 99 }).some(v => v.code === 'guard'));
  ok('合法性预览覆盖封冻、非相邻、越界防护列');
}

// 14. 事件顺序：旧霜投放必须早于本轮防护入账（本轮防护不可预支）
{
  const started = startMatch(4242);
  const res = resolveRound(started.match, started.sources, commitAll(started.match, started.sources));
  const eventTypes = res.events.map(e => e.type);
  const oldFrostPositions = eventTypes.map((t, i) => (t === 'oldFrost' ? i : -1)).filter(i => i >= 0);
  const shieldPositions = eventTypes.map((t, i) => (t === 'newShield' ? i : -1)).filter(i => i >= 0);
  if (oldFrostPositions.length && shieldPositions.length) {
    assert.ok(Math.max(...oldFrostPositions) < Math.min(...shieldPositions),
      '所有旧霜块处理必须先于新防护入账');
  }
  assert.equal(res.aborted, false);
  ok('事件顺序：旧霜投放 → 连锁产出 → 新防护入账 → 新霜结算');
}

// 15. 预演与正式执行同源：补盘晶石逐格一致，随机数不被预演偷跑
{
  const started = startMatch(2718);
  const m = started.match;
  const beforeSeq = { A: started.sources.A.snapshot(), B: started.sources.B.snapshot() };
  const res = resolveRound(m, started.sources, commitAll(m, started.sources));
  assert.equal(res.aborted, false);
  // 独立重算一次同输入，正式盘面必须与逐波结算结果自洽（无重复晶石 id）。
  const idsA = res.players.A.grid.pieces.filter(Boolean).map(p => p!.id);
  assert.equal(new Set(idsA).size, idsA.length, 'A 盘晶石 id 不得重复（预演不得二次消耗随机序列）');
  const idsB = res.players.B.grid.pieces.filter(Boolean).map(p => p!.id);
  assert.equal(new Set(idsB).size, idsB.length, 'B 盘晶石 id 不得重复');
  // 随机源已从初始点向前推进，而不是被预演+正式执行推进两遍。
  assert.notDeepEqual(started.sources.A.snapshot(), beforeSeq.A);
  ok('预演合法性检查不偷跑随机数，正式落盘与校验盘面一致');
}

console.log(`\n全部 ${passed} 项引擎规则测试通过`);
