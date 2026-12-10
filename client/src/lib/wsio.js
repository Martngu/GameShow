// A tiny stand-in for socket.io-client, built on plain WebSockets. It speaks the wire format of
// worker/mini-io.js (see the top of that file) and offers just what client/src/lib/socket.js uses:
//   io({ auth })  ->  socket with on(event, fn), emit(event, data, ack?), timeout(ms).emit(event, data, cb),
//                     connect(), disconnect(), connected
// Events fired locally: 'connect', 'disconnect', 'connect_error' (with an Error), plus every server event.
// Reconnects by itself with a growing delay, except after the server refused the connection on purpose
// (bad room code or key): then it stops and reports 'connect_error' once, like socket.io does.
// Nothing is queued while offline: a late buzz would be unfair, so emit() on a closed socket is dropped.

export function wsUrl(auth, location = globalThis.location) {
  const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${scheme}//${location.host}/ws?a=${encodeURIComponent(JSON.stringify(auth ?? {}))}`;
}

export function io({
  auth = {},
  url,
  location = globalThis.location,
  WebSocketImpl = globalThis.WebSocket,
  reconnectionDelay = 250,
  reconnectionDelayMax = 2000,
  random = Math.random,
} = {}) {
  const handlers = new Map(); // event -> fn[]
  const pending = new Map(); // ack id -> fn(reply)
  let ws = null;
  let connected = false;
  let wanted = false; // true between connect() and disconnect()
  let refused = false; // server said no on purpose: do not retry
  let attempts = 0;
  let retryTimer = null;
  let nextAck = 1;

  const fire = (event, ...args) => {
    for (const fn of [...(handlers.get(event) ?? [])]) {
      try {
        fn(...args);
      } catch (error) {
        console.error(`handler for "${event}" failed`, error);
      }
    }
  };

  const scheduleRetry = () => {
    if (!wanted || refused || retryTimer) return;
    const base = Math.min(reconnectionDelayMax, reconnectionDelay * 2 ** attempts);
    attempts += 1;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      open();
    }, base * (0.75 + random() * 0.5));
  };

  function open() {
    if (!wanted || ws) return;
    let mine;
    try {
      mine = new WebSocketImpl(url ?? wsUrl(auth, location));
    } catch {
      fire('connect_error', new Error('websocket error'));
      scheduleRetry();
      return;
    }
    ws = mine;

    mine.addEventListener('message', (event) => {
      if (ws !== mine) return;
      let msg;
      try {
        msg = JSON.parse(typeof event.data === 'string' ? event.data : '');
      } catch {
        return;
      }
      if (msg?.x === 'connected') {
        connected = true;
        attempts = 0;
        fire('connect');
      } else if (msg?.x === 'connect_error') {
        refused = true;
        fire('connect_error', new Error(String(msg.d)));
      } else if (msg?.a !== undefined) {
        const ack = pending.get(msg.a);
        pending.delete(msg.a);
        ack?.(msg.d);
      } else if (typeof msg?.e === 'string') {
        fire(msg.e, msg.d);
      }
    });

    const ended = () => {
      if (ws !== mine) return; // an old socket closing after we already moved on
      ws = null;
      const wasConnected = connected;
      connected = false;
      if (wasConnected) fire('disconnect', 'transport close');
      else if (!refused) fire('connect_error', new Error('websocket error'));
      scheduleRetry();
    };
    mine.addEventListener('close', ended);
    mine.addEventListener('error', () => {
      // A 'close' always follows an 'error' in browsers; make sure of it for odd implementations.
      try {
        mine.close();
      } catch {
        /* already closed */
      }
    });
  }

  const sendFrame = (event, data, ack) => {
    if (!connected || !ws) return false;
    const frame = { e: event, d: data };
    if (ack) {
      frame.i = nextAck++;
      pending.set(frame.i, ack);
    }
    try {
      ws.send(JSON.stringify(frame));
      return true;
    } catch {
      if (frame.i !== undefined) pending.delete(frame.i);
      return false;
    }
  };

  const socket = {
    get connected() {
      return connected;
    },
    on(event, fn) {
      if (!handlers.has(event)) handlers.set(event, []);
      handlers.get(event).push(fn);
      return socket;
    },
    off(event, fn) {
      const list = handlers.get(event);
      if (list) handlers.set(event, fn ? list.filter((f) => f !== fn) : []);
      return socket;
    },
    emit(event, data, ack) {
      sendFrame(event, data, typeof ack === 'function' ? ack : undefined);
      return socket;
    },
    /** Like socket.io: socket.timeout(ms).emit(event, data, (error, reply) => ...). */
    timeout(ms) {
      return {
        emit(event, data, cb) {
          let done = false;
          const finish = (error, reply) => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            cb(error, reply);
          };
          const timer = setTimeout(() => finish(new Error('timeout')), ms);
          if (!sendFrame(event, data, (reply) => finish(null, reply))) finish(new Error('not connected'));
        },
      };
    },
    connect() {
      if (wanted) {
        // A phone that just woke up should not wait for the backoff timer.
        if (!ws && !refused) {
          clearTimeout(retryTimer);
          retryTimer = null;
          open();
        }
        return socket;
      }
      wanted = true;
      refused = false;
      attempts = 0;
      open();
      return socket;
    },
    disconnect() {
      wanted = false;
      clearTimeout(retryTimer);
      retryTimer = null;
      pending.clear();
      const old = ws;
      const was = connected;
      ws = null;
      connected = false;
      try {
        old?.close(1000, 'bye');
      } catch {
        /* already closed */
      }
      if (was) fire('disconnect', 'io client disconnect');
      return socket;
    },
  };

  socket.connect();
  return socket;
}
