import {defineConfig} from 'vitest/config';

export default defineConfig({
  // 打包时由 build.mjs 填入
  define: {OPEN_SHADOW: 'true'},
  test: {include: ['test/**/*.test.ts'], environment: 'node', testTimeout: 10_000}
});
