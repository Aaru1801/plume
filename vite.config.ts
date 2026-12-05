import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
// MapLibre v6 loads its worker as a sibling ES module (import.meta.url), which pre-bundling breaks.
export default defineConfig({ plugins: [vue()], base: './', optimizeDeps: { exclude: ['maplibre-gl'] }, worker: { format: 'es' } });
