// A small stand-in for the parts of socket.io that server/index.js uses, built on plain WebSockets so it
// runs inside a Cloudflare Durable Object. Wire format (JSON text frames):
//   client -> server  { e: event, d: data, i?: ackId }
//   server -> client  { e: event, d: data }   |   { a: ackId, d: reply }   |   { x: 'connected' }   |   { x: 'connect_error', d: message }
// `ws` is anything with send(text), close(), addEventListener('message'|'close'|'error', fn).
export function createMiniIo() {
  const middlewares = [];
  const connectionHandlers = [];
  const all = new Set();
  const rooms = new Map(); // room name -> Set<socket>
  let nextId = 1;

  const members = (names) => {
    const out = new Set();
    for (const name of names) for (const s of rooms.get(name) ?? []) out.add(s);
    return out;
  };

  class Socket {
    constructor(ws, auth) {
      this.id = `s${nextId++}`;
      this.ws = ws;
      this.data = {};
      this.handshake = { auth };
      this.rooms = new Set();
      this.closed = false;
      this.handlers = new Map();
      this.onDisconnect = [];
    }
    join(room) {
      this.rooms.add(room);
      if (!rooms.has(room)) rooms.set(room, new Set());
      rooms.get(room).add(this);
    }
    on(event, fn) {
      if (event === 'disconnect') this.onDisconnect.push(fn);
      else this.handlers.set(event, fn);
    }
    emit(event, data) {
      if (this.closed) return;
      try {
        this.ws.send(JSON.stringify({ e: event, d: data }));
      } catch {
        this.cleanup();
      }
    }
    disconnect() {
      if (this.closed) return;
      try {
        this.ws.close(1000, 'bye');
      } catch {
        /* already closed */
      }
      this.cleanup();
    }
    cleanup() {
      if (this.closed) return;
      this.closed = true;
      for (const room of this.rooms) {
        const set = rooms.get(room);
        set?.delete(this);
        if (set && !set.size) rooms.delete(room);
      }
      all.delete(this);
      for (const fn of this.onDisconnect) {
        try {
          fn();
        } catch (error) {
          console.error('disconnect handler failed', error);
        }
      }
    }
    receive(text) {
      let msg;
      try {
        msg = JSON.parse(text);
      } catch {
        return;
      }
      const handler = typeof msg?.e === 'string' ? this.handlers.get(msg.e) : null;
      if (!handler) return;
      const ack = msg.i === undefined ? undefined : (reply) => {
        if (!this.closed) {
          try {
            this.ws.send(JSON.stringify({ a: msg.i, d: reply }));
          } catch {
            this.cleanup();
          }
        }
      };
      handler(msg.d, ack);
    }
  }

  const chain = (names = new Set()) => ({
    to: (...more) => chain(new Set([...names, ...more.flat()])),
    in: (...more) => chain(new Set([...names, ...more.flat()])),
    emit(event, data) {
      for (const s of members(names)) s.emit(event, data);
    },
    disconnectSockets() {
      for (const s of members(names)) s.disconnect();
    },
  });

  const io = {
    use: (fn) => middlewares.push(fn),
    on(event, fn) {
      if (event === 'connection') connectionHandlers.push(fn);
    },
    to: (...names) => chain().to(...names),
    in: (...names) => chain().in(...names),
    socketsIn: (name) => [...(rooms.get(name) ?? [])],
    get size() {
      return all.size;
    },
    /** Takes a freshly opened WebSocket and the auth object the client sent. */
    accept(ws, auth = {}) {
      const socket = new Socket(ws, auth);
      let index = 0;
      const refuse = (message) => {
        try {
          ws.send(JSON.stringify({ x: 'connect_error', d: String(message) }));
          ws.close(1000, 'refused');
        } catch {
          /* ignore */
        }
      };
      const step = (error) => {
        if (error) return refuse(error.message ?? error);
        const middleware = middlewares[index++];
        if (middleware) {
          try {
            return middleware(socket, step);
          } catch (thrown) {
            return refuse(thrown.message);
          }
        }
        all.add(socket);
        ws.addEventListener('message', (event) => socket.receive(typeof event.data === 'string' ? event.data : ''));
        ws.addEventListener('close', () => socket.cleanup());
        ws.addEventListener('error', () => socket.cleanup());
        ws.send(JSON.stringify({ x: 'connected' }));
        for (const fn of connectionHandlers) fn(socket);
        return undefined;
      };
      step();
      return socket;
    },
  };
  return io;
}
