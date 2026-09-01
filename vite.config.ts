import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative base so the build works from any static host path (GitHub Pages sub-path included).
  base: './',
  build: {
    target: 'es2022',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three'],
        },
      },
    },
  },
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
});
