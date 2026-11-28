import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    include: ['test/docker/**/*.test.ts'],
    testTimeout: 900_000,
    hookTimeout: 900_000,
    fileParallelism: false,
    alias: { vscode: new URL('./test/unit/vscode-stub.ts', import.meta.url).pathname },
  },
});
