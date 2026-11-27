import { createSSRApp, h } from 'vue';
import { renderToString } from '@vue/server-renderer';
import DuelArena from '../src/features/duel/ui/DuelArena.vue';

(globalThis as { matchMedia?: typeof window.matchMedia }).matchMedia = ((query: string) => ({
  matches: false, media: query, onchange: null,
  addListener() {}, removeListener() {},
  addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false,
})) as typeof window.matchMedia;

async function main() {
  const html = await renderToString(createSSRApp({ render: () => h(DuelArena) }));

  const checks: [string, boolean][] = [
    ['渲染同屏交易赛标题', html.includes('同屏连锁交易赛')],
    ['渲染两块玩家棋盘', (html.match(/玩家 [AB] 的棋盘/g) ?? []).length === 2],
    ['渲染两个控制面板', (html.match(/玩家 [AB] 控制面板/g) ?? []).length === 2],
    ['包含 64×2 个棋盘格', (html.match(/class="cell(?=[ "])/g) ?? []).length === 128],
    ['包含 8×2 个防护列按钮', (html.match(/guard-cell/g) ?? []).length === 16],
    ['包含共同结算按钮', html.includes('共同结算本轮')],
    ['包含规则提示', html.includes('锁定先后不改变结果')],
  ];

  let failed = 0;
  for (const [name, pass] of checks) {
    if (!pass) { failed++; console.error(`  ✗ ${name}`); }
    else console.log(`  ✓ ${name}`);
  }
  if (failed) {
    console.error(`\nSSR 烟雾测试 ${failed} 项失败`);
    process.exit(1);
  }
  console.log(`\nSSR 烟雾测试全部通过（输出 ${html.length} 字符）`);
}

main();
