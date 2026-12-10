// A small Express-like router for Cloudflare. It supports what server/index.js uses:
// app.get/post/put/delete(path, ...handlers), app.use([prefix], ...handlers), error handlers (4 args),
// req.params/query/body/get()/method/path, res.status().json()/send()/set()/end(), json() and raw() body parsers.
const MAX_BODY = 16 * 1024 * 1024;

const parseLimit = (limit, fallback) => {
  const m = /^(\d+(?:\.\d+)?)\s*(b|kb|mb)?$/i.exec(String(limit ?? ''));
  if (!m) return fallback;
  return Math.floor(Number(m[1]) * { b: 1, kb: 1024, mb: 1024 * 1024 }[(m[2] ?? 'b').toLowerCase()]);
};

export const json = ({ limit = '100kb' } = {}) => (req, res, next) => {
  const max = parseLimit(limit, 100 * 1024);
  if (req.rawBody.length > max) return res.status(413).json({ error: 'That request is too large.' });
  req.body = {};
  if (req.rawBody.length && /json/i.test(req.get('content-type') ?? '')) {
    try {
      req.body = JSON.parse(new TextDecoder().decode(req.rawBody));
    } catch {
      return res.status(400).json({ error: 'That request could not be read.' });
    }
  }
  return next();
};

export const raw = ({ limit = '100kb' } = {}) => (req, res, next) => {
  const max = parseLimit(limit, 100 * 1024);
  if (req.rawBody.length > max) return res.status(413).json({ error: 'That file is too large.' });
  req.body = Buffer.from(req.rawBody);
  return next();
};

const compile = (pattern) => {
  const names = [];
  const source = pattern
    .split('/')
    .map((part) => {
      if (part.startsWith(':')) {
        names.push(part.slice(1));
        return '([^/]+)';
      }
      return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    })
    .join('/');
  const regex = new RegExp(`^${source}/?$`);
  return (path) => {
    const m = regex.exec(path);
    return m ? Object.fromEntries(names.map((n, i) => [n, decodeURIComponent(m[i + 1])])) : null;
  };
};

export function createApp() {
  const layers = [];
  const addRoute = (method, pattern, handlers) => layers.push({ method, match: compile(pattern), handlers: handlers.flat() });
  const app = {
    get: (p, ...h) => addRoute('GET', p, h),
    post: (p, ...h) => addRoute('POST', p, h),
    put: (p, ...h) => addRoute('PUT', p, h),
    delete: (p, ...h) => addRoute('DELETE', p, h),
    use(...args) {
      const prefixes = typeof args[0] === 'string' ? [args.shift()] : Array.isArray(args[0]) ? args.shift() : [''];
      const handlers = args.flat();
      const match = (path) => (prefixes.some((p) => !p || path === p || path.startsWith(`${p}/`)) ? {} : null);
      layers.push({ method: null, match, handlers });
    },
    /** Handles one Request and always returns a Response. `ip` is the visitor's address. */
    async handle(request, { ip = '' } = {}) {
      const url = new URL(request.url);
      const headers = {};
      let status = 200;
      let body = null;
      let done;
      const finished = new Promise((resolve) => (done = resolve));
      let sent = false;
      const finish = (data) => {
        if (sent) return;
        sent = true;
        body = data;
        done();
      };
      const res = {
        status(n) {
          status = n;
          return res;
        },
        set(a, b) {
          if (typeof a === 'string') headers[a.toLowerCase()] = b;
          else for (const [k, v] of Object.entries(a)) headers[k.toLowerCase()] = v;
          return res;
        },
        json(value) {
          headers['content-type'] = 'application/json; charset=utf-8';
          finish(JSON.stringify(value));
          return res;
        },
        send(value) {
          if (typeof value === 'string' && !headers['content-type']) headers['content-type'] = 'text/html; charset=utf-8';
          finish(value);
          return res;
        },
        end() {
          finish(null);
          return res;
        },
      };
      const req = {
        method: request.method,
        path: url.pathname,
        query: Object.fromEntries(url.searchParams),
        params: {},
        body: {},
        ip,
        socket: { remoteAddress: ip },
        headers: Object.fromEntries(request.headers),
        get: (name) => request.headers.get(name) ?? (String(name).toLowerCase() === 'host' ? url.host : undefined),
        rawBody: new Uint8Array(0),
      };
      if (!['GET', 'HEAD'].includes(request.method)) {
        const buf = new Uint8Array(await request.arrayBuffer());
        if (buf.length > MAX_BODY) return new Response('{"error":"That request is too large."}', { status: 413, headers: { 'content-type': 'application/json' } });
        req.rawBody = buf;
      }
      const run = async () => {
        let error = null;
        for (const layer of layers) {
          if (sent) break;
          if (layer.method && layer.method !== req.method) continue;
          const params = layer.match(req.path);
          if (!params) continue;
          Object.assign(req.params, params);
          for (const handler of layer.handlers) {
            if (sent) break;
            const isError = handler.length === 4;
            if (Boolean(error) !== isError) continue;
            let advanced = false;
            try {
              await new Promise((resolve, reject) => {
                const next = (e) => {
                  advanced = true;
                  if (e) reject(e);
                  else resolve();
                };
                const out = isError ? handler(error, req, res, next) : handler(req, res, next);
                if (out && typeof out.then === 'function') out.then(() => resolve(), reject);
                else resolve();
              });
              error = null;
            } catch (e) {
              error = e;
            }
            if (!advanced && !sent && !error) break; // a handler that neither answered nor called next
          }
        }
        if (error && !sent) {
          console.error('Request failed:', error);
          res.status(error.status ?? 500).json({ error: error.expose ? error.message : 'Something went wrong on the server.' });
        }
        if (!sent) res.status(404).json({ error: 'Not found.' });
      };
      run().catch((e) => {
        console.error('Router crashed:', e);
        res.status(500).json({ error: 'Something went wrong on the server.' });
      });
      await finished;
      const forbidsBody = status === 204 || status === 304 || request.method === 'HEAD';
      return new Response(forbidsBody ? null : body, { status, headers });
    },
  };
  return app;
}
