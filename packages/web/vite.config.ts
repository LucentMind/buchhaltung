import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: {
    port: Number(process.env['BUCHHALTUNG_WEB_PORT'] ?? 5173),
    strictPort: true,
    proxy: { '/api': process.env['BUCHHALTUNG_API'] ?? 'http://127.0.0.1:3737' },
  },
  build: { outDir: 'dist', emptyOutDir: true },
});
