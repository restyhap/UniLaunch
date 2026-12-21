import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// Tauri 期望固定的本地端口，并忽略 Rust 构建目录以免频繁热更新。
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    watch: {
      ignored: ['**/src-tauri/**'],
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
