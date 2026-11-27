<script setup lang="ts">
import { computed } from 'vue';
import { CELL_COUNT, SIZE, type Color } from '../../../shared/board';
import GemTile from '../../board/ui/GemTile.vue';
import { columnOf } from '../grid';
import type { DuelGrid, PlayerId } from '../types';
import type { Draft } from './useDuel';

const props = defineProps<{
  player: PlayerId;
  grid: DuelGrid;
  draft: Draft;
  hits: number[];
  disabled: boolean;
}>();
const emit = defineEmits<{ select: [index: number]; guard: [column: number] }>();

const names: Record<Color, string> = { ruby: '红', amber: '黄', emerald: '绿', sapphire: '蓝', violet: '紫' };
const selectedCells = computed(() =>
  [props.draft.from, props.draft.to].filter((v): v is number => v !== null));

function label(index: number) {
  const piece = props.grid.pieces[index];
  const armor = props.grid.armor[index];
  const shield = props.grid.shields[columnOf(index)];
  return `玩家${props.player} 第 ${Math.floor(index / SIZE) + 1} 行第 ${index % SIZE + 1} 列，`
    + `${piece ? names[piece.color] + (piece.special ? '色特殊晶石' : '晶石') : '空格'}`
    + `${armor ? '，' + armor + ' 层霜' : ''}${shield ? `，本列存量防护 ${shield}` : ''}`;
}
</script>

<template>
  <section class="duel-board" :aria-label="`玩家 ${player} 的棋盘`">
    <header class="board-head">
      <strong>玩家 {{ player }}</strong>
      <span class="shield-strip">
        <em v-for="(amount, x) in grid.shields" :key="x" :class="{ active: draft.guard === x }">
          {{ amount }}
        </em>
      </span>
    </header>
    <div class="board-grid" :aria-busy="disabled" data-testid="duel-board">
      <button
        v-for="(piece, index) in grid.pieces" :key="index" type="button" class="cell"
        :data-cell="index" :data-color="piece?.color" :data-special="piece?.special"
        :aria-label="label(index)"
        :aria-pressed="selectedCells.includes(index)"
        :aria-disabled="disabled || draft.locked"
        :class="{
          selected: selectedCells.includes(index),
          hit: hits.includes(index),
          frost: grid.armor[index] > 0,
          hard: grid.armor[index] > 1,
          guarded: draft.guard === columnOf(index),
        }"
        @click="!disabled && !draft.locked && emit('select', index)"
      >
        <GemTile v-if="piece" :key="piece.id" :piece="piece" />
        <span v-if="grid.armor[index]" class="armor" aria-hidden="true">{{ grid.armor[index] }}</span>
      </button>
    </div>
    <div class="guard-row" role="group" :aria-label="`玩家 ${player} 的预先防护列`">
      <button
        v-for="x in SIZE" :key="x" type="button" class="guard-cell"
        :class="{ chosen: draft.guard === x - 1, ready: grid.shields[x - 1] > 0 }"
        :aria-pressed="draft.guard === x - 1" :disabled="disabled || draft.locked"
        :title="`把第 ${x} 列设为预先防护列（存量防护 ${grid.shields[x - 1]}）`"
        @click="emit('guard', x - 1)"
      >
        <span>{{ x }}</span>
        <small v-if="grid.shields[x - 1]">🛡{{ grid.shields[x - 1] }}</small>
      </button>
    </div>
  </section>
</template>

<style scoped>
.duel-board { background: #131b1e; border: 1px solid var(--line); border-radius: 8px; padding: 10px; }
.board-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 8px; font-size: 13px; }
.shield-strip { display: flex; gap: 3px; font: 10px var(--mono); font-style: normal; }
.shield-strip em { min-width: 18px; text-align: center; padding: 2px 0; border-radius: 3px; background: #22303a; color: var(--muted); }
.shield-strip em.active { background: #4b3f25; color: var(--amber); outline: 1px solid #f0c578; }
.board-grid { display: grid; grid-template: repeat(8, minmax(0,1fr)) / repeat(8, minmax(0,1fr)); gap: clamp(2px, .3vw, 4px); aspect-ratio: 1; }
.cell { display: grid; place-items: center; border: 1px solid #354248; border-radius: 5px; background: #222e34; position: relative; padding: 0; }
.cell:nth-child(2n) { background: #20292e; }
.cell:hover, .cell.selected { border-color: #f0c578; background: #454034; }
.cell.guarded { box-shadow: inset 0 0 0 2px #6fa8c9; }
.cell.frost { border-color: #5f8c9a; background: repeating-linear-gradient(135deg,#354f5b,#354f5b 8px,#2a414a 8px,#2a414a 16px); }
.cell.hard { border-color: #b7e1e9; }
.cell.hit { background: #f3cf74; border-color: #fff1bb; }
.cell.hit .gem { opacity: .38; }
.armor { position: absolute; right: 2px; bottom: 2px; font: 10px var(--mono); color: #f2feff; line-height: 1; }
.guard-row { display: grid; grid-template-columns: repeat(8, 1fr); gap: 4px; margin-top: 8px; }
.guard-cell { border: 1px solid var(--line); background: #1d272c; color: var(--muted); border-radius: 4px; padding: 4px 0; font: 11px var(--mono); display: grid; justify-items: center; gap: 1px; }
.guard-cell small { font-size: 9px; color: #9fd4ee; }
.guard-cell.ready { border-color: #48708a; }
.guard-cell.chosen { border-color: var(--amber); color: var(--amber); background: #3a3120; }
.guard-cell:disabled { opacity: .55; }
</style>
