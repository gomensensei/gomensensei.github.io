let library;
function loadPeer() {
  if (window.Peer) return Promise.resolve();
  if (!library)
    library = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "./vendor/peerjs.min.js";
      script.onload = resolve;
      script.onerror = () => {
        library = null;
        reject(Error("network"));
      };
      document.head.append(script);
    });
  return library;
}
const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const makeCode = () =>
  Array.from(
    crypto.getRandomValues(new Uint8Array(6)),
    (n) => alphabet[n % 32],
  ).join("");
// Deploy `akb-song-quiz/relay-worker` to Cloudflare Workers and set its `wss://...workers.dev` URL here.
// When blank or unreachable, `connectRoom` automatically falls back to PeerJS WebRTC.
export const RELAY_URL = "wss://tool48-quiz-relay.gomensensei-bot.workers.dev";

const ICE_SERVERS = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
  { urls: "stun:stun.cloudflare.com:3478" },
];

function resolveRelayUrl() {
  try {
    const param = new URLSearchParams(location.search).get("relay");
    if (param && /^wss?:\/\//i.test(param)) return param.replace(/\/+$/, "");
  } catch {}
  return RELAY_URL.replace(/\/+$/, "");
}

function connectRelayRoom(
  relayBase,
  { host, code, limit, onData, onSeats, onFailure, locked, signal },
) {
  return new Promise((resolve, reject) => {
    const guests = new Set();
    let ws = null;
    let closed = false;
    let settled = false;
    let wsConnected = false;
    let seat = host ? 0 : null;
    let retries = 0;
    let pingTimer = null;
    const timers = new Set();

    function later(f, ms) {
      const t = setTimeout(() => {
        timers.delete(t);
        f();
      }, ms);
      timers.add(t);
      return t;
    }

    function close() {
      if (closed) return;
      closed = true;
      clearInterval(pingTimer);
      for (const t of timers) clearTimeout(t);
      try {
        ws?.close(1000);
      } catch {}
    }
    signal.addEventListener("abort", close, { once: true });

    const timeout = later(() => fail("network"), 12000);

    function fail(reason, fromRelay = wsConnected) {
      if (closed) return;
      close();
      if (!settled) {
        settled = true;
        const err = Error(reason);
        err.fromRelay = fromRelay;
        reject(err);
      } else {
        onFailure(reason);
      }
    }

    function sendRaw(obj) {
      if (ws?.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(obj));
      }
    }

    const room = {
      code,
      host,
      get seat() {
        return seat;
      },
      get seats() {
        return [0, ...guests].sort((a, b) => a - b);
      },
      close,
      send(msg) {
        sendRaw(msg);
      },
      broadcast(msg) {
        sendRaw({ __broadcast: true, data: msg });
      },
    };

    function emitSeats() {
      const ids = room.seats;
      room.broadcast({ type: "seats", ids });
      onSeats(ids);
    }

    function openSocket() {
      if (closed) return;
      const endpoint =
        relayBase +
        "/room/" +
        encodeURIComponent(code) +
        "?role=" +
        (host ? "host&limit=" + encodeURIComponent(limit) : "guest");
      const sock = new WebSocket(endpoint);
      ws = sock;

      sock.onopen = () => {
        wsConnected = true;
        clearInterval(pingTimer);
        pingTimer = setInterval(() => {
          if (sock.readyState === WebSocket.OPEN) sock.send('{"__ping":1}');
        }, 20000);
      };

      sock.onmessage = (ev) => {
        if (closed || ws !== sock || typeof ev.data !== "string") return;
        let m;
        try {
          m = JSON.parse(ev.data);
        } catch {
          return;
        }
        if (!m || typeof m !== "object" || m.__pong) return;

        if (m.type === "__error") {
          if (
            !host &&
            seat === null &&
            m.reason === "unavailable" &&
            retries < 3
          ) {
            retries++;
            try {
              sock.close();
            } catch {}
            later(openSocket, 1500);
            return;
          }
          fail(m.reason === "collision" ? "collision" : "network");
          return;
        }

        if (host) {
          if (m.type === "__open") {
            if (!settled) {
              settled = true;
              clearTimeout(timeout);
              resolve(room);
              onSeats([0]);
            }
            return;
          }
          if (typeof m.__peer_open === "number") {
            const id = m.__peer_open;
            if (locked()) {
              sendRaw({ __kick: id, data: { type: "full" } });
              return;
            }
            guests.add(id);
            sendRaw({ __to: id, data: { type: "seat", id } });
            emitSeats();
            return;
          }
          if (typeof m.__peer_close === "number") {
            const id = m.__peer_close;
            if (!guests.has(id)) return;
            guests.delete(id);
            if (locked()) fail("left");
            else emitSeats();
            return;
          }
          if (typeof m.__from === "number" && m.data && typeof m.data === "object") {
            onData(m.__from, m.data);
          }
          return;
        }

        if (m.type === "full") return fail("full");
        if (m.type === "seat" && seat === null) {
          seat = m.id;
          settled = true;
          clearTimeout(timeout);
          resolve(room);
          return;
        }
        if (m.type === "seats") {
          onSeats(m.ids);
          return;
        }
        onData(0, m);
      };

      sock.onclose = () => {
        if (closed || ws !== sock) return;
        fail(settled && seat !== null ? "left" : "network");
      };

      sock.onerror = () => {
        if (closed || ws !== sock) return;
        console.warn("[room] relay ws error");
      };
    }

    openSocket();
  });
}

