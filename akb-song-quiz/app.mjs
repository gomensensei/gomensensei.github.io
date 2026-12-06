import {
  recordings as rawLibrary,
  quizSongs as library,
  matches,
  relatedHits,
} from "./songs.mjs";
import {
  CATEGORIES,
  KICKOFF_2027_URL,
  filterByCategory,
} from "./categories.mjs";
import { createGame, sections } from "./engine.mjs";
import { createCluePlayer, getItunesMeta } from "./sound.mjs";
import { languages, locale, translate } from "./i18n.mjs";
import { connectRoom, makeCode } from "./room.mjs";
import { sfx, bindGlobalTapFeedback, startFireworks } from "./fx.mjs";

bindGlobalTapFeedback();

const $ = (id) => document.getElementById(id);
const songById = new Map(library.map((s) => [s.id, s]));
const blockedIds = new Set();
const SYNC_LEAD_MS = 220;

function readSavedName() {
  try {
    return (localStorage.getItem("tool48_player_name") || "").slice(0, 16);
  } catch {
    return "";
  }
}
function savePreferredName(val) {
  try {
    localStorage.setItem("tool48_player_name", String(val || "").slice(0, 16));
  } catch {}
}
function cleanName(raw, seat) {
  const trimmed = String(raw ?? "").trim().slice(0, 16);
  return trimmed || "P" + (seat + 1);
}

let myOnlineName = readSavedName();
const localNames = [myOnlineName, "", "", ""];
let roomNames = {};
let roomMetaInfo = null;
let peerRtt = {};
let pingInterval = null;

const config = {
  mode: "classic",
  category: "all",
  answerMode: "input",
  players: 2,
  counts: { intro: 5, outro: 5, trio: 5 },
};
if (new URLSearchParams(location.search).get("trial") === "1") {
  config.mode = "free";
  config.players = 1;
  config.counts = { intro: 1, outro: 1, trio: 0 };
}

const localSources = new Map();
let chorusCues = {};

async function refreshSources() {
  localSources.clear();
  try {
    const res = await fetch("./licensed-audio.json", { cache: "no-cache" });
    if (res.ok) {
      const entries = await res.json();
      for (const song of library) {
        const hitId = song.sourceIds.find(
          (id) => typeof entries[id] === "string",
        );
        if (!hitId) continue;
        const url = new URL(entries[hitId], location.href);
        if (url.protocol === "https:" || url.origin === location.origin) {
          localSources.set(song.id, url.href);
        }
      }
    }
  } catch {}

  try {
    const cueRes = await fetch("./chorus-cues.json", { cache: "no-cache" });
    if (cueRes.ok) {
      const rawCues = await cueRes.json();
      const mapped = {};
      for (const song of library) {
        const hitId = song.sourceIds.find((id) =>
          Number.isFinite(rawCues[id]),
        );
        if (hitId) mapped[song.id] = rawCues[hitId];
      }
      chorusCues = mapped;
    }
  } catch {}
}
await refreshSources();

let lang,
  screen = "setup",
  notice = "",
  micNoticeKey = "",
  micLiveText = "",
  activeMicMode = null,
  room,
  roomAbort,
  connected = [],
  game,
  state,
  media,
  mediaFailed = false,
  localAutoplayBlocked = false,
  blockedSeats = new Set(),
  syncPlayTimer = null,
  playSeq = 0,
  stopFireworksFn = null,
  flashTimer = null;
let selected = [],
  choiceSelections = {},
  recognition,
  silenceTimer = null,
  loadToken = 0,
  clueAttempt = 0,
  audioPlaying = false,
  armed = false,
  answerFlipped = false,
  seatAngles = [0, 180, 180, 180],
  ready = new Set(),
  heard = new Set();

const player = createCluePlayer({
  onEnded: () => {
    audioPlaying = false;
    if (state) render();
  },
});

function unlockOnGesture() {
  if (!player.isUnlocked()) player.unlock();
  sfx.unlock();
}
document.addEventListener("touchend", unlockOnGesture, {
  capture: true,
  passive: true,
});
document.addEventListener("click", unlockOnGesture, {
  capture: true,
  passive: true,
});

const hash = new URLSearchParams(location.hash.slice(1));
function readLang() {
  try {
    return (
      localStorage.getItem("tool48_lang") ||
      localStorage.getItem("gomensensei_fantools_lang")
    );
  } catch {
    return "";
  }
}
lang =
  locale(hash.get("lang")) ||
  locale(readLang()) ||
  navigator.languages.map(locale).find(Boolean) ||
  "ja";
const t = (k, n) => translate(lang, k, n);

const make = (tag, txt, cls) => {
  const el = document.createElement(tag);
  if (txt !== undefined) el.textContent = txt;
  if (cls) el.className = cls;
  return el;
};
function button(txt, fn, cls) {
  const b = make("button", txt, cls);
  b.type = "button";
  b.onclick = fn;
  return b;
}
function message(key) {
  notice = key;
  $("notice").textContent = key ? t(key) : "";
}
function renderMicStatus() {
  const el = $("micStatus");
  if (!el) return;
  const text = micLiveText || (micNoticeKey ? t(micNoticeKey) : "");
  el.hidden = !text;
  el.textContent = text;
  $("dictate")?.classList.toggle("mic-active", activeMicMode === "dictate");
  $("speak")?.classList.toggle("mic-active", activeMicMode === "speak");
}
function setMicStatus(key = "", live = "") {
  micNoticeKey = key;
  micLiveText = live;
  renderMicStatus();
}
function stopCelebration() {
  if (stopFireworksFn) {
    stopFireworksFn();
    stopFireworksFn = null;
  }
}
function triggerMatchFlash(cls) {
  const el = $("match");
  if (!el) return;
  el.classList.remove("flash-right", "flash-wrong");
  void el.offsetWidth;
  el.classList.add(cls);
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => {
    el.classList.remove("flash-right", "flash-wrong");
  }, 650);
}
function updateBodyMode() {
  document.body.classList.toggle(
    "tabletop-active",
    screen === "match" && isTabletop(),
  );
}
function show(s) {
  screen = s;
  for (const id of ["setup", "lobby", "match"]) $(id).hidden = id !== s;
  if (s !== "match") stopCelebration();
  updateBodyMode();
  window.scrollTo(0, 0);
}
function owner() {
  return !room || room.host;
}
function isTabletop() {
  return !room && Boolean(state && state.players.length > 1);
}
function myTurn() {
  return state?.phase === "answer" && (!room || state.owner === room.seat);
}
function playerName(seat) {
  return state?.players?.[seat]?.name || "P" + (seat + 1);
}
function aliveSeats() {
  if (!state) return [];
  return state.players
    .map((_, i) => i)
    .filter((i) => state.mode !== "survival" || state.players[i].lives > 0);
}
function canOthersAnswer() {
  if (!state) return false;
  return aliveSeats().some(
    (seat) => seat !== state.owner && !state.attempted.includes(seat),
  );
}
function releaseButtonLabel() {
  return t(canOthersAnswer() ? "yield" : "giveUp");
}
function getSolvedIds() {
  return new Set((state?.solved || []).map((x) => x.id));
}
function maxAnswerCount() {
  if (state?.section !== "trio") return 1;
  return Math.max(1, 3 - getSolvedIds().size);
}
function formatDelta(delta) {
  if (delta > 0) return "+" + delta;
  if (delta < 0) return "−" + Math.abs(delta);
  return "±0";
}

function defaultAnglesFor(count) {
  if (count === 2) return [0, 180];
  if (count === 3) return [0, 180, 180];
  if (count === 4) return [0, 0, 180, 180];
  return [0];
}
function rotateSeatAngle(seat) {
  const cycle = [0, 90, 180, -90];
  const cur = seatAngles[seat] ?? 0;
  const idx = cycle.indexOf(cur);
  seatAngles[seat] = cycle[(idx + 1) % cycle.length];
  render();
}

