import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => {
  // Load .env file. VITE_API_BASE can override the proxy base URL.
  // Leave empty for same-origin (production) or set to http://localhost:3001 for local dev.
  const env = loadEnv(mode, process.cwd(), '');

  return {
    plugins: [react()],
    server: {
      port: 5173,
      strictPort: true,
      // In dev, proxy /api calls to the Express proxy server.
      // The user runs: npm run dev (starts both Vite + node server.js)
      proxy: {
        '/api': {
          target: env.VITE_API_BASE || 'http://localhost:3001',
          changeOrigin: true,
          // If VITE_API_BASE is empty, fall back to localhost:3001 explicitly.
          target: (() => {
            const base = env.VITE_API_BASE || 'http://localhost:3001';
            return base;
          })(),
        },
      },
    },
    build: {
      outDir: 'dist',
      sourcemap: true,
    },
    // Force pdfmake to load as CommonJS through esbuild, avoiding ESM interop bugs.
    optimizeDeps: {
      include: [
        'pdfmake/build/pdfmake',
        'pdfmake/build/vfs_fonts',
      ],
    },
  };
});
