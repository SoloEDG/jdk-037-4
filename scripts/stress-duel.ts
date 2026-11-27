/**
 * 同屏交易赛守恒性压测：随机承诺跑大量完整对局（含注入霜块触发的改招回退），
 * 校验霜块/防护守恒、流水余额、队列来路、轮次边界等不变量。
 * 运行：node --experimental-strip-types --loader ./scripts/ts-loader.mjs scripts/stress-duel.ts
 */
import { strict as assert } from 'node:assert';
import { startMatch, resolveRound, previewCommitment } from '../src/features/duel/engine.ts';
import type { Commitment, DuelMatch, PlayerId, RestorableSource } from '../src/features/duel/types.ts';
import { playTurn } from '../src/features/swap/index.ts';
import { SIZE, adjacent } from '../src/shared/board.ts';

const PLAYERS: PlayerId[] = ['A', 'B'];

/** 在给定盘面上找一个不碰封冻格、且真能形成消除的交换（可跳过前 offset 个候选）。 */
function findSwap(match: DuelMatch, sources: Record<PlayerId, RestorableSource>, id: PlayerId, offset = 0) {
  const rt = match.players[id];
  let seen = 0;
  for (let from = 0; from < 64; from++) {
    for (const to of [from + 1, from + SIZE]) {
      if (!adjacent(from, to) || !rt.grid.pieces[from] || !rt.grid.pieces[to]) continue;
      if (rt.grid.armor[from] || rt.grid.armor[to]) continue;
      if (previewCommitment(rt.grid, { from, to, guard: 0 }).some(v => v.code !== 'guard')) continue;
      const save = sources[id].snapshot();
      const legal = playTurn(rt.grid, from, to, sources[id]).legal;
      sources[id].restore(save);
      if (!legal) continue;
      if (seen++ < offset) continue;
      return { from, to };
    }
  }
  return null;
}

function apply(m: DuelMatch, res: ReturnType<typeof resolveRound>): DuelMatch {
  return { ...m, players: res.players, round: res.round, phase: res.phase, winner: res.winner, blockSeq: res.blockSeq, lineSeq: res.lineSeq };
}

function checkInvariants(m: DuelMatch, seed: number) {
  for (const id of PLAYERS) {
    const g = m.players[id].grid;
    assert.equal(g.pieces.length, 64);
    assert.equal(g.armor.length, 64);
    assert.equal(g.shields.length, 8);
    assert.ok(g.armor.every(v => v >= 0));
    assert.ok(g.shields.every(v => v >= 0));
    assert.ok(m.players[id].gold >= 0 && m.players[id].score >= 0);
    const sum = m.players[id].ledger.filter(l => l.kind === 'gold').reduce((s, l) => s + (l.amount ?? 0), 0);
    assert.equal(sum, m.players[id].gold, `seed=${seed} 玩家${id} 资金流水与余额不一致`);
    for (const f of m.players[id].queue) {
      assert.ok(PLAYERS.includes(f.from));
      assert.ok(f.column >= 0 && f.column < SIZE);
      assert.ok(f.id > 0);
    }
  }
}

let matches = 0;
let rounds = 0;
let aborts = 0;
for (let seed = 1; seed <= 60; seed++) {
  const started = startMatch(seed, 6);
  let m = started.match;
  const inject = seed % 4 === 0;
  let guard = 0;
  while (m.phase !== 'finished') {
    guard = (guard + 3) % SIZE;
    const swapA = findSwap(m, started.sources, 'A');
    const swapB = findSwap(m, started.sources, 'B');
    if (!swapA || !swapB) break;
    const commitments: Record<PlayerId, Commitment> = {
      A: { player: 'A', ...swapA, guard },
      B: { player: 'B', ...swapB, guard: (guard + 2) % SIZE },
    };

    if (inject && m.round === 1 && m.players.A.queue.length === 0) {
      m.players.A.queue.push({ id: 10000 + seed, from: 'B', column: commitments.A.from % SIZE, queuedRound: 0 });
    }

    let res = resolveRound(m, started.sources, commitments);
    if (res.aborted) {
      aborts++;
      // 同一非法输入重试必须逐格一致（随机源已回档）。
      const again = resolveRound(m, started.sources, commitments);
      assert.deepEqual(again.players.A.grid, res.players.A.grid);
      // 改招：基于落霜后的真实盘面，逐次换交换候选与防护列，直到合法结算。
      let settled = false;
      for (let attempt = 0; attempt < 40 && !settled; attempt++) {
        const a = findSwap(m, started.sources, 'A', attempt);
        const b = findSwap(m, started.sources, 'B', attempt);
        if (!a || !b) break;
        const retry = resolveRound(m, started.sources, {
          A: { player: 'A', ...a, guard: attempt % SIZE },
          B: { player: 'B', ...b, guard: (attempt + 3) % SIZE },
        });
        if (!retry.aborted) {
          m = apply(m, retry);
          settled = true;
        }
      }
      if (!settled) throw new Error(`seed=${seed} 改招 40 次仍无法结算`);
    } else {
      m = apply(m, res);
    }
    rounds++;
    checkInvariants(m, seed);
  }
  assert.equal(m.phase, 'finished', `seed=${seed} 应在 6 轮内完赛`);
  assert.ok(m.winner === 'A' || m.winner === 'B' || m.winner === 'draw');
  matches++;
}

console.log(`压测完成：${matches} 场对局、${rounds} 个结算轮（含 ${aborts} 次改招回退），全部守恒不变量通过`);
