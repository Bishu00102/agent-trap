// Cloudflare Workers entry point. Needs a D1 binding named DB (see wrangler.toml).
import { createApp } from './app.mjs';
import { D1Store } from './d1store.mjs';

let app;

export default {
  async fetch(request, env) {
    app ??= createApp({ store: new D1Store(env.DB), publicUrl: env.PUBLIC_URL || undefined });
    // Used only for in-memory rate limiting; never stored.
    const ip = request.headers.get('cf-connecting-ip') ?? '?';
    return app.fetch(request, { ip });
  },
};
