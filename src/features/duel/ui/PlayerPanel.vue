<script setup lang="ts">
import { AlertTriangle, CheckCircle2, Lock, LockOpen, ScrollText, ShieldCheck, Snowflake, TrendingUp } from 'lucide-vue-next';
import type { LedgerLine, Phase, PlayerId } from '../types';
import type { Draft } from './useDuel';

defineProps<{
  player: PlayerId;
  draft: Draft;
  phase: Phase;
  gold: number;
  score: number;
  bestChain: number;
  queueText: string;
  ledger: LedgerLine[];
  busy: boolean;
}>();
const emit = defineEmits<{ lock: []; unlock: [] }>();

function amountClass(line: LedgerLine) {
  if (line.amount === undefined) return '';
  if (line.kind === 'gold') return 'plus';
  return line.amount < 0 ? 'minus' : 'neutral';
}
</script>

<template>
  <section class="player-panel" :aria-label="`玩家 ${player} 控制面板`">
    <header class="panel-head">
      <span class="tag">玩家 {{ player }}</span>
      <span v-if="draft.locked" class="state locked"><Lock :size="13" />已锁定</span>
      <span v-else class="state editing"><LockOpen :size="13" />待承诺</span>
    </header>

    <dl class="metrics">
      <div><dt><TrendingUp :size="13" />资金</dt><dd>{{ gold.toLocaleString('zh-CN') }}</dd></div>
      <div><dt>总分</dt><dd>{{ score.toLocaleString('zh-CN') }}</dd></div>
      <div><dt>最长连锁</dt><dd>{{ bestChain }}</dd></div>
    </dl>

    <div class="commit">
      <p>交换：
        <template v-if="draft.from !== null && draft.to !== null">格 {{ draft.from + 1 }} ↔ 格 {{ draft.to + 1 }}</template>
        <template v-else-if="draft.from !== null">已选格 {{ draft.from + 1 }}，再点一个相邻格</template>
        <template v-else>点选棋盘上两个相邻晶石</template>
      </p>
      <p><ShieldCheck :size="14" />预先防护列：
        <template v-if="draft.guard !== null">第 {{ draft.guard + 1 }} 列</template>
        <template v-else>未选择</template>
      </p>
      <p class="queue"><Snowflake :size="14" />下轮排队：{{ queueText }}</p>
    </div>

    <ul v-if="draft.violations.length" class="violations" aria-live="polite">
      <li v-for="(v, i) in draft.violations" :key="i"><AlertTriangle :size="13" />{{ v.text }}</li>
    </ul>
    <p v-else-if="phase === 'remedy'" class="clear-note" aria-live="polite">
      <CheckCircle2 :size="13" />你的承诺依然合法，确认后重新锁定即可
    </p>

    <div class="actions">
      <button v-if="!draft.locked" type="button" class="primary" :disabled="busy" @click="emit('lock')">
        <Lock :size="14" />{{ phase === 'remedy' ? '重新锁定' : '锁定承诺' }}
      </button>
      <button v-else type="button" class="plain" :disabled="busy" @click="emit('unlock')">
        <LockOpen :size="14" />撤回改招
      </button>
    </div>

    <details class="ledger" open>
      <summary><ScrollText :size="14" />结算流水（资金与霜块去向）</summary>
      <ol v-if="ledger.length">
        <li v-for="line in ledger" :key="line.id" :class="['stage-' + line.stage, amountClass(line)]">
          <span class="round">R{{ line.round }}</span>
          <span class="text">{{ line.text }}</span>
          <span v-if="line.amount !== undefined" class="amount">
            {{ line.kind === 'gold' ? '+' : line.amount > 0 ? '+' : '' }}{{ line.amount }}
          </span>
        </li>
      </ol>
      <p v-else class="empty">尚无结算记录</p>
    </details>
  </section>
</template>

<style scoped>
.player-panel { background: #172025; border: 1px solid var(--line); border-radius: 8px; padding: 12px; display: grid; gap: 10px; align-content: start; }
.panel-head { display: flex; align-items: center; justify-content: space-between; }
.tag { font-weight: 700; color: var(--amber); }
.state { display: inline-flex; align-items: center; gap: 4px; font-size: 11px; color: var(--muted); }
.state.locked { color: #9fe0b6; }
.metrics { display: flex; gap: 10px; margin: 0; }
.metrics div { flex: 1; background: #121a1e; border: 1px solid var(--line); border-radius: 6px; padding: 7px; }
.metrics dt { font-size: 10px; color: var(--muted); display: flex; align-items: center; gap: 3px; }
.metrics dd { margin: 3px 0 0; font: 16px var(--mono); color: var(--amber); }
.commit { display: grid; gap: 5px; font-size: 12px; color: var(--muted); margin: 0; }
.commit p { margin: 0; display: flex; align-items: center; gap: 5px; }
.violations { list-style: none; margin: 0; padding: 8px; border-radius: 6px; background: #3a2323; border: 1px solid #7a4242; display: grid; gap: 5px; }
.violations li { display: flex; gap: 6px; align-items: flex-start; font-size: 12px; color: #ffc9c2; }
.clear-note { margin: 0; padding: 8px; border-radius: 6px; background: #20332a; border: 1px solid #3f6b52; display: flex; align-items: center; gap: 6px; font-size: 12px; color: #b6e6c8; }
.actions { display: flex; gap: 6px; }
.actions button { flex: 1; justify-content: center; }
.ledger { border-top: 1px solid var(--line); padding-top: 8px; }
.ledger summary { font-size: 12px; color: var(--muted); display: flex; align-items: center; gap: 5px; cursor: pointer; }
.ledger ol { list-style: none; margin: 8px 0 0; padding: 0; display: grid; gap: 4px; max-height: 220px; overflow: auto; }
.ledger li { display: grid; grid-template-columns: 30px 1fr auto; gap: 6px; align-items: baseline; font-size: 11px; padding: 4px 6px; border-radius: 4px; background: #121a1e; }
.ledger .round { font: 10px var(--mono); color: var(--muted); }
.ledger .text { color: var(--ink); }
.ledger .amount { font: 11px var(--mono); }
.ledger .plus .amount { color: #9fe0b6; }
.ledger .minus .amount { color: #9fd4ee; }
.ledger .neutral .amount { color: var(--amber); }
.ledger .stage-old { border-left: 2px solid #6fa8c9; }
.ledger .stage-new { border-left: 2px solid #c9a86f; }
.empty { font-size: 11px; color: var(--muted); }
</style>

