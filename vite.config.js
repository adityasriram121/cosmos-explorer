import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

// Dev-only: POST a data URL to /__shot?name=x to save a screenshot under tests/shots/ (used for automated visual checks).
const shotSink = {
  name: 'shot-sink',
  configureServer(server) {
    server.middlewares.use('/__shot', (req, res) => {
      if (req.method !== 'POST') { res.statusCode = 405; return res.end(); }
      const name = (new URL(req.url, 'http://x').searchParams.get('name') || 'shot').replace(/[^a-z0-9_-]/gi, '');
      let body = '';
      req.on('data', c => body += c);
      req.on('end', () => {
        const m = body.match(/^data:image\/(png|jpeg);base64,(.*)$/);
        if (!m) { res.statusCode = 400; return res.end('bad'); }
        const dir = path.resolve('tests/shots'); fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, `${name}.${m[1] === 'png' ? 'png' : 'jpg'}`), Buffer.from(m[2], 'base64'));
        res.end('ok');
      });
    });
  },
};

export default defineConfig({
  // GitHub Pages serves from /<repo>/ — the deploy workflow sets BASE_PATH.
  base: process.env.BASE_PATH || '/',
  plugins: [shotSink],
  server: { port: 5173, strictPort: true, watch: { ignored: ['**/tests/shots/**', '**/tools/raw/**'] } },
  build: { target: 'esnext', chunkSizeWarningLimit: 4000 },
  esbuild: { target: 'esnext' },
  optimizeDeps: { esbuildOptions: { target: 'esnext' } },
  worker: { format: 'es' },
});