function pools(cat = config.category, forOnline = Boolean(room)) {
  const subset = filterByCategory(cat, library).filter(
    (s) => !blockedIds.has(s.id),
  );
  // 連線對戰優先使用統一 iTunes .m4a 音軌，確保 iPhone 與 Android 同步零時差；單機可使用完整 YouTube + Apple 曲庫
  const mainIds = subset
    .filter((s) =>
      forOnline
        ? localSources.has(s.id) || Boolean(s.apple)
        : localSources.has(s.id) || Boolean(s.video) || Boolean(s.apple),
    )
    .map((s) => s.id);
  // 聖德太子三曲同播只抽具備 iTunes 試聽或本地音檔的曲目，保證三軌同時快速開聲
  const trioIds = subset
    .filter((s) => localSources.has(s.id) || Boolean(s.apple))
    .map((s) => s.id);
  return { intro: mainIds, outro: mainIds, trio: trioIds };
}

function choicePoolFor(cat = config.category) {
  const subset = filterByCategory(cat, library);
  return (subset.length >= 8 ? subset : library).map((s) => s.id);
}

function playableCount(cat = config.category) {
  const p = pools(cat, false);
  return new Set([...p.intro, ...p.trio]).size;
}

function hasAudio() {
  const p = pools(config.category, false);
  return p.intro.length > 0 || p.outro.length > 0 || p.trio.length >= 3;
}

function valid(forOnline = Boolean(room)) {
  if (!hasAudio()) {
    message("noAudio");
    return false;
  }
  try {
    createGame(
      { ...config, choicePool: choicePoolFor(config.category) },
      pools(config.category, forOnline),
    );
    return true;
  } catch {
    message("pool");
    return false;
  }
}

function setup() {
  $("modes").replaceChildren(
    ...["classic", "challenge", "survival", "free"].map((mode, i) => {
      const b = button("", () => {
        config.mode = mode;
        setup();
      });
      b.setAttribute("aria-pressed", config.mode === mode);
      b.append(
        make("i", ["★", "ϟ", "♥", "♫"][i]),
        make("strong", t(mode)),
        make(
          "small",
          i < 2 ? t("per", i ? 10 : 5) : t(i === 2 ? "lives" : "choose"),
        ),
      );
      return b;
    }),
  );

  $("custom").hidden = config.mode !== "free";
  $("countHint").hidden = config.mode !== "free";
  $("custom").replaceChildren(
    ...sections.map((key) => {
      const label = make("label", t(key)),
        input = make("input");
      input.type = "number";
      input.min = 0;
      input.max = 99;
      input.value = config.counts[key];
      input.oninput = () => {
        config.counts[key] = Math.max(
          0,
          Math.min(99, Math.trunc(Number(input.value) || 0)),
        );
      };
      label.append(input);
      return label;
    }),
  );

  $("answerModes").replaceChildren(
    ...[
      ["input", "⌨", "modeInput"],
      ["choice", "④", "modeChoice"],
    ].map(([val, icon, labelKey]) => {
      const b = button("", () => {
        config.answerMode = val;
        setup();
      });
      b.setAttribute("aria-pressed", config.answerMode === val);
      b.append(make("i", icon), make("span", t(labelKey)));
      return b;
    }),
  );

  $("categories").replaceChildren(
    ...CATEGORIES.map((cat) => {
      const wide =
        cat === "kickoff2027" || cat === "singlesAll" || cat === "all";
      const b = button(
        "",
        () => {
          config.category = cat;
          message("");
          setup();
        },
        wide ? "cat-wide" : "",
      );
      b.setAttribute("aria-pressed", config.category === cat);
      b.append(make("span", t("cat_" + cat)));
      return b;
    }),
  );

  const meta = $("poolMeta");
  meta.replaceChildren(make("span", t("poolCount", playableCount())));
  if (config.category === "kickoff2027") {
    const link = make("a", t("playlistLink"), "playlist-link");
    link.href = KICKOFF_2027_URL;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    meta.append(link);
  }

  $("players").replaceChildren(
    ...[1, 2, 3, 4].map((n) => {
      const b = button(n, () => {
        config.players = n;
        setup();
      });
      b.setAttribute("aria-pressed", n === config.players);
      return b;
    }),
  );

  $("localNames").replaceChildren(
    ...Array.from({ length: config.players }, (_, i) => {
      const wrap = make("label", undefined, "name-field");
      const badge = make("b", "P" + (i + 1));
      badge.dataset.seat = i;
      const input = make("input");
      input.type = "text";
      input.maxLength = 16;
      input.autocomplete = "off";
      input.placeholder = t("namePlaceholder", i + 1);
      input.value = localNames[i] || "";
      input.oninput = () => {
        localNames[i] = input.value;
        if (i === 0) {
          myOnlineName = input.value;
          savePreferredName(myOnlineName);
        }
      };
      wrap.append(badge, input);
      return wrap;
    }),
  );

  const available = hasAudio();
  $("availability").textContent = available ? "" : t("noAudio");
  $("start").disabled = $("host").disabled = !available;
}

function translatePage() {
  document.documentElement.lang = lang;
  $("lang").value = lang;
  document
    .querySelectorAll("[data-t]")
    .forEach((el) => (el.textContent = t(el.dataset.t)));
  $("query").placeholder = t("search");
  $("joinName").placeholder = t("namePlaceholder", 2);
  setup();
  if (screen === "lobby") lobbyInfo();
  if (state) render();
  message(notice);
  renderMicStatus();
}
for (const [key, name] of Object.entries(languages))
  $("lang").add(new Option(name, key));
$("lang").onchange = () => {
  lang = $("lang").value;
  try {
    localStorage.setItem("tool48_lang", lang);
    localStorage.setItem("gomensensei_fantools_lang", lang);
  } catch {}
  const p = new URLSearchParams(location.hash.slice(1));
  p.set("lang", lang);
  history.replaceState(null, "", "#" + p);
  translatePage();
};

function stopMic(clearNotice = true) {
  clearTimeout(silenceTimer);
  silenceTimer = null;
  activeMicMode = null;
  if (recognition) {
    recognition.onend = recognition.onerror = recognition.onresult = null;
    try {
      recognition.abort();
    } catch {}
    recognition = null;
  }
  if (clearNotice) setMicStatus("", "");
  else renderMicStatus();
}
function stopSound() {
  clearTimeout(syncPlayTimer);
  syncPlayTimer = null;
  player.pause();
  audioPlaying = false;
}
function resetMedia() {
  loadToken++;
  playSeq++;
  stopSound();
  player.clear();
  media = null;
  armed = false;
  mediaFailed = false;
  localAutoplayBlocked = false;
  blockedSeats = new Set();
}
function stopPingLoop() {
  clearInterval(pingInterval);
  pingInterval = null;
  peerRtt = {};
}
function startPingLoop() {
  stopPingLoop();
  if (!room?.host) return;
  const sendPing = () => {
    if (room?.host) room.broadcast({ type: "ping", t: performance.now() });
  };
  sendPing();
  pingInterval = setInterval(sendPing, 3500);
}
function leave(reason = "") {
  stopCelebration();
  stopPingLoop();
  stopMic(true);
  resetMedia();
  roomAbort?.abort();
  room?.close();
  room = null;
  roomNames = {};
  roomMetaInfo = null;
  game = null;
  state = null;
  connected = [];
  selected = [];
  choiceSelections = {};
  show("setup");
  setup();
  message(reason);
}
document.querySelectorAll("[data-leave]").forEach(
  (b) =>
    (b.onclick = () => {
      if (!state || state.phase === "end" || confirm(t("confirm"))) leave();
    }),
);

function broadcastLobby() {
  if (!room?.host) return;
  const payload = {
    type: "lobby",
    names: roomNames,
    mode: config.mode,
    category: config.category,
    answerMode: config.answerMode,
    limit: config.players,
  };
  roomMetaInfo = payload;
  room.broadcast(payload);
}

