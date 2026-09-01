import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative base so the build works from any static host path (GitHub Pages sub-path included).
  base: './',
  build: {
    target: 'es2022',
    sourcemap: false,
    // three.js ships as one lazily-loaded chunk (~130 kB gzip); the page paints before it is fetched.
    chunkSizeWarningLimit: 600,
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
