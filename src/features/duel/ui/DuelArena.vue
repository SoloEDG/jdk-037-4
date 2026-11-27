<script setup lang="ts">
import { RotateCcw, Swords, Trophy } from 'lucide-vue-next';
import DuelBoard from './DuelBoard.vue';
import PlayerPanel from './PlayerPanel.vue';
import { PLAYERS, useDuel } from './useDuel';

const {
  match, round, phase, busy, phaseNote, drafts, hits, bothLocked, viewGrids,
  DUEL_ROUNDS, selectCell, chooseGuard, lock, unlock, settle, reset, ledgerOf, queueText,
} = useDuel();
</script>

<template>
  <div class="duel-arena">
    <header class="arena-head">
      <div class="arena-title"><Swords :size="20" /><h2>同屏连锁交易赛</h2></div>
      <dl class="round-stats">
        <div><dt>轮次</dt><dd>{{ Math.min(round, DUEL_ROUNDS) }} / {{ DUEL_ROUNDS }}</dd></div>
        <div><dt>阶段</dt><dd>
          <span v-if="phase === 'commit'">承诺锁定</span>
          <span v-else-if="phase === 'remedy'">各自改招</span>
          <span v-else>已完赛</span>
        </dd></div>
      </dl>
      <button type="button" class="plain" :disabled="busy" @click="reset"><RotateCcw :size="15" />重开比赛</button>
    </header>

    <p class="phase-note" aria-live="polite">{{ phaseNote }}</p>

    <div v-if="match.winner" class="winner-banner" role="status">
      <Trophy :size="22" />
      {{ match.winner === 'draw' ? '和局：双方资金相同' : `玩家 ${match.winner} 获胜` }}
    </div>

    <div class="arena-grid">
      <div v-for="id in PLAYERS" :key="id" class="player-col">
        <DuelBoard
          :player="id" :grid="viewGrids[id]" :draft="drafts[id]" :hits="hits[id]"
          :disabled="busy || phase === 'finished'"
          @select="index => selectCell(id, index)" @guard="column => chooseGuard(id, column)"
        />
        <PlayerPanel
          :player="id" :draft="drafts[id]" :phase="phase"
          :gold="match.players[id].gold" :score="match.players[id].score"
          :best-chain="match.players[id].bestChain" :queue-text="queueText(id)"
          :ledger="ledgerOf(id)" :busy="busy"
          @lock="lock(id)" @unlock="unlock(id)"
        />
      </div>
    </div>

    <footer class="arena-actions">
      <button type="button" class="primary settle" :disabled="busy || !bothLocked || phase === 'finished'" @click="settle">
        {{ phase === 'remedy' ? '提交改招并重新结算' : '双方锁定 · 共同结算本轮' }}
      </button>
      <p class="rule-hint">
        上轮霜块先投放，预留防护列可用存量拦截；本轮产出结算时才入账，不可预支。
        防护只自动抵扣发往承诺列的霜块，满列霜块保留来路排入下轮。锁定先后不改变结果。
      </p>
    </footer>
  </div>
</template>

<style scoped>
.duel-arena { display: grid; gap: 14px; }
.arena-head { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }
.arena-title { display: flex; align-items: center; gap: 8px; }
.arena-title h2 { margin: 0; font-size: 21px; }
.round-stats { display: flex; gap: 12px; margin: 0 0 0 auto; }
.round-stats div { background: #172025; border: 1px solid var(--line); border-radius: 6px; padding: 6px 12px; }
.round-stats dt { font-size: 10px; color: var(--muted); }
.round-stats dd { margin: 2px 0 0; font: 15px var(--mono); color: var(--amber); }
.phase-note { margin: 0; padding: 9px 12px; background: #1b252a; border: 1px solid var(--line); border-radius: 6px; font-size: 13px; color: var(--amber); }
.winner-banner { display: flex; align-items: center; justify-content: center; gap: 8px; padding: 14px; border-radius: 8px; background: linear-gradient(90deg,#3a3120,#4b3f25); border: 1px solid #f0c578; font-weight: 700; font-size: 17px; }
.arena-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; align-items: start; }
.player-col { display: grid; gap: 12px; align-content: start; min-width: 0; }
.arena-actions { display: grid; gap: 8px; justify-items: center; }
.settle { min-width: 260px; min-height: 40px; justify-content: center; }
.rule-hint { max-width: 760px; margin: 0; text-align: center; font-size: 11px; color: var(--muted); line-height: 1.7; }
@media(max-width: 980px) { .arena-grid { grid-template-columns: 1fr; } }
</style>