function lobbyInfo() {
  $("roomInfo").hidden = !room;
  if (!room) return;
  $("roomCode").textContent = room.code || "";

  const activeMode = room.host
    ? config.mode
    : roomMetaInfo?.mode || config.mode;
  const activeCat = room.host
    ? config.category
    : roomMetaInfo?.category || config.category;
  const activeAns = room.host
    ? config.answerMode
    : roomMetaInfo?.answerMode || config.answerMode;
  const limit = room.host ? config.players : roomMetaInfo?.limit || "";

  $("roomMeta").textContent =
    t(activeMode) +
    " · " +
    t(activeAns === "choice" ? "modeChoice" : "modeInput") +
    " · " +
    t("cat_" + activeCat) +
    " · " +
    t("players") +
    " " +
    connected.length +
    (limit ? " / " + limit : "");

  const nameInput = $("lobbyName");
  nameInput.placeholder = t("namePlaceholder", (room.seat ?? 0) + 1);
  if (document.activeElement !== nameInput) {
    nameInput.value = myOnlineName;
  }

  const seatsEl = $("seats");
  seatsEl.replaceChildren(
    ...connected.map((seatId) => {
      const row = make("div", undefined, "seat-pill");
      const badge = make("b", "P" + (seatId + 1));
      badge.dataset.seat = seatId;
      const nm = cleanName(roomNames[seatId], seatId);
      const text = nm + (seatId === room.seat ? " (" + t("you") + ")" : "");
      row.append(badge, make("span", text));
      return row;
    }),
  );

  $("roomStart").hidden = !room.host;
  $("roomStart").disabled = connected.length !== config.players;
}

$("lobbyName").oninput = () => {
  myOnlineName = $("lobbyName").value;
  localNames[0] = myOnlineName;
  savePreferredName(myOnlineName);
  if (!room) return;
  if (room.host) {
    roomNames[0] = cleanName(myOnlineName, 0);
    if (game) {
      game.setName(0, myOnlineName);
      broadcast();
    } else {
      broadcastLobby();
      lobbyInfo();
    }
  } else {
    roomNames[room.seat] = cleanName(myOnlineName, room.seat);
    room.send({ type: "name", name: myOnlineName });
    lobbyInfo();
  }
};

async function roomOpen(host, code) {
  player.unlock();
  sfx.unlock();
  if (host && !valid(true)) return;
  show("lobby");
  $("joinForm").hidden = true;
  message("connecting");
  roomAbort?.abort();
  const ctrl = (roomAbort = new AbortController());
  roomNames = host ? { 0: cleanName(myOnlineName, 0) } : {};
  roomMetaInfo = host
    ? {
        mode: config.mode,
        category: config.category,
        answerMode: config.answerMode,
        limit: config.players,
      }
    : null;
  lobbyInfo();
  try {
    const r = await connectRoom({
      host,
      code,
      limit: config.players,
      signal: ctrl.signal,
      locked: () => !!state,
      onData: receive,
      onSeats: (ids) => {
        connected = ids;
        if (host) {
          for (const id of ids) {
            if (!roomNames[id]) roomNames[id] = "P" + (id + 1);
          }
          for (const key of Object.keys(roomNames)) {
            if (!ids.includes(Number(key))) delete roomNames[key];
          }
          broadcastLobby();
          if (room) room.broadcast({ type: "ping", t: performance.now() });
        }
        lobbyInfo();
      },
      onFailure: (why) => {
        if (!ctrl.signal.aborted) leave(why === "collision" ? "network" : why);
      },
    });
    if (ctrl.signal.aborted) {
      r.close();
      return;
    }
    room = r;
    if (host) {
      roomNames[0] = cleanName(myOnlineName, 0);
      broadcastLobby();
      startPingLoop();
    } else {
      roomNames[room.seat] = cleanName(myOnlineName, room.seat);
      room.send({ type: "name", name: myOnlineName });
    }
    lobbyInfo();
    message("");
  } catch (e) {
    if (!ctrl.signal.aborted) {
      leave(
        e.message === "full"
          ? "full"
          : e.message === "left"
            ? "left"
            : "network",
      );
    }
  }
}

$("host").onclick = () => {
  myOnlineName = localNames[0] || myOnlineName;
  roomOpen(true, makeCode());
};
function joinForm() {
  show("lobby");
  $("roomInfo").hidden = true;
  $("joinForm").hidden = false;
  $("joinName").value = myOnlineName;
  $("code").focus();
}
$("join").onclick = joinForm;
$("joinForm").onsubmit = (e) => {
  e.preventDefault();
  player.unlock();
  sfx.unlock();
  myOnlineName = $("joinName").value.trim();
  localNames[0] = myOnlineName;
  savePreferredName(myOnlineName);
  roomOpen(false, $("code").value.trim().toUpperCase());
};
$("copy").onclick = async () => {
  const url = new URL(location.href);
  url.searchParams.set("room", room.code);
  try {
    await navigator.clipboard.writeText(url.href);
    message("copied");
  } catch {
    $("roomCode").textContent = url.href;
  }
};

function scheduleRoomPlay(rearm = false) {
  if (!room?.host || state?.phase !== "listen") return;
  const seq = ++playSeq;
  blockedSeats = new Set();
  localAutoplayBlocked = false;
  if (rearm) {
    armed = false;
    heard = new Set();
  }
  const delays = {};
  for (const seatId of connected) {
    if (seatId === 0) continue;
    const halfRtt = Math.min(SYNC_LEAD_MS, Math.round((peerRtt[seatId] ?? 90) / 2));
    delays[seatId] = Math.max(0, SYNC_LEAD_MS - halfRtt);
  }
  room.broadcast({
    type: "play",
    n: state.number,
    seq,
    rearm,
    delays,
  });
  clearTimeout(syncPlayTimer);
  syncPlayTimer = setTimeout(() => {
    if (seq === playSeq && state?.phase === "listen") {
      play(seq);
    }
  }, SYNC_LEAD_MS);
  render();
}

function handleSeatPlayBlocked(seatId) {
  if (!room?.host || state?.phase !== "listen") return;
  blockedSeats.add(seatId);
  armed = false;
  heard = new Set();
  clearTimeout(syncPlayTimer);
  syncPlayTimer = null;
  audioPlaying = false;
  player.rewind();
  room.broadcast({ type: "pauseSync", n: state.number });
  render();
}

function broadcast() {
  if (room?.host) room.broadcast({ type: "state", state: game.state });
  applyState(structuredClone(game.state));
}

function applyState(s) {
  const prevNumber = state?.number;
  const prevPhase = state?.phase;
  const prevLastSig = state?.last
    ? prevNumber + ":" + (state.attempted?.length ?? 0)
    : "";
  const changed = prevNumber !== s.number;

  if (changed) {
    resetMedia();
    selected = [];
    choiceSelections = {};
    answerFlipped = false;
    $("query").value = "";
  }
  if (changed || prevPhase !== s.phase) {
    stopMic(true);
    message("");
  }
  if (s.phase !== "listen" && s.phase !== "prepare") stopSound();
  if (s.phase === "answer" && prevPhase !== "answer") {
    selected = [];
    choiceSelections = {};
    answerFlipped = false;
    $("query").value = "";
  }

  state = s;
  if (screen !== "match") show("match");
  else updateBodyMode();

  const nextLastSig = s.last
    ? s.number + ":" + (s.attempted?.length ?? 0)
    : "";
  if (prevPhase === "listen" && s.phase === "answer") {
    sfx.buzz();
  } else if (s.last && nextLastSig !== prevLastSig) {
    if (s.last.right) {
      sfx.right();
      triggerMatchFlash("flash-right");
    } else if (s.last.hits > 0) {
      sfx.partial();
      triggerMatchFlash("flash-right");
    } else {
      sfx.wrong();
      triggerMatchFlash("flash-wrong");
    }
  }

  if (s.phase === "end") {
    if (prevPhase !== "end") {
      sfx.win();
      stopCelebration();
      stopFireworksFn = startFireworks($("fireworks"));
    }
  } else {
    stopCelebration();
  }

  render();
  if (prevPhase === "answer" && s.phase === "listen" && media) {
    if (!room) play();
    else if (room.host) scheduleRoomPlay(false);
  }
}

