import { computed, reactive, ref, shallowRef } from 'vue';
import { adjacent } from '../../../shared/board';
import { DUEL_ROUNDS, previewCommitment, resolveRound, startMatch, type StartedMatch } from '../engine';
import type {
  Commitment, DuelEvent, DuelGrid, DuelMatch, LedgerLine,
  PlayerId, Resolution, RestorableSource, Violation,
} from '../types';

const wait = (ms: number) => new Promise<void>(resolve =>
  setTimeout(resolve, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : ms));

export interface Draft {
  from: number | null;
  to: number | null;
  guard: number | null;
  locked: boolean;
  violations: Violation[];
}

const emptyDraft = (): Draft => ({ from: null, to: null, guard: null, locked: false, violations: [] });
export const PLAYERS: PlayerId[] = ['A', 'B'];

export function useDuel() {
  const seed = ref((Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0);
  let started: StartedMatch = startMatch(seed.value);
  const match = shallowRef<DuelMatch>(started.match);
  const sources: Record<PlayerId, RestorableSource> = started.sources;

  const drafts = reactive<Record<PlayerId, Draft>>({ A: emptyDraft(), B: emptyDraft() });
  const busy = ref(false);
  const phaseNote = ref('双方各选一次交换和一个预先防护列，再各自锁定');
  const hits = reactive<Record<PlayerId, number[]>>({ A: [], B: [] });
  /** 动画期间逐步展示的盘面；为空时展示正式状态。 */
  const animGrids = shallowRef<Record<PlayerId, DuelGrid> | null>(null);

  const bothLocked = computed(() => PLAYERS.every(id => drafts[id].locked));
  const round = computed(() => match.value.round);
  const phase = computed(() => match.value.phase);
  const viewGrids = computed<Record<PlayerId, DuelGrid>>(() => ({
    A: animGrids.value?.A ?? match.value.players.A.grid,
    B: animGrids.value?.B ?? match.value.players.B.grid,
  }));

  function reset() {
    if (busy.value) return;
    seed.value = (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
    started = startMatch(seed.value);
    match.value = started.match;
    Object.assign(sources, started.sources);
    PLAYERS.forEach(id => Object.assign(drafts[id], emptyDraft()));
    hits.A = [];
    hits.B = [];
    animGrids.value = null;
    phaseNote.value = '双方各选一次交换和一个预先防护列，再各自锁定';
  }

  function recheck(id: PlayerId) {
    const draft = drafts[id];
    if (draft.from === null || draft.to === null || draft.guard === null) {
      if (!draft.locked) draft.violations = [];
      return;
    }
    draft.violations = previewCommitment(match.value.players[id].grid, {
      from: draft.from, to: draft.to, guard: draft.guard,
    });
  }

  function selectCell(id: PlayerId, index: number) {
    if (busy.value || drafts[id].locked || phase.value === 'finished') return;
    const draft = drafts[id];
    if (draft.from === null) {
      draft.from = index;
      return;
    }
    if (draft.from === index) {
      draft.from = null;
      draft.to = null;
      draft.violations = [];
      return;
    }
    if (!adjacent(draft.from, index)) {
      // 非相邻格不能成对：把新格作为新起点，并即时给出可操作反馈。
      draft.from = index;
      draft.to = null;
      draft.violations = [{ code: 'swap', text: '交换只能在上下左右相邻的两个晶石之间，已改为选中当前格' }];
      return;
    }
    draft.to = index;
    recheck(id);
  }

  function chooseGuard(id: PlayerId, guard: number) {
    if (busy.value || drafts[id].locked || phase.value === 'finished') return;
    drafts[id].guard = guard;
    recheck(id);
  }

  function lock(id: PlayerId) {
    if (busy.value || drafts[id].locked || phase.value === 'finished') return;
    const draft = drafts[id];
    if (draft.from === null || draft.to === null || draft.guard === null) {
      draft.violations = [{ code: 'swap', text: '请先点选两个相邻晶石完成交换，再指定一个预先防护列' }];
      return;
    }
    const violations = previewCommitment(match.value.players[id].grid, {
      from: draft.from, to: draft.to, guard: draft.guard,
    });
    if (violations.length) {
      draft.violations = violations;
      return;
    }
    draft.locked = true;
    draft.violations = [];
    phaseNote.value = bothLocked.value ? '双方已锁定，开始共同结算' : `玩家 ${id} 已锁定，等待另一方`;
  }

  function unlock(id: PlayerId) {
    if (busy.value || phase.value === 'finished') return;
    drafts[id].locked = false;
    phaseNote.value = '双方各选一次交换和一个预先防护列，再各自锁定';
  }

  function buildCommitments(): Record<PlayerId, Commitment> {
    return {
      A: { player: 'A', from: drafts.A.from!, to: drafts.A.to!, guard: drafts.A.guard! },
      B: { player: 'B', from: drafts.B.from!, to: drafts.B.to!, guard: drafts.B.guard! },
    };
  }

  async function settle() {
    if (busy.value || !bothLocked.value || phase.value === 'finished') return;
    busy.value = true;
    const resolution = resolveRound(match.value, sources, buildCommitments());
    await animate(resolution);
    applyResolution(resolution);
    busy.value = false;
  }

  function applyResolution(resolution: Resolution) {
    const next = structuredClone(match.value) as DuelMatch;
    next.players = resolution.players;
    next.round = resolution.round;
    next.phase = resolution.phase;
    next.winner = resolution.winner;
    next.blockSeq = resolution.blockSeq;
    next.lineSeq = resolution.lineSeq;
    if (resolution.aborted) {
      PLAYERS.forEach(id => {
        drafts[id].locked = false;
        drafts[id].violations = resolution.reports[id].violations;
      });
      phaseNote.value = '旧霜块改变了盘面，原交换已非法：双方收到同样详略的反馈，请各自改招后重新锁定';
    } else if (resolution.phase === 'finished') {
      PLAYERS.forEach(id => { drafts[id].locked = false; });
      phaseNote.value = resolution.winner === 'draw'
        ? '比赛结束：总分相同，和局'
        : `比赛结束：玩家 ${resolution.winner} 资金领先，获胜`;
    } else {
      PLAYERS.forEach(id => Object.assign(drafts[id], emptyDraft()));
      phaseNote.value = `第 ${resolution.round - 1} 轮结算完成，请提交第 ${resolution.round} 轮承诺`;
    }
    animGrids.value = null;
    hits.A = [];
    hits.B = [];
    match.value = next;
  }

  async function animate(resolution: Resolution) {
    animGrids.value = {
      A: structuredClone(match.value.players.A.grid),
      B: structuredClone(match.value.players.B.grid),
    };
    for (const event of resolution.events) await playEvent(event, resolution);
  }

  function showFinal(resolution: Resolution) {
    animGrids.value = { A: resolution.players.A.grid, B: resolution.players.B.grid };
  }

  async function playEvent(event: DuelEvent, resolution: Resolution) {
    switch (event.type) {
      case 'oldFrost':
        phaseNote.value = `玩家 ${event.player}：来自 ${event.from} 的霜块${
          event.outcome === 'blocked' ? '被预留列的存量防护拦截'
            : event.outcome === 'requeued' ? '遇上满列，保留来路排入下轮' : '已落盘封冻一格'}`;
        if (event.outcome === 'placed' && event.cell !== undefined) {
          hits[event.player] = [event.cell];
          await wait(230);
          hits[event.player] = [];
        } else {
          await wait(140);
        }
        showFinal(resolution);
        break;
      case 'remedy':
        phaseNote.value = `玩家 ${event.player} 改招提示：${event.violations.map(v => v.text).join('；')}`;
        showFinal(resolution);
        await wait(280);
        break;
      case 'swap':
        phaseNote.value = `玩家 ${event.player} 执行锁定交换（格 ${event.from} ↔ 格 ${event.to}）`;
        await wait(170);
        break;
      case 'wave':
        hits[event.player] = [...event.cleared, ...event.armorHits];
        phaseNote.value = `玩家 ${event.player} 第 ${event.depth} 连锁：清除 ${event.cleared.length} 枚、霜层 ${event.armorHits.length} 层`;
        await wait(250);
        showFinal(resolution);
        hits[event.player] = [];
        await wait(80);
        break;
      case 'produce':
        phaseNote.value = `玩家 ${event.player} 本轮产出：累计资金 ${event.gold}、新增防护 ${event.shields} 份、发出霜块 ${event.frost} 枚`;
        showFinal(resolution);
        await wait(250);
        break;
      case 'newShield':
        phaseNote.value = `玩家 ${event.player} 的 ${event.amount} 份防护进入承诺列（第 ${event.column + 1} 列）`;
        showFinal(resolution);
        await wait(150);
        break;
      case 'finish':
        showFinal(resolution);
        break;
    }
  }

  function ledgerOf(id: PlayerId): LedgerLine[] {
    return match.value.players[id].ledger;
  }

  function queueText(id: PlayerId) {
    const queue = match.value.players[id].queue;
    return queue.length ? queue.map(f => `#${f.id} 来自${f.from}→${f.column + 1}列`).join('　') : '无排队霜块';
  }

  return {
    match, round, phase, busy, phaseNote, drafts, hits, bothLocked, viewGrids,
    DUEL_ROUNDS, PLAYERS,
    selectCell, chooseGuard, lock, unlock, settle, reset, ledgerOf, queueText,
  };
}
