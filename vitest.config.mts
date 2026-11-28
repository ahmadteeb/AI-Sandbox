import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    include: ['test/unit/**/*.test.ts'],
    alias: { vscode: new URL('./test/unit/vscode-stub.ts', import.meta.url).pathname },
  },
});
