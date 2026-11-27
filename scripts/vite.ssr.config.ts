import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

// 仅用于 scripts/ssr-smoke.ts 的服务端渲染烟雾测试。
export default defineConfig({
  plugins: [vue()],
  build: { ssr: true, outDir: 'node_modules/.cache/ssr', emptyOutDir: true },
});
