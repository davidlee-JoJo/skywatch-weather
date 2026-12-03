import { defineConfig } from 'vite';

export default defineConfig({
  // Relative base makes the build work from any GitHub Pages repository path.
  base: './',
  server: {
    host: '127.0.0.1',
    port: 5173,
  },
  // MapLibre ships its own web worker. Pre-bundling it through Vite's dep
  // optimizer breaks the worker URL (504 in dev), so serve the package as-is.
  optimizeDeps: {
    exclude: ['maplibre-gl'],
  },
  worker: {
    format: 'es',
  },
  build: {
    target: 'es2022',
    sourcemap: false,
  },
});
