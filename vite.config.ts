import { defineConfig } from 'vite';

export default defineConfig({
  root: 'src',
  // Rutas relativas: los assets se cargan igual en el WebView de Android/iOS y en un navegador.
  base: './',
  publicDir: 'public',
  build: {
    outDir: '../www',
    emptyOutDir: true,
    target: ['es2020', 'chrome89', 'safari15'],
    sourcemap: false,
  },
  server: {
    host: true,
    port: 5173,
  },
});
