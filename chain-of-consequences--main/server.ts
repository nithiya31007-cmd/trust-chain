import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createProtocolApp } from './backend/src/server.ts';

async function startUnifiedServer() {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const app = createProtocolApp();
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      configFile: path.resolve(__dirname, 'vite.config.ts'),
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*all', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT ?? 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`Chain of Consequences server listening on http://0.0.0.0:${port}`);
  });
}

startUnifiedServer().catch((err) => {
  console.error('Failed to start Chain of Consequences server:', err);
  process.exit(1);
});