export async function connectRoom(opts) {
  const relayBase = resolveRelayUrl();
  if (relayBase) {
    try {
      return await connectRelayRoom(relayBase, opts);
    } catch (err) {
      if (
        opts.signal.aborted ||
        err.fromRelay ||
        err.message === "full" ||
        err.message === "collision"
      ) {
        throw err;
      }
      console.warn("[room] relay unreachable, falling back to PeerJS:", err.message);
    }
  }
  return connectPeerRoom(opts);
}

async function connectPeerRoom({
  host,
  code,
  limit,
  onData,
  onSeats,
  onFailure,
  locked,
  signal,
}) {
  await loadPeer();
  if (signal.aborted) throw Error("closed");
  const peer = new Peer(host ? "tool48-music-v3-" + code : undefined, {
    secure: true,
    debug: 0,
    config: { iceServers: ICE_SERVERS },
  });
  const links = new Map();
  let closed = false,
    opened = false,
    seat = host ? 0 : null,
    guestRetries = 0;
  const timers = new Set();
  function later(f, ms) {
    const t = setTimeout(() => {
      timers.delete(t);
      f();
    }, ms);
    timers.add(t);
    return t;
  }
  const onVisible = () => {
    if (
      !document.hidden &&
      !closed &&
      !peer.destroyed &&
      peer.disconnected
    ) {
      try {
        peer.reconnect();
      } catch {}
    }
  };
  document.addEventListener("visibilitychange", onVisible);
  function close() {
    if (closed) return;
    closed = true;
    document.removeEventListener("visibilitychange", onVisible);
    for (const t of timers) clearTimeout(t);
    links.forEach((c) => c.close());
    peer.destroy();
  }
  signal.addEventListener("abort", close, { once: true });
  const ready = new Promise((resolve, reject) => {
    const timeout = later(() => fail("network"), 25000);
    function fail(reason) {
      if (closed) return;
      close();
      reject(Error(reason));
      onFailure(reason);
    }
    function sendTo(id, msg) {
      const c = links.get(id);
      if (c?.open) c.send(msg);
    }
    function rejectGuest(c) {
      c.send({ type: "full" });
      later(() => c.close(), 250);
    }
    const room = {
      code,
      host,
      get seat() {
        return seat;
      },
      get seats() {
        return [0, ...links.keys()].sort((a, b) => a - b);
      },
      close,
      send(msg) {
        sendTo(0, msg);
      },
      broadcast(msg) {
        links.forEach((c) => {
          if (c.open) c.send(msg);
        });
      },
    };
    function emitSeats() {
      const ids = room.seats;
      room.broadcast({ type: "seats", ids });
      onSeats(ids);
    }
    function connectGuest() {
      if (closed || host || seat !== null) return;
      const old = links.get(0);
      if (old) {
        try {
          old.close();
        } catch {}
      }
      const conn = peer.connect("tool48-music-v3-" + code, {
        reliable: true,
        serialization: "json",
      });
      links.set(0, conn);
      conn.on("data", (m) => {
        if (closed || links.get(0) !== conn || !m || typeof m !== "object")
          return;
        if (m.type === "full") return fail("full");
        if (m.type === "seat" && seat === null) {
          seat = m.id;
          clearTimeout(timeout);
          resolve(room);
          return;
        }
        if (m.type === "seats") {
          onSeats(m.ids);
          return;
        }
        onData(0, m);
      });
      conn.on("close", () => {
        if (links.get(0) !== conn) return;
        fail(seat === null ? "network" : "left");
      });
      conn.on("error", (err) => {
        if (links.get(0) !== conn) return;
        console.warn("[room] conn error:", err?.type || err);
        fail("network");
      });
    }
    peer.on("error", (e) => {
      if (closed) return;
      console.warn("[room] peer error:", e?.type, e?.message);
      if (
        !host &&
        seat === null &&
        e?.type === "peer-unavailable" &&
        guestRetries < 3
      ) {
        guestRetries++;
        later(connectGuest, 1800);
        return;
      }
      fail(e.type === "unavailable-id" ? "collision" : "network");
    });
    peer.on("disconnected", () => {
      if (closed || peer.destroyed) return;
      // Only signaling WebSocket dropped (common when switching apps on iOS);
      // keep active WebRTC DataChannels alive and attempt to reconnect signaling.
      try {
        peer.reconnect();
      } catch {
        if (!links.size && seat === null) fail("network");
      }
    });
    peer.on("open", () => {
      if (opened) return;
      opened = true;
      if (host) {
        clearTimeout(timeout);
        resolve(room);
        onSeats([0]);
        return;
      }
      connectGuest();
    });
    peer.on("connection", (c) => {
      if (!host) {
        c.close();
        return;
      }
      let id = null;
      c.on("open", () => {
        if (closed) return c.close();
        if (locked()) return rejectGuest(c);
        for (let i = 1; i < limit; i++)
          if (!links.has(i)) {
            id = i;
            break;
          }
        if (id === null) return rejectGuest(c);
        links.set(id, c);
        c.send({ type: "seat", id });
        emitSeats();
      });
      c.on("data", (m) => {
        if (
          !closed &&
          id !== null &&
          links.get(id) === c &&
          m &&
          typeof m === "object"
        )
          onData(id, m);
      });
      const gone = () => {
        if (closed || id === null || links.get(id) !== c) return;
        links.delete(id);
        if (locked()) fail("left");
        else emitSeats();
      };
      c.on("close", gone);
      c.on("error", gone);
    });
  });
  return ready;
}
