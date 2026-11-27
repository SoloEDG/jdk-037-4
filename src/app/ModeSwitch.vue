<script setup lang="ts">
import { Gamepad2, Swords } from 'lucide-vue-next';

const props = defineProps<{ mode: 'solo' | 'duel' }>();
const emit = defineEmits<{ switch: [mode: 'solo' | 'duel'] }>();
void props;
</script>

<template>
  <div class="mode-switch" role="tablist" aria-label="游戏模式">
    <button type="button" role="tab" :class="{ active: mode === 'solo' }" :aria-selected="mode === 'solo'" @click="emit('switch', 'solo')">
      <Gamepad2 :size="15" />单机开采
    </button>
    <button type="button" role="tab" :class="{ active: mode === 'duel' }" :aria-selected="mode === 'duel'" @click="emit('switch', 'duel')">
      <Swords :size="15" />同屏交易赛
    </button>
  </div>
</template>

<style scoped>
.mode-switch { display: inline-flex; border: 1px solid var(--line); border-radius: 6px; overflow: hidden; }
.mode-switch button { display: inline-flex; align-items: center; gap: 5px; background: #202b2f; color: var(--muted); border: 0; padding: 6px 11px; font-size: 12px; }
.mode-switch button + button { border-left: 1px solid var(--line); }
.mode-switch button.active { background: var(--amber); color: #222021; font-weight: 700; }
</style>
