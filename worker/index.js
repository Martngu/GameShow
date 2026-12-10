// Cloudflare Worker entry. Everything dynamic goes to the single Hub Durable Object.
import { Hub } from './hub.js';

export { Hub };

export default {
  async fetch(request, env) {
    const hub = env.HUB.get(env.HUB.idFromName('main'));
    const response = await hub.fetch(request);
    // /uploads/<file> not stored by the Hub: try the bundled sample pictures in the static files.
    if (response.status === 404 && response.headers.get('x-fallback') === 'assets' && env.ASSETS) return env.ASSETS.fetch(request);
    return response;
  },
};
