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
export async function connectRoom({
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
  });
  const links = new Map();
  let closed = false,
    seat = host ? 0 : null;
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
    peer.on("error", (e) => {
      if (!closed) fail(e.type === "unavailable-id" ? "collision" : "network");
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
      if (host) {
        clearTimeout(timeout);
        resolve(room);
        onSeats([0]);
        return;
      }
      const conn = peer.connect("tool48-music-v3-" + code, {
        reliable: true,
        serialization: "json",
      });
      links.set(0, conn);
      conn.on("data", (m) => {
        if (closed || !m || typeof m !== "object") return;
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
      conn.on("close", () => fail(seat === null ? "network" : "left"));
      conn.on("error", () => fail("network"));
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