async function start() {
  player.unlock();
  sfx.unlock();
  if (
    !valid(Boolean(room)) ||
    (room && (!room.host || connected.length !== config.players))
  )
    return;
  const names = room
    ? Array.from({ length: config.players }, (_, i) =>
        cleanName(roomNames[i], i),
      )
    : Array.from({ length: config.players }, (_, i) =>
        cleanName(localNames[i], i),
      );
  seatAngles = defaultAnglesFor(config.players);
  game = createGame(
    {
      ...config,
      names,
      choicePool: choicePoolFor(config.category),
    },
    pools(config.category, Boolean(room)),
  );
  nextRound();
}
$("start").onclick = start;
$("roomStart").onclick = start;

async function resolveOnlinePreviewUrls(ids) {
  const settled = await Promise.all(
    ids.map(async (id) => {
      const local = localSources.get(id);
      if (local) return { id, url: local, ok: true };
      const song = songById.get(id);
      if (!song) return { id, url: "", ok: false };
      try {
        const meta = await getItunesMeta(song);
        if (meta?.previewUrl) return { id, url: meta.previewUrl, ok: true };
      } catch {}
      return { id, url: "", ok: false };
    }),
  );
  const badIds = settled.filter((x) => !x.ok).map((x) => x.id);
  return {
    badIds,
    urls: settled.map((x) => x.url),
  };
}

async function dispatchClue() {
  if (!state || state.phase !== "prepare") return;
  const roundNum = state.number;

  if (room?.host) {
    while (clueAttempt < 25) {
      const ids = game.clue;
      const { badIds, urls } = await resolveOnlinePreviewUrls(ids);
      if (!state || state.number !== roundNum || state.phase !== "prepare")
        return;
      if (!badIds.length) {
        const packet = {
          type: "clue",
          n: state.number,
          attempt: clueAttempt,
          ids,
          urls,
        };
        room.broadcast(packet);
        await prepare(packet);
        return;
      }
      for (const id of badIds) blockedIds.add(id);
      if (!game.replace(badIds)) break;
      clueAttempt++;
    }
    mediaFailed = true;
    message("mediaFail");
    render();
    return;
  }

  const packet = {
    type: "clue",
    n: state.number,
    attempt: clueAttempt,
    ids: game.clue,
  };
  await prepare(packet);
}

async function retryClue(badIds = []) {
  for (const id of badIds) blockedIds.add(id);
  if (
    !owner() ||
    !game ||
    state?.phase !== "prepare" ||
    clueAttempt >= 25 ||
    !game.replace(badIds)
  ) {
    mediaFailed = true;
    message("mediaFail");
    render();
    return;
  }
  clueAttempt++;
  ready = new Set();
  heard = new Set();
  await dispatchClue();
}

async function nextRound() {
  player.unlock();
  sfx.unlock();
  if (!game?.next()) return;
  clueAttempt = 0;
  ready = new Set();
  heard = new Set();
  broadcast();
  if (state.phase === "end") return;
  await dispatchClue();
}

async function prepare(packet) {
  if (
    !state ||
    packet.n !== state.number ||
    !["prepare", "listen"].includes(state.phase)
  )
    return;
  const token = ++loadToken;
  media = packet;
  mediaFailed = false;
  localAutoplayBlocked = false;
  try {
    const ids = packet.ids || [packet.id];
    const expected = state.section === "trio" ? 3 : 1;
    if (ids.length !== expected) throw Error("unavailable");

    const tracks = ids.map((id, idx) => {
      const song = songById.get(id);
      const sharedUrl = packet.urls?.[idx] || "";
      const localUrl = localSources.get(id) || "";
      return {
        id,
        title: song?.title || "",
        apple: song?.apple || "",
        apples: song?.apples || [],
        video: song?.video || "",
        localUrl,
        previewUrl: !localUrl && sharedUrl ? sharedUrl : "",
        cue: chorusCues[id],
      };
    });
    if (tracks.some((tr) => !tr.title)) throw Error("unavailable");

    await player.prepare(tracks, state.section, { forceAudio: Boolean(room) });
    if (token !== loadToken) return;
    if (state.phase === "listen") {
      if (!room) play();
      else if (room.host) scheduleRoomPlay(true);
    } else if (owner()) {
      readySeat(0);
    } else {
      room.send({
        type: "ready",
        n: state.number,
        attempt: packet.attempt ?? 0,
      });
    }
    render();
  } catch (error) {
    if (token !== loadToken) return;
    const badIds = error?.badIds || packet.ids || [];
    for (const id of badIds) blockedIds.add(id);
    if (state.phase === "prepare") {
      if (owner()) {
        await retryClue(badIds);
      } else {
        room?.send({
          type: "fail",
          n: state.number,
          attempt: packet.attempt ?? 0,
          badIds,
        });
      }
      return;
    }
    mediaFailed = true;
    message("mediaFail");
    render();
  }
}

function readySeat(id) {
  ready.add(id);
  if ((!room || ready.size === config.players) && game.open()) {
    broadcast();
    if (room?.host) {
      scheduleRoomPlay(true);
    } else {
      play();
    }
  }
}
function seatHeard(id) {
  blockedSeats.delete(id);
  if (blockedSeats.size > 0) return;
  heard.add(id);
  if (!armed && (!room || heard.size === config.players)) {
    armed = true;
    room?.broadcast({ type: "armed", n: state.number });
    render();
  }
}
function audible() {
  audioPlaying = true;
  mediaFailed = false;
  localAutoplayBlocked = false;
  message("");
  if (owner()) seatHeard(0);
  else room.send({ type: "heard", n: state.number });
  render();
}

async function play(expectedSeq = playSeq) {
  if (state?.phase !== "listen") return;
  if (document.hidden) {
    audioPlaying = false;
    localAutoplayBlocked = true;
    if (room) {
      if (room.host) handleSeatPlayBlocked(0);
      else room.send({ type: "playBlocked", n: state.number });
    }
    render();
    return;
  }
  const token = loadToken;
  try {
    await player.play();
    if (
      token === loadToken &&
      expectedSeq === playSeq &&
      state?.phase === "listen"
    ) {
      audible();
    }
  } catch (err) {
    if (
      token !== loadToken ||
      expectedSeq !== playSeq ||
      state?.phase !== "listen"
    )
      return;
    audioPlaying = false;
    if (err?.autoplayBlocked) {
      localAutoplayBlocked = true;
      if (room) {
        if (room.host) handleSeatPlayBlocked(0);
        else room.send({ type: "playBlocked", n: state.number });
      }
      render();
      return;
    }
    message("mediaFail");
    render();
  }
}

// 關鍵修復：iPhone 用家撳解鎖掣嗰一下，必須喺同一點擊事件內直接呼叫 play()，唔可以等網絡來回先播
function tapToUnlockAndSync() {
  sfx.unlock();
  localAutoplayBlocked = false;
  message("");
  if (!room) {
    play();
    return;
  }
  if (room.host) {
    blockedSeats.delete(0);
    if (blockedSeats.size === 0) {
      const seq = ++playSeq;
      room.broadcast({
        type: "play",
        n: state.number,
        seq,
        rearm: true,
        delays: {},
      });
      play(seq);
    }
    render();
    return;
  }
  room.send({ type: "unblocked", n: state.number });
  play(playSeq);
  render();
}

