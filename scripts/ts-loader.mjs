/**
 * 仅用于 Node 直跑 TS 测试的解析钩子：
 * 为无扩展名的相对路径补 .ts，让 --experimental-strip-types 能解析项目源码。
 */
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('./') || specifier.startsWith('../')) {
    if (/\.[cm]?[jt]sx?$/.test(specifier)) return nextResolve(specifier, context);
    const base = new URL(specifier, context.parentURL);
    const candidates = [`${base.href}.ts`, `${base.href}/index.ts`, base.href];
    for (const href of candidates) {
      if (existsSync(fileURLToPath(href))) {
        return { url: href, shortCircuit: true };
      }
    }
    throw new Error(`测试解析器找不到模块：${specifier}（自 ${context.parentURL}）`);
  }
  return nextResolve(specifier, context);
}

// 引擎测试不渲染组件，把 .vue 模块替换为空对象。
export async function load(url, context, nextLoad) {
  if (url.endsWith('.vue')) {
    return { format: 'module', source: 'export default {};', shortCircuit: true };
  }
  return nextLoad(url, context);
}
