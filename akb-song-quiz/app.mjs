import {
  recordings as rawLibrary,
  quizSongs as library,
  matches,
  relatedHits,
} from "./songs.mjs";
import { createGame, sections } from "./engine.mjs";
import { createCluePlayer, getItunesMeta } from "./sound.mjs";
import { languages, locale, translate } from "./i18n.mjs";
import { connectRoom, makeCode } from "./room.mjs";

const $ = (id) => document.getElementById(id);
const songById = new Map(library.map((s) => [s.id, s]));
const blockedIds = new Set();

const config = {
  mode: "classic",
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
function show(s) {
  screen = s;
  for (const id of ["setup", "lobby", "match"]) $(id).hidden = id !== s;
  window.scrollTo(0, 0);
}
function owner() {
  return !room || room.host;
}
function myTurn() {
  return state?.phase === "answer" && (!room || state.owner === room.seat);
}

function pools() {
  const usable = library.filter((s) => !blockedIds.has(s.id));
  const ytIds = usable
    .filter((s) => localSources.has(s.id) || s.video)
    .map((s) => s.id);
  const trioIds = usable
    .filter(
      (s) =>
        (localSources.has(s.id) &&
          Number.isFinite(chorusCues[s.id]) &&
          chorusCues[s.id] >= 0) ||
        s.apple,
    )
    .map((s) => s.id);
  return { intro: ytIds, outro: ytIds, trio: trioIds };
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

function lobbyInfo() {
  $("roomInfo").hidden = !room;
  $("roomCode").textContent = room?.code || "";
  $("seats").textContent = room
    ? "P" +
      (room.seat + 1) +
      " · " +
      t("players") +
      " " +
      connected.length +
      (room.host ? " / " + config.players : "")
    : "";
  $("roomStart").hidden = !room?.host;
  $("roomStart").disabled = connected.length !== config.players;
}

async function roomOpen(host, code) {
  player.unlock();
  if (host && !valid()) return;
  show("lobby");
  $("joinForm").hidden = true;
  message("connecting");
  roomAbort?.abort();
  const ctrl = (roomAbort = new AbortController());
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
    lobbyInfo();
    message("");
  } catch (e) {
    if (!ctrl.signal.aborted) leave(e.message === "full" ? "full" : "network");
  }
}
$("host").onclick = () => roomOpen(true, makeCode());
function joinForm() {
  show("lobby");
  lobbyInfo();
  $("joinForm").hidden = false;
  $("code").focus();
}
$("join").onclick = joinForm;
$("joinForm").onsubmit = (e) => {
  e.preventDefault();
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
    $("query").value = "";
  }
  if (changed || phase !== s.phase) {
    stopMic();
    message("");
  }
  if (s.phase !== "listen" && s.phase !== "prepare") stopSound();
  if (s.phase === "answer" && phase !== "answer") {
    selected = [];
    $("query").value = "";
  }
  state = s;
  if (screen !== "match") show("match");
  render();
  if (phase === "answer" && s.phase === "listen" && media) play();
}

async function start() {
  player.unlock();
  if (!valid() || (room && (!room.host || connected.length !== config.players)))
    return;
  game = createGame(config, pools());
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
    if (msg.type === "answer" && Array.isArray(msg.ids) && msg.ids.length <= 3)
      submit(id, msg.ids, msg.n);
    if (msg.type === "yield" && game.yieldTurn(id, msg.n)) broadcast();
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
  if (!armed || state.phase !== "listen") return;
  if (owner()) claim(id, state.number);
  else room.send({ type: "buzz", n: state.number });
}
function submit(id, ids, n) {
  if (game.submit(id, n, ids)) broadcast();
}
function sendAnswer(ids) {
  if (!myTurn()) return;
  if (owner()) submit(state.owner, ids, state.number);
  else room.send({ type: "answer", n: state.number, ids });
}
function answerCount() {
  return state?.section === "trio" ? 3 : 1;
}
function addSong(s) {
  if (!myTurn() || !s) return;
  if (answerCount() === 1) selected = [];
  if (selected.some((v) => v.id === s.id) || selected.length >= answerCount())
    return;
  selected.push(s);
  $("query").value = "";
  answerUI();
}
function answerUI() {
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
    (s) => !selected.some((v) => v.id === s.id),
  );
  const hits = matches(q, available),
    related = relatedHits(hits, available);
  const suggest = (s) => button(s.title, () => addSong(s));
  $("suggest").replaceChildren(...hits.slice(0, 7).map(suggest));
  if (related.length)
    $("suggest").append(make("small", t("related")), ...related.map(suggest));
  $("submit").disabled =
    selected.length + (q.trim() ? 1 : 0) !== answerCount();
}
$("query").oninput = () => {
  if (answerCount() === 1) selected = [];
  answerUI();
};
$("answer").onsubmit = (e) => {
  e.preventDefault();
  const ids = selected.map((s) => s.id),
    q = $("query").value.trim();
  if (q) ids.push(matches(q, library, true)[0]?.id ?? "?");
  if (ids.length === answerCount()) sendAnswer(ids);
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
    const alternatives = Array.from(e.results[0], (r) => r.transcript.trim());
    if (!direct) {
      $("query").value = alternatives[0];
      $("query").dispatchEvent(new Event("input"));
      message("");
      return;
    }
    const found = alternatives
      .map((text) => matches(text, library, true)[0])
      .find(Boolean);
    if (!found) {
      $("query").value = alternatives[0];
      selected = [];
      answerUI();
      message("micFail");
      return;
    }
    message("");
    addSong(found);
    if (selected.length === answerCount())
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
    // 排除 YouTube 已移除影片時回傳嘅 120x90 灰色預設圖
    if (img.src.includes("ytimg.com") && img.naturalWidth <= 120) {
      tryNext();
      return;
    }
    img.hidden = false;
  };
  img.onerror = () => tryNext();
  tryNext();
}

