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

const $ = (id) => document.getElementById(id);
const songById = new Map(library.map((s) => [s.id, s]));
const blockedIds = new Set();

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

const config = {
  mode: "classic",
  category: "all",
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
  room,
  roomAbort,
  connected = [],
  game,
  state,
  media,
  mediaFailed = false;
let selected = [],
  recognition,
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

const hash = new URLSearchParams(location.hash.slice(1));
function readLang() {
  try {
    return (
      localStorage.getItem("tool48_lang") ||
      localStorage.setItem === undefined ||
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
function updateBodyMode() {
  document.body.classList.toggle(
    "tabletop-active",
    screen === "match" && isTabletop(),
  );
}
function show(s) {
  screen = s;
  for (const id of ["setup", "lobby", "match"]) $(id).hidden = id !== s;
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

function pools(cat = config.category) {
  const subset = filterByCategory(cat, library).filter(
    (s) => !blockedIds.has(s.id),
  );
  const ytIds = subset
    .filter((s) => localSources.has(s.id) || s.video)
    .map((s) => s.id);
  const trioIds = subset
    .filter(
      (s) =>
        (localSources.has(s.id) &&
          Number.isFinite(chorusCues[s.id]) &&
          chorusCues[s.id] >= 0) ||
        s.apple ||
        s.video,
    )
    .map((s) => s.id);
  return { intro: ytIds, outro: ytIds, trio: trioIds };
}

function playableCount(cat = config.category) {
  const p = pools(cat);
  return new Set([...p.intro, ...p.trio]).size;
}

function hasAudio() {
  const p = pools();
  return p.intro.length > 0 || p.outro.length > 0 || p.trio.length >= 3;
}

function valid() {
  if (!hasAudio()) {
    message("noAudio");
    return false;
  }
  try {
    createGame(config, pools());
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

  $("categories").replaceChildren(
    ...CATEGORIES.map((cat) => {
      const b = button(
        "",
        () => {
          config.category = cat;
          message("");
          setup();
        },
        cat === "kickoff2027" || cat === "all" ? "cat-wide" : "",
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

function stopMic() {
  if (recognition) {
    recognition.onend = recognition.onerror = recognition.onresult = null;
    recognition.abort();
    recognition = null;
  }
}
function stopSound() {
  player.pause();
  audioPlaying = false;
}
function resetMedia() {
  loadToken++;
  stopSound();
  player.clear();
  media = null;
  armed = false;
  mediaFailed = false;
}
function leave(reason = "") {
  stopMic();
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
    limit: config.players,
  };
  roomMetaInfo = payload;
  room.broadcast(payload);
}

function lobbyInfo() {
  $("roomInfo").hidden = !room;
  if (!room) return;
  $("roomCode").textContent = room.code || "";

  const activeMode = room.host ? config.mode : roomMetaInfo?.mode || config.mode;
  const activeCat = room.host
    ? config.category
    : roomMetaInfo?.category || config.category;
  const limit = room.host ? config.players : roomMetaInfo?.limit || "";

  $("roomMeta").textContent =
    t(activeMode) +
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
      const text =
        nm + (seatId === room.seat ? " (" + t("you") + ")" : "");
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
  if (host && !valid()) return;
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
    } else {
      roomNames[room.seat] = cleanName(myOnlineName, room.seat);
      room.send({ type: "name", name: myOnlineName });
    }
    lobbyInfo();
    message("");
  } catch (e) {
    if (!ctrl.signal.aborted) leave(e.message === "full" ? "full" : "network");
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

function broadcast() {
  if (room?.host) room.broadcast({ type: "state", state: game.state });
  applyState(structuredClone(game.state));
}
function applyState(s) {
  const changed = state?.number !== s.number,
    phase = state?.phase;
  if (changed) {
    resetMedia();
    selected = [];
    answerFlipped = false;
    $("query").value = "";
  }
  if (changed || phase !== s.phase) {
    stopMic();
    message("");
  }
  if (s.phase !== "listen" && s.phase !== "prepare") stopSound();
  if (s.phase === "answer" && phase !== "answer") {
    selected = [];
    answerFlipped = false;
    $("query").value = "";
  }
  state = s;
  if (screen !== "match") show("match");
  else updateBodyMode();
  render();
  if (phase === "answer" && s.phase === "listen" && media) play();
}

async function start() {
  player.unlock();
  if (!valid() || (room && (!room.host || connected.length !== config.players)))
    return;
  const names = room
    ? Array.from({ length: config.players }, (_, i) =>
        cleanName(roomNames[i], i),
      )
    : Array.from({ length: config.players }, (_, i) =>
        cleanName(localNames[i], i),
      );
  seatAngles = defaultAnglesFor(config.players);
  game = createGame({ ...config, names }, pools());
  nextRound();
}
$("start").onclick = start;
$("roomStart").onclick = start;

async function dispatchClue() {
  const packet = {
    type: "clue",
    n: state.number,
    attempt: clueAttempt,
    ids: game.clue,
  };
  room?.broadcast(packet);
  await prepare(packet);
}

async function retryClue(badIds = []) {
  for (const id of badIds) blockedIds.add(id);
  if (
    !owner() ||
    !game ||
    state?.phase !== "prepare" ||
    clueAttempt >= 8 ||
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
  try {
    const ids = packet.ids || [packet.id];
    const expected = state.section === "trio" ? 3 : 1;
    if (ids.length !== expected) throw Error("unavailable");

    const tracks = ids.map((id) => {
      const song = songById.get(id);
      return {
        id,
        title: song?.title || "",
        apple: song?.apple || "",
        video: song?.video || "",
        localUrl: localSources.get(id) || "",
        cue: chorusCues[id],
      };
    });
    if (tracks.some((tr) => !tr.title)) throw Error("unavailable");

    await player.prepare(tracks, state.section);
    if (token !== loadToken) return;
    if (state.phase === "listen") play();
    else if (owner()) readySeat(0);
    else
      room.send({
        type: "ready",
        n: state.number,
        attempt: packet.attempt ?? 0,
      });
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
    room?.broadcast({ type: "play", n: state.number });
    play();
  }
}
function seatHeard(id) {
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
  message("");
  if (owner()) seatHeard(0);
  else room.send({ type: "heard", n: state.number });
  render();
}

async function play() {
  if (state?.phase !== "listen" || document.hidden) return;
  const token = loadToken;
  try {
    await player.play();
    if (token === loadToken && state?.phase === "listen") audible();
  } catch {
    if (token === loadToken && state?.phase === "listen") {
      audioPlaying = false;
      message("mediaFail");
      render();
    }
  }
}

function receive(id, msg) {
  if (!room) return;
  if (room.host) {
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
    if (msg.type === "heard" && state.phase === "listen") seatHeard(id);
    if (msg.type === "buzz" && armed && heard.has(id)) claim(id, msg.n);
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
  if (msg.type === "play" && msg.n === state?.number) play();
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
  return t(voted ? "skipVoted" : "skip") + " (" + votes.length + "/" + req.length + ")";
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

function answerUI() {
  const solvedIds = getSolvedIds();
  const max = maxAnswerCount();

  const ansSolved = $("answerSolved");
  const solvedNodes = buildSolvedNodes(state?.solved);
  ansSolved.hidden = !solvedNodes.length;
  ansSolved.replaceChildren(...solvedNodes);

  const hintEl = $("trioHint");
  if (state?.section === "trio") {
    hintEl.hidden = false;
    hintEl.textContent = t("trioHint", max);
  } else {
    hintEl.hidden = true;
  }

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
  $("submit").disabled =
    state?.section === "trio"
      ? totalCount < 1 || totalCount > max
      : totalCount !== 1;
}

$("query").oninput = () => {
  if (maxAnswerCount() === 1) selected = [];
  answerUI();
};
$("answer").onsubmit = (e) => {
  e.preventDefault();
  const solvedIds = getSolvedIds();
  const available = library.filter((s) => !solvedIds.has(s.id));
  const max = maxAnswerCount();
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

function speech(direct) {
  if (!myTurn()) return;
  stopMic();
  const ASR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!ASR) {
    message("micFail");
    return;
  }
  const rec = (recognition = new ASR());
  rec.lang = $("voiceLang").value;
  rec.interimResults = false;
  rec.maxAlternatives = 5;
  const number = state.number,
    playerSeat = state.owner;
  rec.onresult = (e) => {
    if (!myTurn() || state.number !== number || state.owner !== playerSeat)
      return;
    const solvedIds = getSolvedIds();
    const available = library.filter((s) => !solvedIds.has(s.id));
    const alternatives = Array.from(e.results[0], (r) => r.transcript.trim());
    if (!direct) {
      $("query").value = alternatives[0];
      $("query").dispatchEvent(new Event("input"));
      message("");
      return;
    }
    const found = alternatives
      .map((text) => matches(text, available, true)[0])
      .find(Boolean);
    if (!found) {
      $("query").value = alternatives[0];
      if (maxAnswerCount() === 1) selected = [];
      answerUI();
      message("micFail");
      return;
    }
    message("");
    addSong(found);
    if (selected.length === maxAnswerCount())
      sendAnswer(selected.map((s) => s.id));
  };
  rec.onerror = () => message("micFail");
  rec.onend = () => {
    if (recognition === rec) recognition = null;
    if (notice === "mic") message("");
  };
  try {
    message("mic");
    rec.start();
  } catch {
    message("micFail");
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

function buildEndRankings() {
  const frag = document.createDocumentFragment();
  const ranking = state.players
    .map((p, i) => ({ ...p, id: i }))
    .sort(
      (a, b) =>
        (state.mode === "survival" ? b.lives - a.lives : 0) ||
        b.points - a.points,
    );
  let rank = 1;
  ranking.forEach((p, i) => {
    const prev = ranking[i - 1];
    if (
      prev &&
      (p.points !== prev.points ||
        (state.mode === "survival" && p.lives !== prev.lives))
    )
      rank = i + 1;
    frag.append(
      make(
        "div",
        rank + " · " + p.name + " " + p.points + " pt",
        "ranking",
      ),
    );
  });
  return frag;
}

function stagePromptText() {
  const { phase } = state;
  if (phase === "answer")
    return playerName(state.owner) + " · " + t("answer");
  if (phase === "reveal")
    return t(state.reason === "skip" ? "skipResult" : state.reason);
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
    const topScores = make("div", undefined, "tt-scores");
    topScores.append(...buildScoreStrip());
    topHalf.append(
      make("h2", statusHeading),
      topScores,
      phase === "reveal"
        ? buildRevealContent({ compact: true })
        : buildEndRankings(),
      button(
        t(phase === "end" ? "again" : "next"),
        phase === "end" ? () => leave() : nextRound,
        "primary",
      ),
    );

    const bottomHalf = make("div", undefined, "tt-summary");
    const botScores = make("div", undefined, "tt-scores");
    botScores.append(...buildScoreStrip());
    bottomHalf.append(
      make("h2", statusHeading),
      botScores,
      phase === "reveal"
        ? buildRevealContent({ compact: false })
        : buildEndRankings(),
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
  const order =
    n === 2 ? [1, 0] : n === 3 ? [1, 2, 0] : [2, 3, 0, 1];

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
          button(t(armed || audioPlaying ? "replay" : "play"), () => {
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
    tools.append(
      button(
        t("yield"),
        () => {
          if (owner()) {
            if (game.yieldTurn(state.owner, state.number)) broadcast();
          } else room.send({ type: "yield", n: state.number });
        },
        "mini-btn",
      ),
    );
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
  $("scores").replaceChildren(...buildScoreStrip());
  $("stage").classList.toggle("moving", phase === "listen" && audioPlaying);
  $("stageText").textContent = stagePromptText();

  const solvedBox = $("solvedBox");
  const solvedNodes =
    phase !== "reveal" && phase !== "end" ? buildSolvedNodes(state.solved) : [];
  solvedBox.hidden = !solvedNodes.length;
  solvedBox.replaceChildren(...solvedNodes);

  if (phase === "answer" && owner() && !showAns) {
    act.append(
      button(
        t("yield"),
        () => {
          if (game.yieldTurn(state.owner, state.number)) broadcast();
        },
        "back",
      ),
    );
  }

  if (phase === "listen") {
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
    act.append(
      button(t(armed || audioPlaying ? "replay" : "play"), () => {
        player.unlock();
        play();
      }),
    );
    if (room && audioPlaying && !armed) result.textContent = t("wait");
    if (last)
      result.textContent =
        playerName(last.player) + " " + formatDelta(last.delta);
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
    result.append(buildEndRankings());
    act.append(button(t("again"), () => leave(), "primary"));
  }
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    stopSound();
    if (state) render();
  }
});
window.addEventListener("pagehide", () => {
  stopMic();
  stopSound();
  room?.close();
});
translatePage();
const invite = new URLSearchParams(location.search).get("room");
if (/^[A-Z2-9]{6}$/.test(invite || "")) {
  $("code").value = invite;
  joinForm();
}