function receive(id, msg) {
  if (!room) return;
  if (room.host) {
    if (msg.type === "pong" && Number.isFinite(msg.t)) {
      const rtt = Math.max(0, Math.min(1200, performance.now() - msg.t));
      peerRtt[id] =
        peerRtt[id] !== undefined ? peerRtt[id] * 0.6 + rtt * 0.4 : rtt;
      return;
    }
    if (msg.type === "name") {
      roomNames[id] = cleanName(msg.name, id);
      if (game) {
        game.setName(id, msg.name);
        broadcast();
      } else {
        broadcastLobby();
        lobbyInfo();
      }
      return;
    }
    if (!state || msg.n !== state.number) return;
    if (
      msg.type === "ready" &&
      state.phase === "prepare" &&
      (msg.attempt ?? 0) === clueAttempt
    ) {
      readySeat(id);
    }
    if (
      msg.type === "fail" &&
      state.phase === "prepare" &&
      (msg.attempt ?? 0) === clueAttempt
    ) {
      retryClue(Array.isArray(msg.badIds) ? msg.badIds : []);
    }
    if (msg.type === "playBlocked" && state.phase === "listen") {
      handleSeatPlayBlocked(id);
    }
    if (msg.type === "unblocked" && state.phase === "listen") {
      blockedSeats.delete(id);
      if (blockedSeats.size > 0 || localAutoplayBlocked) {
        // Another player is still blocked: pause the unblocked guest immediately after
        // their tap-to-play gesture blessed WebKit so nobody listens ahead.
        room.broadcast({ type: "pauseSync", n: state.number });
      } else {
        heard = new Set();
        room.broadcast({
          type: "play",
          n: state.number,
          seq: playSeq,
          rearm: true,
          delays: {},
          skipSeat: id,
        });
        if (!audioPlaying) play(playSeq);
      }
      render();
    }
    if (msg.type === "heard" && state.phase === "listen") seatHeard(id);
    if (msg.type === "buzz" && armed) claim(id, msg.n);
    if (
      msg.type === "answer" &&
      Array.isArray(msg.ids) &&
      msg.ids.length >= 1 &&
      msg.ids.length <= 3
    ) {
      submit(id, msg.ids, msg.n);
    }
    if (msg.type === "yield" && game.yieldTurn(id, msg.n)) broadcast();
    if (msg.type === "skip" && game.voteSkip(id, msg.n)) broadcast();
    return;
  }

  if (msg.type === "ping") {
    room.send({ type: "pong", t: msg.t });
    return;
  }
  if (msg.type === "lobby") {
    roomMetaInfo = msg;
    if (msg.names && typeof msg.names === "object") {
      roomNames = { ...msg.names };
    }
    lobbyInfo();
    return;
  }
  if (msg.type === "state") applyState(msg.state);
  if (msg.type === "clue") prepare(msg);
  if (msg.type === "pauseSync" && msg.n === state?.number) {
    armed = false;
    clearTimeout(syncPlayTimer);
    syncPlayTimer = null;
    audioPlaying = false;
    player.rewind();
    render();
  }
  if (msg.type === "play" && msg.n === state?.number) {
    const seq = msg.seq ?? ++playSeq;
    playSeq = seq;
    if (msg.rearm) armed = false;
    if (msg.skipSeat === room.seat && audioPlaying) {
      render();
      return;
    }
    const waitMs = Math.max(0, Number(msg.delays?.[room.seat] ?? 0));
    clearTimeout(syncPlayTimer);
    syncPlayTimer = setTimeout(() => {
      if (seq === playSeq && state?.phase === "listen") {
        play(seq);
      }
    }, waitMs);
    render();
  }
  if (msg.type === "armed" && msg.n === state?.number) {
    armed = true;
    render();
  }
}

function claim(id, n) {
  if (game.buzz(id, n)) broadcast();
}
function buzz(id) {
  if (!armed || state?.phase !== "listen") return;
  if (owner()) claim(id, state.number);
  else room.send({ type: "buzz", n: state.number });
}
function releaseOrGiveUp() {
  if (!state || state.phase !== "answer") return;
  if (owner()) {
    if (game.yieldTurn(state.owner, state.number)) broadcast();
  } else {
    room.send({ type: "yield", n: state.number });
  }
}
function toggleSkip(seat) {
  if (!state || !["listen", "prepare"].includes(state.phase)) return;
  if (owner()) {
    if (game.voteSkip(seat, state.number)) broadcast();
  } else {
    room.send({ type: "skip", n: state.number });
  }
}
function skipLabelFor(seat) {
  const req = aliveSeats();
  const votes = state?.skipVotes || [];
  const voted = votes.includes(seat);
  if (req.length <= 1) return t("skip");
  return (
    t(voted ? "skipVoted" : "skip") +
    " (" +
    votes.length +
    "/" +
    req.length +
    ")"
  );
}

function submit(id, ids, n) {
  if (game.submit(id, n, ids)) broadcast();
}
function sendAnswer(ids) {
  if (!myTurn()) return;
  if (owner()) submit(state.owner, ids, state.number);
  else room.send({ type: "answer", n: state.number, ids });
}

function addSong(s) {
  if (!myTurn() || !s) return;
  const solvedIds = getSolvedIds();
  if (solvedIds.has(s.id)) return;
  const max = maxAnswerCount();
  if (max === 1) selected = [];
  if (selected.some((v) => v.id === s.id) || selected.length >= max) return;
  selected.push(s);
  $("query").value = "";
  answerUI();
}

function buildSolvedNodes(solvedList) {
  if (!solvedList?.length) return [];
  const nodes = [make("small", t("solvedLabel"))];
  for (const item of solvedList) {
    const song =
      songById.get(item.id) || rawLibrary.find((v) => v.id === item.id);
    if (!song) continue;
    nodes.push(
      make(
        "span",
        "✓ " + song.title + " (" + playerName(item.player) + ")",
        "solved-pill",
      ),
    );
  }
  return nodes;
}

function renderChoicesUI() {
  const wrap = $("choiceArea");
  wrap.replaceChildren();
  const groups = state?.choiceGroups || [];
  const wrongSet = new Set(state?.wrongChoices || []);
  const isTrio = state?.section === "trio";

  const selectedValues = new Set(Object.values(choiceSelections));

  for (const group of groups) {
    const card = make("div", undefined, "choice-group");
    if (isTrio) {
      card.append(make("div", t("songSlot", group.slot), "choice-slot-title"));
    }
    const grid = make("div", undefined, "choice-grid");
    group.options.forEach((optId, idx) => {
      const song =
        songById.get(optId) || rawLibrary.find((v) => v.id === optId);
      const label = song ? song.title : optId;
      const eliminated = wrongSet.has(optId);
      const pickedHere = choiceSelections[group.slot] === optId;
      const pickedElsewhere = !pickedHere && selectedValues.has(optId);

      const btn = button(
        "",
        () => {
          if (!myTurn() || eliminated) return;
          if (!isTrio) {
            sendAnswer([optId]);
            return;
          }
          if (choiceSelections[group.slot] === optId) {
            delete choiceSelections[group.slot];
          } else {
            for (const k of Object.keys(choiceSelections)) {
              if (choiceSelections[k] === optId) delete choiceSelections[k];
            }
            choiceSelections[group.slot] = optId;
          }
          answerUI();
        },
        "choice-btn" +
          (pickedHere ? " selected" : "") +
          (eliminated ? " eliminated" : ""),
      );
      btn.disabled = eliminated || pickedElsewhere;
      btn.setAttribute("aria-pressed", pickedHere ? "true" : "false");
      btn.append(
        make("b", eliminated ? "✗" : ["A", "B", "C", "D"][idx] || "•"),
        make("span", label),
      );
      grid.append(btn);
    });
    card.append(grid);
    wrap.append(card);
  }
}

function answerUI() {
  const solvedIds = getSolvedIds();
  const max = maxAnswerCount();
  const isChoice = state?.answerMode === "choice";
  const isTrio = state?.section === "trio";

  const ansSolved = $("answerSolved");
  const solvedNodes = buildSolvedNodes(state?.solved);
  ansSolved.hidden = !solvedNodes.length;
  ansSolved.replaceChildren(...solvedNodes);

  const hintEl = $("trioHint");
  if (isTrio) {
    hintEl.hidden = false;
    hintEl.textContent = t("trioHint", max);
  } else {
    hintEl.hidden = true;
  }

  $("choiceArea").hidden = !isChoice;
  $("inputArea").hidden = isChoice;

  if (isChoice) {
    renderChoicesUI();
    $("submit").hidden = !isTrio;
    const chosenCount = Object.keys(choiceSelections).length;
    $("submit").disabled = chosenCount < 1 || chosenCount > max;
    return;
  }

  $("submit").hidden = false;
  $("chips").replaceChildren(
    ...selected.map((s) =>
      button(
        s.title + " ×",
        () => {
          selected = selected.filter((v) => v !== s);
          answerUI();
        },
        "chip",
      ),
    ),
  );

  const q = $("query").value;
  const available = library.filter(
    (s) => !solvedIds.has(s.id) && !selected.some((v) => v.id === s.id),
  );
  const hits = matches(q, available),
    related = relatedHits(hits, available);
  const suggest = (s) => button(s.title, () => addSong(s));
  $("suggest").replaceChildren(
    ...(selected.length >= max ? [] : hits.slice(0, 7).map(suggest)),
  );
  if (related.length && selected.length < max)
    $("suggest").append(make("small", t("related")), ...related.map(suggest));

  const totalCount = selected.length + (q.trim() ? 1 : 0);
  $("submit").disabled = isTrio
    ? totalCount < 1 || totalCount > max
    : totalCount !== 1;
}