function render() {
  if (!state) return;
  const { players, phase, number, last } = state,
    act = $("actions"),
    result = $("result");
  act.replaceChildren();
  result.replaceChildren();
  $("sectionTitle").textContent =
    phase === "end" ? t("finish") : t(state.section);
  $("progress").textContent =
    (room ? "P" + (room.seat + 1) + " · " : "") +
    t(state.mode) +
    " · " +
    number +
    " / " +
    (state.mode === "survival" ? "∞" : state.total);
  $("scores").replaceChildren(
    ...players.map((p, i) => {
      const el = make(
        "div",
        undefined,
        "score" + (p.lives === 0 ? " gone" : ""),
      );
      el.append(
        make("b", "P" + (i + 1)),
        make("span", String(p.points) + " pt"),
      );
      if (state.mode === "survival")
        el.append(
          make("span", "♥".repeat(p.lives) + "♡".repeat(3 - p.lives), "hearts"),
        );
      return el;
    }),
  );
  $("stage").classList.toggle("moving", phase === "listen" && audioPlaying);
  $("stageText").textContent =
    phase === "answer"
      ? "P" + (state.owner + 1) + " · " + t("answer")
      : phase === "reveal"
        ? t(state.reason === "skip" ? "skipResult" : state.reason)
        : t(
            { end: "finish", listen: "listen", prepare: "prepare" }[phase] ||
              "wait",
          );
  $("answer").hidden = !myTurn();
  if (myTurn()) {
    $("answerTitle").textContent =
      "P" + (state.owner + 1) + " · " + t("answer");
    answerUI();
  }
  if (phase === "answer" && (owner() || myTurn()))
    act.append(
      button(
        t("yield"),
        () => {
          if (owner()) {
            if (game.yieldTurn(state.owner, state.number)) broadcast();
          } else room.send({ type: "yield", n: state.number });
        },
        "back",
      ),
    );
  if (phase === "listen") {
    players.forEach((p, i) => {
      if (room && i !== room.seat) return;
      const b = button(
        "P" + (i + 1) + " · " + t("buzz"),
        () => buzz(i),
        "buzz",
      );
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
    if (last && !last.right)
      result.textContent = "P" + (last.player + 1) + " −1";
  }
  if (mediaFailed && media && ["prepare", "listen"].includes(phase))
    act.append(
      button(t("play"), () => {
        player.unlock();
        prepare(media);
      }),
    );
  if (["listen", "prepare"].includes(phase) && owner())
    act.append(
      button(
        t("skip"),
        () => {
          if (game.pass()) broadcast();
        },
        "back",
      ),
    );
  if (phase === "reveal") {
    if (last)
      result.append(
        make("b", "P" + (last.player + 1) + (last.right ? " +1" : " −1")),
      );
    for (const id of state.answer) {
      const song =
        songById.get(id) || rawLibrary.find((v) => v.id === id);
      if (!song) continue;
      const card = make("div", undefined, "reveal-card");
      const cover = new Image();
      cover.className = "reveal-thumb";
      cover.alt = song.title;
      cover.hidden = true;
      card.append(cover);
      attachRevealThumb(cover, song);

      card.append(make("strong", song.title, "reveal-title"));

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
      result.append(card);
    }
    if (owner()) act.append(button(t("next"), nextRound, "primary"));
  }
  if (phase === "end") {
    const ranking = players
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
      result.append(
        make(
          "div",
          rank + " · P" + (p.id + 1) + " " + p.points + " pt",
          "ranking",
        ),
      );
    });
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
