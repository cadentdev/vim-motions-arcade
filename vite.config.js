import { defineConfig } from 'vite';

export default defineConfig({
  // Development server configuration
  server: {
    port: 3000,
    open: true, // Auto-open browser on dev server start
  },

  // Build configuration
  build: {
    outDir: 'dist',
    sourcemap: true, // Enable source maps for debugging
    minify: 'esbuild',
    target: 'es2022',
    rollupOptions: {
      // The original game plus the arcade prototypes under games/
      input: {
        main: 'index.html',
        arcade: 'games/index.html',
        'hop-count': 'games/hop-count/index.html',
        'ledge-runner': 'games/ledge-runner/index.html',
      },
    },
  },

  // Base public path
  base: './',
});