$("query").oninput = () => {
  if (maxAnswerCount() === 1) selected = [];
  answerUI();
};
$("answer").onsubmit = (e) => {
  e.preventDefault();
  const max = maxAnswerCount();
  if (state?.answerMode === "choice") {
    const ids = Object.values(choiceSelections).filter(Boolean);
    if (ids.length >= 1 && ids.length <= max) sendAnswer(ids);
    return;
  }
  const solvedIds = getSolvedIds();
  const available = library.filter((s) => !solvedIds.has(s.id));
  const ids = selected.map((s) => s.id),
    q = $("query").value.trim();
  if (q && ids.length < max) {
    ids.push(matches(q, available, true)[0]?.id ?? "?miss_" + ids.length);
  }
  const ok =
    state?.section === "trio"
      ? ids.length >= 1 && ids.length <= max
      : ids.length === 1;
  if (ok) sendAnswer(ids);
};

async function speech(direct) {
  if (!myTurn() || state?.answerMode === "choice") return;

  const targetMode = direct ? "speak" : "dictate";
  if (recognition && activeMicMode === targetMode) {
    clearTimeout(silenceTimer);
    try {
      recognition.stop();
    } catch {
      stopMic(true);
    }
    return;
  }

  stopMic(false);
  const ASR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!ASR) {
    setMicStatus("micUnsupported", "");
    return;
  }

  stopSound();
  await sfx.suspend();

  const rec = (recognition = new ASR());
  activeMicMode = targetMode;
  rec.lang = $("voiceLang").value || "ja-JP";
  rec.continuous = false;
  rec.interimResults = true;
  rec.maxAlternatives = 5;

  const roundNum = state.number;
  const playerSeat = state.owner;
  let latestText = "";
  let latestAlts = [];
  let finalized = false;

  function applyTranscript(alts, primaryText) {
    if (finalized) return;
    finalized = true;
    clearTimeout(silenceTimer);
    if (!myTurn() || state.number !== roundNum || state.owner !== playerSeat)
      return;

    const cleanPrimary = String(primaryText || "").trim();
    const candidates = [
      ...new Set(
        [...alts, cleanPrimary]
          .map((s) => String(s || "").trim())
          .filter(Boolean),
      ),
    ];
    if (!candidates.length) {
      setMicStatus("micFail", "");
      return;
    }

    const solvedIds = getSolvedIds();
    const available = library.filter((s) => !solvedIds.has(s.id));

    if (!direct) {
      $("query").value = candidates[0];
      if (maxAnswerCount() === 1) selected = [];
      answerUI();
      setMicStatus("", "");
      return;
    }

    const found =
      candidates.map((txt) => matches(txt, available, true)[0]).find(Boolean) ||
      candidates
        .map((txt) => {
          const m = matches(txt, available, false);
          return m.length === 1 ? m[0] : null;
        })
        .find(Boolean);

    if (!found) {
      $("query").value = candidates[0];
      if (maxAnswerCount() === 1) selected = [];
      answerUI();
      setMicStatus("micFail", "");
      return;
    }

    setMicStatus("", "");
    addSong(found);
    if (selected.length === maxAnswerCount()) {
      sendAnswer(selected.map((s) => s.id));
    }
  }

  rec.onresult = (e) => {
    if (!myTurn() || state.number !== roundNum || state.owner !== playerSeat)
      return;

    const pieces = [];
    const altBucket = [];
    let allFinal = true;

    for (let i = 0; i < e.results.length; i++) {
      const res = e.results[i];
      if (!res.isFinal) allFinal = false;
      if (res[0]?.transcript) pieces.push(res[0].transcript.trim());
      for (let j = 0; j < res.length; j++) {
        const tStr = res[j]?.transcript?.trim();
        if (tStr) altBucket.push(tStr);
      }
    }

    latestText = pieces.join(" ").trim();
    latestAlts = altBucket;

    if (latestText) {
      if (!direct) {
        $("query").value = latestText;
        if (maxAnswerCount() === 1) selected = [];
        answerUI();
      }
      setMicStatus("", "🎤 「" + latestText + "」");
    }

    clearTimeout(silenceTimer);
    if (allFinal && latestText) {
      applyTranscript(latestAlts, latestText);
      try {
        rec.stop();
      } catch {}
    } else if (latestText) {
      silenceTimer = setTimeout(() => {
        try {
          rec.stop();
        } catch {}
      }, 1500);
    }
  };

  rec.onerror = (ev) => {
    clearTimeout(silenceTimer);
    activeMicMode = null;
    if (recognition === rec) recognition = null;
    const code = ev?.error || "";
    if (code === "aborted") {
      if (!finalized && latestText) applyTranscript(latestAlts, latestText);
      else setMicStatus("", "");
      return;
    }
    if (code === "not-allowed" || code === "service-not-allowed") {
      setMicStatus("micPermission", "");
      return;
    }
    if (!finalized && latestText) {
      applyTranscript(latestAlts, latestText);
      return;
    }
    setMicStatus("micFail", "");
  };

  rec.onend = () => {
    clearTimeout(silenceTimer);
    if (recognition === rec) {
      recognition = null;
      activeMicMode = null;
    }
    if (!finalized && latestText) {
      applyTranscript(latestAlts, latestText);
      return;
    }
    if (micNoticeKey === "mic" || micLiveText) {
      setMicStatus("", "");
    } else {
      renderMicStatus();
    }
  };

  try {
    setMicStatus("mic", "");
    rec.start();
  } catch {
    activeMicMode = null;
    recognition = null;
    setMicStatus("micPermission", "");
  }
}
$("dictate").onclick = () => speech(false);
$("speak").onclick = () => speech(true);

function attachRevealThumb(img, song) {
  const queue = [];
  const localCover =
    "./covers/" + encodeURIComponent(song.title.normalize("NFC")) + ".webp";
  if (localSources.has(song.id)) queue.push(localCover);
  if (song.video) {
    queue.push("https://i.ytimg.com/vi/" + song.video + "/mqdefault.jpg");
  }
  let itunesTried = false;
  let localFallbackTried = localSources.has(song.id);

  async function tryNext() {
    if (queue.length) {
      img.src = queue.shift();
      return;
    }
    if (!itunesTried) {
      itunesTried = true;
      try {
        const meta = await getItunesMeta(song);
        if (meta?.artworkUrl) {
          img.src = meta.artworkUrl;
          return;
        }
      } catch {}
    }
    if (!localFallbackTried) {
      localFallbackTried = true;
      img.src = localCover;
      return;
    }
    img.remove();
  }

  img.onload = () => {
    if (img.src.includes("ytimg.com") && img.naturalWidth <= 120) {
      tryNext();
      return;
    }
    img.hidden = false;
  };
  img.onerror = () => tryNext();
  tryNext();
}

function buildScoreStrip() {
  return state.players.map((p, i) => {
    const el = make("div", undefined, "score" + (p.lives === 0 ? " gone" : ""));
    el.dataset.seat = i;
    el.append(make("b", p.name), make("span", String(p.points) + " pt"));
    if (state.mode === "survival")
      el.append(
        make("span", "♥".repeat(p.lives) + "♡".repeat(3 - p.lives), "hearts"),
      );
    return el;
  });
}

