// Node.js entry point: wraps the web-standard handler in app.mjs in node:http.
import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.mjs';
import { FileStore } from './store.mjs';

export { isBot } from './app.mjs';

/**
 * @param {{port?: number, host?: string, store?: any, publicUrl?: string, trustProxy?: boolean, now?: () => number}} [opts]
 */
export async function startServer({ port = 3000, host = '0.0.0.0', trustProxy = false, ...opts } = {}) {
  const store = opts.store ?? new FileStore({ now: opts.now });
  const app = createApp({ ...opts, store });
  const server = createServer(async (req, res) => {
    try {
      const proto = trustProxy && req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
      const hostHeader = String(req.headers.host ?? 'localhost').replace(/[^a-zA-Z0-9.:\-\[\]]/g, '') || 'localhost';
      const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
      const request = new Request(`${proto}://${hostHeader}${req.url}`, {
        method: req.method,
        headers: Object.entries(req.headers).flatMap(([k, v]) => (Array.isArray(v) ? v.map((x) => [k, x]) : v === undefined ? [] : [[k, v]])),
        body: hasBody ? Readable.toWeb(req) : undefined,
        duplex: hasBody ? 'half' : undefined,
      });
      const ip = (trustProxy ? String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim() : '') || req.socket.remoteAddress || '?';
      const response = await app.fetch(request, { ip });
      res.writeHead(response.status, Object.fromEntries(response.headers));
      if (response.body) for await (const chunk of response.body) res.write(chunk);
      res.end();
    } catch (e) {
      console.error(e);
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain' });
      res.end('Internal error');
    }
  });
  server.headersTimeout = 10_000;
  server.requestTimeout = 15_000;
  await new Promise((resolve) => server.listen(port, host, resolve));
  return { server, app, store };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const store = await new FileStore({ file: process.env.DATA_FILE ?? path.join(process.cwd(), 'data', 'runs.json') }).load();
  const { server } = await startServer({
    port: Number(process.env.PORT ?? 3000),
    publicUrl: process.env.PUBLIC_URL,
    trustProxy: process.env.TRUST_PROXY === '1',
    store,
  });
  console.log(`Agent Trap listening on http://localhost:${server.address().port}`);
  const stop = async () => {
    await store.flush();
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
