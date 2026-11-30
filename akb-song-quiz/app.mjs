import {
  recordings,
  practice,
  matches,
  normalize,
  relatedHits,
} from "./songs.mjs";
import { createGame, sections } from "./engine.mjs";
import {
  unlock,
  decode,
  playBuffer,
  makeClip,
  silence,
  cueVideo,
  stopVideo,
  removeVideo,
} from "./sound.mjs";
import { languages, locale, translate } from "./i18n.mjs";
import { connectRoom, makeCode } from "./room.mjs";
const $ = (id) => document.getElementById(id);
const config = {
  mode: "classic",
  players: 2,
  counts: { intro: 5, outro: 5 },
};
const files = new Map(),
  customSongs = [];
let lang,
  screen = "setup",
  notice = "",
  room,
  roomAbort,
  connected = [],
  game,
  state,
  library = [],
  buffer,
  playVideo,
  media,
  mediaFailed = false;
let selected = [],
  recognition,
  loadToken = 0,
  audioPlaying = false,
  armed = false,
  ready = new Set(),
  heard = new Set();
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
function selectedBank() {
  return $("bank").value;
}
function localSongs() {
  return {
    files: customSongs,
    practice,
    official: recordings,
  }[selectedBank()];
}
function pools() {
  const ids = localSongs().map((song) => song.id);
  return { intro: ids, outro: ids };
}
function valid() {
  try {
    if (
      selectedBank() === "files" &&
      customSongs.some((s) => !normalize(s.title))
    )
      throw Error();
    if (
      selectedBank() === "files" &&
      new Set(customSongs.map((s) => normalize(s.title))).size !==
        customSongs.length
    )
      throw Error();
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
        config.counts[key] = input.valueAsNumber;
      };
      label.append(input);
      return label;
    }),
  );
  $("bankNote").textContent = t(selectedBank() + "Note");
  $("imports").hidden = selectedBank() !== "files";
}
function renderFiles() {
  $("tracks").replaceChildren(
    ...customSongs.map((s) => {
      const row = make("label"),
        name = make("input");
      name.value = s.title;
      name.setAttribute("aria-label", t("search"));
      name.oninput = () => {
        s.title = name.value;
      };
      row.append(
        name,
        button("×", () => {
          files.delete(s.id);
          customSongs.splice(customSongs.indexOf(s), 1);
          renderFiles();
        }),
      );
      return row;
    }),
  );
}
$("file").onchange = (e) => {
  for (const blob of e.target.files) {
    const title = blob.name.replace(/\.[^.]+$/, "").replace(/^\d+[\s._-]+/, "");
    const found = matches(title, recordings, true)[0],
      id = crypto.randomUUID();
    customSongs.push({
      id,
      title: found?.title || title,
      aliases: found?.aliases || [],
    });
    files.set(id, blob);
  }
  e.target.value = "";
  renderFiles();
};
$("bank").onchange = setup;
function translatePage() {
  document.documentElement.lang = lang;
  $("lang").value = lang;
  document
    .querySelectorAll("[data-t]")
    .forEach((el) => (el.textContent = t(el.dataset.t)));
  $("query").placeholder = t("search");
  setup();
  renderFiles();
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
  silence();
  stopVideo();
  audioPlaying = false;
}
function resetMedia() {
  loadToken++;
  stopSound();
  removeVideo();
  buffer = null;
  playVideo = null;
  media = null;
  armed = false;
  mediaFailed = false;
  $("video").hidden = true;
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
  if (host && !valid()) return;
  show("lobby");
  $("joinForm").hidden = true;
  message("connecting");
  roomAbort?.abort();
  const ctrl = (roomAbort = new AbortController());
  lobbyInfo();
  try {
    await unlock();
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
  showMatch();
  render();
  if (phase === "answer" && s.phase === "listen" && media) play();
}
function showMatch() {
  if (screen !== "match") show("match");
}
async function start() {
  if (!valid() || (room && (!room.host || connected.length !== config.players)))
    return;
  try {
    await unlock();
  } catch {
    message("mediaFail");
    return;
  }
  library = localSongs().map(({ id, title, aliases, video, year, apple }) => ({
    id,
    title,
    aliases,
    video,
    year,
    apple,
  }));
  game = createGame(config, pools());
  room?.broadcast({ type: "init", library });
  nextRound();
}
$("start").onclick = start;
$("roomStart").onclick = start;
async function nextRound() {
  if (!game?.next()) return;
  ready = new Set();
  heard = new Set();
  broadcast();
  if (state.phase === "end") return;
  await prepareHost();
}
async function prepareHost() {
  const token = ++loadToken;
  mediaFailed = false;
  render();
  message("");
  const source = localSongs().find((song) => song.id === game.clue[0]);
  const packet = { type: "clue", n: state.number, section: state.section };
  try {
    if (source.mv) {
      packet.video = source.mv;
      packet.start = state.section === "intro" ? source.musicStart : source.musicEnd - 8;
    } else {
      const clip = await makeClip(source, state.section, files);
      if (token !== loadToken) return;
      packet.bytes = clip.bytes;
      buffer = clip.buffer;
    }
    if (token !== loadToken) return;
    room?.broadcast(packet);
    await prepare(packet, true);
  } catch (error) {
    if (token === loadToken) {
      console.warn("Question render:", error.message);
      mediaFailed = true;
      message("mediaFail");
      render();
    }
  }
}
async function prepare(packet, hostBuffer = false) {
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
    if (packet.video) {
      $("video").hidden = false;
      playVideo = await cueVideo(
        $("video"),
        packet.video,
        packet.start,
        () => message("nativePlay"),
        (code) => {
          if (token !== loadToken) return;
          mediaFailed = true;
          message("mediaFail");
          if (Number.isInteger(code))
            console.warn("YouTube player error", code);
          render();
        },
        () => {
          if (token === loadToken && state.phase === "listen") audible();
          else stopVideo();
        },
      );
    } else if (!hostBuffer) {
      const bytes =
        packet.bytes instanceof Blob
          ? await packet.bytes.arrayBuffer()
          : packet.bytes;
      buffer = await decode(bytes);
    }
    if (token !== loadToken) return;
    if (state.phase === "listen") play();
    else if (owner()) readySeat(0);
    else room.send({ type: "ready", n: state.number });
    render();
  } catch (error) {
    if (token === loadToken) {
      console.warn(
        "Question playback:",
        error.message,
        packet.bytes?.constructor?.name,
      );
      mediaFailed = true;
      message("mediaFail");
      render();
    }
  }
}
function readySeat(id) {
  ready.add(id);
  if ((!room || ready.size === config.players) && game.open()) {
    broadcast();
    launch();
  }
}
function launch() {
  room?.broadcast({ type: "play", n: state.number });
  play();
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
  if (audioPlaying) return;
  audioPlaying = true;
  mediaFailed = false;
  message("");
  if (owner()) seatHeard(0);
  else room.send({ type: "heard", n: state.number });
  render();
}
async function play() {
  if (state?.phase !== "listen" || document.hidden) return;
  if (buffer) {
    playBuffer(buffer);
    audible();
  } else if (playVideo) {
    playVideo();
  }
}
function receive(id, msg) {
  if (!room) return;
  if (room.host) {
    if (!state || msg.n !== state.number) return;
    if (msg.type === "ready" && state.phase === "prepare") readySeat(id);
    if (msg.type === "heard" && state.phase === "listen") seatHeard(id);
    if (msg.type === "buzz" && armed && heard.has(id)) claim(id, msg.n);
    if (msg.type === "answer" && Array.isArray(msg.ids) && msg.ids.length === 1)
      submit(id, msg.ids, msg.n);
    if (msg.type === "yield" && game.yieldTurn(id, msg.n)) broadcast();
    return;
  }
  if (msg.type === "init") {
    library = msg.library;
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
  if (!game.buzz(id, n)) return;
  broadcast();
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
function addSong(s) {
  if (!myTurn() || !s) return;
  selected = [s];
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
  $("submit").disabled = selected.length + (q.trim() ? 1 : 0) !== 1;
}
$("query").oninput = () => {
  selected = [];
  answerUI();
};
$("answer").onsubmit = (e) => {
  e.preventDefault();
  const ids = selected.map((s) => s.id),
    q = $("query").value.trim();
  if (q) ids.push(matches(q, library, true)[0]?.id ?? "?");
  if (ids.length === 1) sendAnswer(ids);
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
    player = state.owner;
  rec.onresult = (e) => {
    if (!myTurn() || state.number !== number || state.owner !== player) return;
    const alternatives = Array.from(e.results[0], (r) => r.transcript.trim());
    if (!direct) {
      $("query").value = alternatives[0];
      $("query").dispatchEvent(new Event("input"));
      message("");
      return;
    }
    const found = alternatives.map((text) => matches(text, library, true)[0]).find(Boolean);
    if (!found) {
      $("query").value = alternatives[0];
      selected = [];
      answerUI();
      message("micFail");
      return;
    }
    message("");
    sendAnswer([found.id]);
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
  $("video").hidden = !media?.video || !["prepare", "listen"].includes(phase);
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
    if (!media?.video || audioPlaying)
      act.append(
        button(t(audioPlaying ? "replay" : "play"), () => {
          unlock()
            .then(play)
            .catch(() => message("mediaFail"));
        }),
      );
    if (room && audioPlaying && !armed) result.textContent = t("wait");
    if (last && !last.right)
      result.textContent = "P" + (last.player + 1) + " −1";
  }
  if (mediaFailed && ["prepare", "listen"].includes(phase))
    act.append(
      button(t("play"), () => {
        if (media) prepare(media, !!buffer);
        else if (owner()) prepareHost();
      }),
    );
  if (mediaFailed && media?.video) {
    const a = make("a", "YouTube Music ↗");
    a.href = "https://music.youtube.com/watch?v=" + media.video;
    a.target = "_blank";
    a.rel = "noopener";
    act.append(a);
  }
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
      const song = library.find((v) => v.id === id);
      if (!song) continue;
      if (song.video) {
        result.append(make("div", song.title));
        const a = make("a", "YouTube Music ↗");
        a.href = "https://music.youtube.com/watch?v=" + song.video;
        a.target = "_blank";
        a.rel = "noopener";
        result.append(a);
        if (song.apple) {
          const link = make("a", "Apple Music ↗");
          link.href = "https://music.apple.com/jp/song/" + song.apple;
          link.target = "_blank";
          link.rel = "noopener";
          result.append(link);
          result.append(
            button(t("previewApple"), () => {
              result.querySelector(".apple-preview")?.remove();
              const frame = make("iframe", undefined, "apple-preview");
              frame.src = "https://embed.music.apple.com/jp/song/" + song.apple;
              frame.title = "Apple Music · " + song.title;
              frame.allow = "autoplay *; encrypted-media *; fullscreen *";
              link.after(frame);
            }),
          );
        }
      } else result.append(make("div", song.title));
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
          rank + " · P" + (p.id + 1) + "　" + p.points + " pt",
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