function buildRevealContent({ compact = false } = {}) {
  const frag = document.createDocumentFragment();
  if (state.last) {
    frag.append(
      make(
        "b",
        playerName(state.last.player) + " " + formatDelta(state.last.delta),
        "last-delta",
      ),
    );
  }
  const solvedMap = new Map(
    (state.solved || []).map((x) => [x.id, playerName(x.player)]),
  );

  const cardsWrap = make(
    "div",
    undefined,
    compact ? "reveal-grid compact" : "reveal-grid",
  );
  for (const id of state.answer) {
    const song = songById.get(id) || rawLibrary.find((v) => v.id === id);
    if (!song) continue;
    const card = make("div", undefined, "reveal-card");
    const cover = new Image();
    cover.className = "reveal-thumb";
    cover.alt = song.title;
    cover.hidden = true;
    card.append(cover);
    attachRevealThumb(cover, song);

    card.append(make("strong", song.title, "reveal-title"));
    if (solvedMap.has(id)) {
      card.append(make("span", "✓ " + solvedMap.get(id), "solved-pill"));
    }

    if (!compact) {
      const links = make("div", undefined, "reveal-links");
      const ytLink = make("a", "YouTube Music ↗");
      ytLink.href = song.video
        ? "https://music.youtube.com/watch?v=" + song.video
        : "https://music.youtube.com/search?q=" +
          encodeURIComponent("AKB48 " + song.title);
      ytLink.target = "_blank";
      ytLink.rel = "noopener noreferrer";
      links.append(ytLink);

      if (song.apple) {
        const appleLink = make("a", "Apple Music ↗");
        appleLink.href = "https://music.apple.com/jp/song/" + song.apple;
        appleLink.target = "_blank";
        appleLink.rel = "noopener noreferrer";
        links.append(appleLink);

        card.append(
          links,
          button(t("previewApple"), () => {
            card.querySelector(".apple-preview")?.remove();
            const frame = make("iframe", undefined, "apple-preview");
            frame.src = "https://embed.music.apple.com/jp/song/" + song.apple;
            frame.title = "Apple Music · " + song.title;
            frame.allow = "autoplay *; encrypted-media *; fullscreen *";
            card.append(frame);
          }),
        );
      } else {
        card.append(links);
      }
    }
    cardsWrap.append(card);
  }
  frag.append(cardsWrap);
  return frag;
}

function computeRankedPlayers() {
  const sorted = state.players
    .map((p, i) => ({ ...p, id: i }))
    .sort(
      (a, b) =>
        (state.mode === "survival" ? b.lives - a.lives : 0) ||
        b.points - a.points,
    );
  let rank = 1;
  return sorted.map((p, i) => {
    const prev = sorted[i - 1];
    if (
      prev &&
      (p.points !== prev.points ||
        (state.mode === "survival" && p.lives !== prev.lives))
    ) {
      rank = i + 1;
    }
    return { ...p, rank };
  });
}

function buildEndPodium({ compact = false } = {}) {
  const wrap = make(
    "div",
    undefined,
    compact ? "end-celebration compact" : "end-celebration",
  );
  const ranked = computeRankedPlayers();
  const winners = ranked.filter((p) => p.rank === 1);
  const bannerText =
    ranked.length === 1
      ? t("soloFinish", ranked[0].points)
      : t("champion", winners.map((w) => w.name).join(" & "));
  wrap.append(make("div", "🏆 " + bannerText, "champion-banner"));

  const podium = make("div", undefined, "podium");
  const slots =
    ranked.length === 1
      ? [{ entry: ranked[0], step: 1 }]
      : ranked.length === 2
        ? [
            { entry: ranked[1], step: 2 },
            { entry: ranked[0], step: 1 },
          ]
        : [
            { entry: ranked[1], step: 2 },
            { entry: ranked[0], step: 1 },
            { entry: ranked[2], step: 3 },
          ];

  const medals = { 1: "👑", 2: "🥈", 3: "🥉" };
  for (const { entry, step } of slots) {
    const col = make("div", undefined, "podium-col step-" + step);
    const info = make("div", undefined, "podium-player");
    const medal = medals[entry.rank] || "🎖";
    info.append(
      make("span", medal, "podium-medal"),
      make("strong", entry.name, "podium-name"),
      make("small", entry.points + " pt", "podium-pts"),
    );
    const block = make("div", undefined, "podium-block");
    block.dataset.seat = entry.id;
    block.append(make("b", String(entry.rank)));
    col.append(info, block);
    podium.append(col);
  }
  wrap.append(podium);

  if (!compact || ranked.length > 3) {
    const list = make("div", undefined, "ranking-list");
    for (const p of ranked) {
      const row = make("div", undefined, "ranking");
      const extra =
        state.mode === "survival"
          ? " · " + "♥".repeat(p.lives) + "♡".repeat(3 - p.lives)
          : "";
      row.append(
        make("span", "#" + p.rank + " " + p.name),
        make("b", p.points + " pt" + extra),
      );
      list.append(row);
    }
    wrap.append(list);
  }
  return wrap;
}

function stagePromptText() {
  const { phase } = state;
  if (phase === "answer") return playerName(state.owner) + " · " + t("answer");
  if (phase === "reveal")
    return t(state.reason === "skip" ? "skipResult" : state.reason);
  if (phase === "listen" && (localAutoplayBlocked || blockedSeats.size > 0)) {
    return localAutoplayBlocked ? t("tapUnlockPlay") : t("wait");
  }
  return t(
    { end: "finish", listen: "listen", prepare: "prepare" }[phase] || "wait",
  );
}

