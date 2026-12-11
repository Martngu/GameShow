// The Hub: one Durable Object that plays the part of the old Node server (server/index.js).
// It loads the saved files into the in-memory file system, then mounts the whole game (routes + live rooms,
// worker/app.js) on a mini router and mini-io. WebSockets arrive at /ws?a=<json auth>.
// Not run on real Cloudflare yet (see HANDOVER-CLOUDFLARE.md).
import { createVfs } from './vfs.js';
import { setVfs } from './fs-shim.js';
import { createUploadStore } from './upload-store.js';
import { createMiniIo } from './mini-io.js';
import { createApp } from './mini-router.js';
import { createGame } from './app.js';
import { seedShows } from './seed.js';
import meowneyTime from '../seed/games/meowney-time.json' with { type: 'json' };
import sampleShow from '../seed/games/sample-show.json' with { type: 'json' };
import newShow from '../seed/games/new-show-1afb66.json' with { type: 'json' };

const PREFIX = 'vfs:';

export class Hub {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.io = createMiniIo();
    this.app = createApp();
    this.uploads = createUploadStore(state.storage);
    this.ready = state.blockConcurrencyWhile(async () => {
      const saved = await state.storage.list({ prefix: PREFIX });
      const initial = new Map([...saved].map(([key, value]) => [key.slice(PREFIX.length), value]));
      this.vfs = createVfs({
        initial,
        persist: (op, path, value) => (op === 'set' ? state.storage.put(PREFIX + path, value) : state.storage.delete(PREFIX + path)),
      });
      setVfs(this.vfs);
      if (seedShows(this.vfs.sync, '/games', { 'meowney-time': meowneyTime, 'sample-show': sampleShow, 'new-show-1afb66': newShow })) console.log('Added bundled shows.');
      this.game = createGame({ app: this.app, io: this.io, uploads: this.uploads, env });
    });
  }

  async fetch(request) {
    await this.ready;
    const url = new URL(request.url);
    if (url.pathname === '/ws' && request.headers.get('Upgrade') === 'websocket') {
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      server.accept();
      let auth = {};
      try {
        auth = JSON.parse(url.searchParams.get('a') ?? '{}');
      } catch {
        /* an empty auth object is refused by the room check */
      }
      this.io.accept(server, auth);
      return new Response(null, { status: 101, webSocket: client });
    }
    return this.app.handle(request, { ip: request.headers.get('cf-connecting-ip') ?? '' });
  }
}