function renderTabletop() {
  const board = $("tabletop");
  board.replaceChildren();
  const n = state.players.length;
  board.dataset.players = String(n);

  const { phase, number, last } = state;
  const roundLabel =
    number + " / " + (state.mode === "survival" ? "∞" : state.total);

  if (phase === "reveal" || phase === "end") {
    board.dataset.view = "split-summary";
    const statusHeading =
      phase === "end"
        ? t("finish")
        : t(state.reason === "skip" ? "skipResult" : state.reason);

    const topHalf = make("div", undefined, "tt-summary tt-rot-180");
    if (phase === "reveal") {
      const topScores = make("div", undefined, "tt-scores");
      topScores.append(...buildScoreStrip());
      topHalf.append(
        make("h2", statusHeading),
        topScores,
        buildRevealContent({ compact: true }),
      );
    } else {
      topHalf.append(
        make("h2", statusHeading),
        buildEndPodium({ compact: true }),
      );
    }
    topHalf.append(
      button(
        t(phase === "end" ? "again" : "next"),
        phase === "end" ? () => leave() : nextRound,
        "primary",
      ),
    );

    const bottomHalf = make("div", undefined, "tt-summary");
    if (phase === "reveal") {
      const botScores = make("div", undefined, "tt-scores");
      botScores.append(...buildScoreStrip());
      bottomHalf.append(
        make("h2", statusHeading),
        botScores,
        buildRevealContent({ compact: false }),
      );
    } else {
      bottomHalf.append(
        make("h2", statusHeading),
        buildEndPodium({ compact: false }),
      );
    }
    bottomHalf.append(
      button(
        t(phase === "end" ? "again" : "next"),
        phase === "end" ? () => leave() : nextRound,
        "primary",
      ),
    );

    board.append(topHalf, bottomHalf);
    return;
  }

  board.dataset.view = "cells";
  const order = n === 2 ? [1, 0] : n === 3 ? [1, 2, 0] : [2, 3, 0, 1];

  for (const seat of order) {
    const p = state.players[seat];
    const angle = seatAngles[seat] ?? 0;
    const cell = make(
      "div",
      undefined,
      "tt-cell" +
        (p.lives === 0 ? " gone" : "") +
        (n === 3 && seat === 0 ? " tt-span-2" : ""),
    );
    cell.dataset.seat = seat;
    cell.dataset.angle = String(angle);

    const inner = make("div", undefined, "tt-inner");

    const head = make("div", undefined, "tt-head");
    const who = make("div", undefined, "tt-who");
    who.append(make("strong", p.name), make("span", p.points + " pt"));
    if (state.mode === "survival") {
      who.append(
        make("span", "♥".repeat(p.lives) + "♡".repeat(3 - p.lives), "hearts"),
      );
    }
    const rotBtn = button("↻", () => rotateSeatAngle(seat), "tt-rot-btn");
    rotBtn.title = t("rotateSeat");
    rotBtn.setAttribute("aria-label", t("rotateSeat"));
    head.append(who, rotBtn);

    const qBox = make(
      "div",
      undefined,
      "tt-question" + (phase === "listen" && audioPlaying ? " moving" : ""),
    );
    const qTop = make("div", undefined, "tt-qtop");
    const miniVinyl = make("div", undefined, "vinyl mini");
    miniVinyl.setAttribute("aria-hidden", "true");
    miniVinyl.append(make("i", "48"));
    const qTitles = make("div", undefined, "tt-qtitles");
    qTitles.append(
      make("small", roundLabel),
      make("strong", t(state.section)),
      make("p", stagePromptText()),
    );
    qTop.append(miniVinyl, qTitles);
    qBox.append(qTop);

    const solvedNodes = buildSolvedNodes(state.solved);
    if (solvedNodes.length) {
      const sWrap = make("div", undefined, "solved-box compact");
      sWrap.append(...solvedNodes);
      qBox.append(sWrap);
    }
    if (last && phase === "listen") {
      qBox.append(
        make(
          "div",
          playerName(last.player) + " " + formatDelta(last.delta),
          "tt-last",
        ),
      );
    }

    const controls = make("div", undefined, "tt-controls");
    const buzzBtn = button(
      p.name + " · " + t("buzz"),
      () => buzz(seat),
      "buzz",
    );
    buzzBtn.dataset.seat = seat;
    buzzBtn.onpointerdown = (e) => {
      if (e.button === 0 && !buzzBtn.disabled) buzz(seat);
    };
    buzzBtn.disabled =
      phase !== "listen" ||
      !armed ||
      !p.lives ||
      state.attempted.includes(seat);
    controls.append(buzzBtn);

    if (["listen", "prepare"].includes(phase)) {
      const subRow = make("div", undefined, "tt-subrow");
      if (phase === "listen") {
        subRow.append(
          localAutoplayBlocked
            ? button(t("tapUnlockPlay"), tapToUnlockAndSync, "unlock-play-btn")
            : button(t(armed || audioPlaying ? "replay" : "play"), () => {
                player.unlock();
                play();
              }),
        );
      } else if (mediaFailed && media) {
        subRow.append(
          button(t("play"), () => {
            player.unlock();
            prepare(media);
          }),
        );
      }
      if (p.lives > 0) {
        const voted = state.skipVotes?.includes(seat);
        const skipBtn = button(
          skipLabelFor(seat),
          () => toggleSkip(seat),
          "tt-skip" + (voted ? " voted" : ""),
        );
        skipBtn.setAttribute("aria-pressed", voted ? "true" : "false");
        subRow.append(skipBtn);
      }
      controls.append(subRow);
    }

    inner.append(head, qBox, controls);
    cell.append(inner);
    board.append(cell);
  }
}

function render() {
  if (!state) return;
  updateBodyMode();
  const tabletop = isTabletop();
  const { phase, number, last } = state,
    act = $("actions"),
    result = $("result");

  act.replaceChildren();
  result.replaceChildren();

  $("progress").textContent =
    (room ? playerName(room.seat) + " · " : "") +
    t(state.mode) +
    " · " +
    number +
    " / " +
    (state.mode === "survival" ? "∞" : state.total);

  $("classicView").hidden = tabletop;
  $("tabletop").hidden = !tabletop;

  const showAns = myTurn();
  const answerWrap = $("answerWrap");
  answerWrap.hidden = !showAns;
  answerWrap.classList.toggle("modal", tabletop && showAns);

  if (showAns) {
    const ownerAngle = tabletop ? seatAngles[state.owner] ?? 0 : 0;
    const effectiveAngle = answerFlipped ? 0 : ownerAngle;
    $("answer").dataset.angle = String(effectiveAngle);
    $("answerTitle").textContent =
      playerName(state.owner) + " · " + t("answer");

    const tools = $("answerTools");
    tools.replaceChildren();
    if (tabletop && ownerAngle !== 0) {
      tools.append(
        button(
          t("flipPanel"),
          () => {
            answerFlipped = !answerFlipped;
            render();
          },
          "mini-btn",
        ),
      );
    }
    tools.append(button(releaseButtonLabel(), releaseOrGiveUp, "mini-btn"));
    answerUI();
  } else {
    $("answer").dataset.angle = "0";
  }

  if (tabletop) {
    renderTabletop();
    return;
  }

  $("sectionTitle").textContent =
    phase === "end" ? t("finish") : t(state.section);
  $("scores").hidden = phase === "end";
  $("stage").hidden = phase === "end";
  if (phase !== "end") {
    $("scores").replaceChildren(...buildScoreStrip());
    $("stage").classList.toggle("moving", phase === "listen" && audioPlaying);
    $("stageText").textContent = stagePromptText();
  }

  const solvedBox = $("solvedBox");
  const solvedNodes =
    phase !== "reveal" && phase !== "end" ? buildSolvedNodes(state.solved) : [];
  solvedBox.hidden = !solvedNodes.length;
  solvedBox.replaceChildren(...solvedNodes);

  if (phase === "listen") {
    if (localAutoplayBlocked) {
      act.append(
        button(
          t("tapUnlockPlay"),
          tapToUnlockAndSync,
          "primary unlock-play-btn",
        ),
      );
    } else {
      state.players.forEach((p, i) => {
        if (room && i !== room.seat) return;
        const b = button(p.name + " · " + t("buzz"), () => buzz(i), "buzz");
        b.dataset.seat = i;
        b.onpointerdown = (e) => {
          if (e.button === 0 && !b.disabled) buzz(i);
        };
        b.disabled = !armed || !p.lives || state.attempted.includes(i);
        act.append(b);
      });
      if (!room || armed) {
        act.append(
          button(t(armed || audioPlaying ? "replay" : "play"), () => {
            player.unlock();
            play();
          }),
        );
      }
    }
    if (room && !armed && !localAutoplayBlocked) {
      result.textContent = t("wait");
    } else if (last) {
      result.textContent =
        playerName(last.player) + " " + formatDelta(last.delta);
    }
  }

  if (mediaFailed && media && ["prepare", "listen"].includes(phase)) {
    act.append(
      button(t("play"), () => {
        player.unlock();
        prepare(media);
      }),
    );
  }

  if (["listen", "prepare"].includes(phase)) {
    const mySeat = room ? room.seat : 0;
    const meAlive =
      state.players[mySeat] &&
      (state.mode !== "survival" || state.players[mySeat].lives > 0);
    if (meAlive) {
      const voted = state.skipVotes?.includes(mySeat);
      const skipBtn = button(
        skipLabelFor(mySeat),
        () => toggleSkip(mySeat),
        voted ? "skip-btn voted" : "skip-btn",
      );
      skipBtn.setAttribute("aria-pressed", voted ? "true" : "false");
      act.append(skipBtn);
    }
  }

  if (phase === "reveal") {
    result.append(buildRevealContent({ compact: false }));
    if (owner()) act.append(button(t("next"), nextRound, "primary"));
  }

  if (phase === "end") {
    result.append(buildEndPodium({ compact: false }));
    act.append(button(t("again"), () => leave(), "primary"));
  }
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    stopSound();
    player.invalidateUnlock();
    if (room && state?.phase === "listen" && !armed) {
      localAutoplayBlocked = true;
      if (room.host) handleSeatPlayBlocked(0);
      else room.send({ type: "playBlocked", n: state.number });
    }
    if (state) render();
  }
});
window.addEventListener("pagehide", () => {
  stopCelebration();
  stopPingLoop();
  stopMic(true);
  stopSound();
  room?.close();
});
translatePage();
const invite = new URLSearchParams(location.search).get("room");
if (/^[A-Z2-9]{6}$/.test(invite || "")) {
  $("code").value = invite;
  joinForm();
}