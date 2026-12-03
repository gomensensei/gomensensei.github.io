import { cleanSongTitle, normalize } from "./songs.mjs";

const INTRO_TRIO_SECONDS = 30;
const OUTRO_SECONDS = 15;
const clipSecondsFor = (section) =>
  section === "outro" ? OUTRO_SECONDS : INTRO_TRIO_SECONDS;

const SILENT_WAV =
  "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";
const NON_VOCAL_RE = /(?:off\s*vocal|カラオケ|instrumental)/i;

const itunesCache = new Map();
let ytApiPromise = null;

function setQuizMediaSession() {
  if (!navigator.mediaSession) return;
  if (window.MediaMetadata) {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: "AKB楽曲愛選手権",
      artist: "Tool48",
    });
  }
  for (const action of [
    "play",
    "pause",
    "seekbackward",
    "seekforward",
    "previoustrack",
    "nexttrack",
  ]) {
    try {
      navigator.mediaSession.setActionHandler(action, () => {});
    } catch {}
  }
}

function createShieldAudio() {
  const a = new Audio(SILENT_WAV);
  a.loop = true;
  a.volume = 0.001;
  a.playsInline = true;
  return {
    unlock() {
      a.play()
        .then(() => a.pause())
        .catch(() => {});
    },
    start() {
      a.play().catch(() => {});
      setQuizMediaSession();
    },
    stop() {
      a.pause();
    },
  };
}

function jsonpRequest(url, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(Error("aborted"));
    const cb = "__tool48_it_" + Math.random().toString(36).slice(2);
    const script = document.createElement("script");
    const timer = setTimeout(
      () => cleanup(() => reject(Error("itunes timeout"))),
      8000,
    );
    function cleanup(done) {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      delete window[cb];
      script.remove();
      done();
    }
    function onAbort() {
      cleanup(() => reject(Error("aborted")));
    }
    window[cb] = (data) => cleanup(() => resolve(data));
    script.onerror = () => cleanup(() => reject(Error("itunes jsonp")));
    signal?.addEventListener("abort", onAbort, { once: true });
    script.src = url + (url.includes("?") ? "&" : "?") + "callback=" + cb;
    document.head.append(script);
  });
}

async function fetchItunesJson(url, signal) {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5500);
    const onAbort = () => ctrl.abort();
    signal?.addEventListener("abort", onAbort, { once: true });
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) throw Error("status");
      return await res.json();
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    }
  } catch (err) {
    if (signal?.aborted) throw err;
    return jsonpRequest(url, signal);
  }
}

export async function getItunesMeta(song, signal) {
  if (!song) return null;
  const cacheKey = song.id || song.apple || song.title;
  if (itunesCache.has(cacheKey)) return itunesCache.get(cacheKey);

  const task = (async () => {
    let picked = null;
    if (song.apple) {
      const url =
        "https://itunes.apple.com/lookup?id=" +
        encodeURIComponent(song.apple) +
        "&country=jp";
      const data = await fetchItunesJson(url, signal);
      picked = (data?.results || []).find(
        (r) =>
          (r.previewUrl || r.artworkUrl100) &&
          !NON_VOCAL_RE.test(r.trackName || ""),
      );
    }

    if (!picked?.previewUrl && song.title) {
      const clean = cleanSongTitle(song.title);
      const target = normalize(clean);
      const url =
        "https://itunes.apple.com/search?term=" +
        encodeURIComponent("AKB48 " + clean) +
        "&country=jp&media=music&entity=song&limit=8";
      const data = await fetchItunesJson(url, signal);
      const candidates = (data?.results || []).filter(
        (r) => r.previewUrl && !NON_VOCAL_RE.test(r.trackName || ""),
      );
      picked =
        candidates.find(
          (r) => normalize(cleanSongTitle(r.trackName || "")) === target,
        ) ||
        candidates.find((r) =>
          normalize(r.trackName || "").startsWith(target),
        ) ||
        picked;
    }

    if (!picked) return { previewUrl: "", artworkUrl: "" };
    return {
      previewUrl: picked.previewUrl || "",
      artworkUrl: (picked.artworkUrl100 || "").replace(
        /\/\d+x\d+(?:bb)?\./,
        "/300x300bb.",
      ),
    };
  })();

  itunesCache.set(cacheKey, task);
  try {
    return await task;
  } catch (err) {
    itunesCache.delete(cacheKey);
    throw err;
  }
}

function loadYouTubeAPI() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (ytApiPromise) return ytApiPromise;
  ytApiPromise = new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ytApiPromise = null;
      reject(Error("yt api timeout"));
    }, 12000);
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      clearTimeout(timer);
      if (typeof prev === "function") prev();
      resolve(window.YT);
    };
    if (!document.querySelector('script[src*="youtube.com/iframe_api"]')) {
      const script = document.createElement("script");
      script.src = "https://www.youtube.com/iframe_api";
      script.onerror = () => {
        clearTimeout(timer);
        ytApiPromise = null;
        reject(Error("yt api load"));
      };
      document.head.append(script);
    }
  });
  return ytApiPromise;
}

function getYtWrap() {
  let wrap = document.getElementById("yt-player-wrap");
  if (!wrap) {
    wrap = document.createElement("div");
    wrap.id = "yt-player-wrap";
    wrap.setAttribute("aria-hidden", "true");
    wrap.style.cssText =
      "position:fixed;top:-9999px;left:-9999px;width:200px;height:200px;opacity:0;pointer-events:none;overflow:hidden;z-index:-1";
    document.body.append(wrap);
  }
  return wrap;
}

function createYouTubeSlot(index, onClipEnded) {
  let playerPromise = null;
  let ytInstance = null;
  let start = 0;
  let end = INTRO_TRIO_SECONDS;
  let generation = 0;
  let playingActive = false;
  let stopTimer;
  let pollTimer;
  const stateListeners = new Set();
  const errorListeners = new Set();

  function ensurePlayer() {
    if (playerPromise) return playerPromise;
    playerPromise = (async () => {
      const YT = await loadYouTubeAPI();
      const wrap = getYtWrap();
      const el = document.createElement("div");
      el.id = "yt-clue-slot-" + index;
      wrap.append(el);
      return await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          playerPromise = null;
          el.remove();
          reject(Error("yt init timeout"));
        }, 12000);
        const p = new YT.Player(el, {
          width: "200",
          height: "200",
          host: "https://www.youtube.com",
          playerVars: {
            autoplay: 0,
            controls: 0,
            disablekb: 1,
            fs: 0,
            iv_load_policy: 3,
            modestbranding: 1,
            playsinline: 1,
            rel: 0,
            origin: location.origin,
          },
          events: {
            onReady: () => {
              clearTimeout(timer);
              ytInstance = p;
              try {
                p.mute();
                p.setVolume(0);
              } catch {}
              resolve(p);
            },
            onStateChange: (e) => {
              if (!playingActive && e.data === 1 && stateListeners.size === 0) {
                try {
                  p.pauseVideo();
                } catch {}
              }
              [...stateListeners].forEach((fn) => fn(e.data));
            },
            onError: (e) => {
              [...errorListeners].forEach((fn) => fn(e.data));
            },
          },
        });
      });
    })();
    return playerPromise;
  }

  function stopTimers() {
    clearTimeout(stopTimer);
    clearInterval(pollTimer);
    stopTimer = undefined;
    pollTimer = undefined;
  }

  function pause(notify = false) {
    playingActive = false;
    stopTimers();
    if (ytInstance) {
      try {
        ytInstance.mute();
        ytInstance.pauseVideo();
      } catch {}
    }
    if (notify) onClipEnded?.();
  }

  function clear() {
    generation++;
    pause(false);
    start = 0;
    end = INTRO_TRIO_SECONDS;
  }

  function unlock() {
    ensurePlayer()
      .then((yt) => {
        if (playingActive) return;
        try {
          yt.mute();
          yt.setVolume(0);
        } catch {}
      })
      .catch(() => {});
  }

  async function prepare(videoId, section, cue, signal) {
    clear();
    const current = generation;
    const clipLen = clipSecondsFor(section);
    const yt = await ensurePlayer();
    if (signal?.aborted || current !== generation) throw Error("aborted");

    yt.mute();
    yt.setVolume(0);

    const duration = await new Promise((resolve, reject) => {
      const startedAt = performance.now();
      let probeTimer;
      const timeout = setTimeout(
        () => finish(reject, Error("yt prepare timeout")),
        9500,
      );

      function finish(fn, val) {
        clearTimeout(timeout);
        clearInterval(probeTimer);
        stateListeners.delete(onState);
        errorListeners.delete(onErr);
        signal?.removeEventListener("abort", onAbort);
        fn(val);
      }
      function onAbort() {
        finish(reject, Error("aborted"));
      }
      function onErr(code) {
        finish(reject, Error("yt-error-" + code));
      }
      function tryResolve(state) {
        const loadedId = yt.getVideoData?.()?.video_id;
        if (loadedId && loadedId !== videoId) return;
        const dur = Number(yt.getDuration?.() || 0);
        if (!Number.isFinite(dur) || dur <= 0) return;
        if (state === 1 || performance.now() - startedAt >= 1600) {
          finish(resolve, dur);
        }
      }
      function onState(state) {
        if (state === 1 || state === 3 || state === 5 || state === 2) {
          tryResolve(state);
        }
      }

      stateListeners.add(onState);
      errorListeners.add(onErr);
      signal?.addEventListener("abort", onAbort, { once: true });
      probeTimer = setInterval(
        () => tryResolve(yt.getPlayerState?.()),
        100,
      );

      try {
        yt.loadVideoById({ videoId, startSeconds: 0 });
      } catch (err) {
        finish(reject, err);
      }
    });

    if (signal?.aborted || current !== generation) throw Error("aborted");
    if (duration < 20 || duration > 480) throw Error("yt-drama-length");

    start =
      section === "trio"
        ? Number.isFinite(cue) && cue >= 0 && cue + clipLen <= duration
          ? cue
          : Math.max(0, Math.min(duration - clipLen, duration * 0.35))
        : section === "outro"
          ? Math.max(0, duration - clipLen)
          : 0;
    end = Math.min(duration, start + clipLen);

    yt.pauseVideo();
    if (start > 0) yt.seekTo(start, true);
  }

  async function play() {
    const current = generation;
    stopTimers();
    const yt = await ensurePlayer();
    if (current !== generation) throw Error("stale");

    playingActive = true;
    yt.seekTo(start, true);
    yt.unMute();
    yt.setVolume(100);
    yt.playVideo();

    await new Promise((resolve, reject) => {
      const startedAt = performance.now();
      let checkTimer;
      const maxTimer = setTimeout(
        () => done(reject, Error("yt play timeout")),
        7000,
      );

      function done(fn, val) {
        clearTimeout(maxTimer);
        clearInterval(checkTimer);
        stateListeners.delete(onState);
        errorListeners.delete(onErr);
        fn(val);
      }
      function onErr(code) {
        done(reject, Error("yt-error-" + code));
      }
      function check() {
        const st = yt.getPlayerState?.();
        if (st === 1) return done(resolve);
        if (st !== 3 && performance.now() - startedAt > 1800) {
          return done(reject, Error("autoplay blocked"));
        }
      }
      function onState(st) {
        if (st === 1) done(resolve);
      }

      stateListeners.add(onState);
      errorListeners.add(onErr);
      checkTimer = setInterval(check, 70);
      check();
    });

    if (current !== generation) {
      pause(false);
      throw Error("stale");
    }

    setQuizMediaSession();

    const monitor = () => {
      if (current !== generation || !playingActive) return pause(false);
      const st = yt.getPlayerState?.();
      if (st === 0) return pause(true);
      if (st === 1) {
        const now = Number(yt.getCurrentTime?.() ?? start);
        if (now >= end - 0.05) return pause(true);
        clearTimeout(stopTimer);
        stopTimer = setTimeout(
          () => pause(true),
          Math.max(20, (end - now) * 1000),
        );
      } else {
        clearTimeout(stopTimer);
      }
    };
    monitor();
    pollTimer = setInterval(monitor, 60);
  }

  return { prepare, play, pause: () => pause(false), clear, unlock };
}

function createAudioSlot(onClipEnded) {
  const audio = new Audio();
  audio.preload = "auto";
  audio.playsInline = true;
  let start = 0;
  let end = 0;
  let generation = 0;
  let active = false;
  let unlocked = false;
  let timer;

  function pause(notify = false) {
    const wasActive = active;
    active = false;
    clearTimeout(timer);
    audio.pause();
    if (notify && wasActive) onClipEnded?.();
  }

  function clear() {
    generation++;
    pause(false);
    start = 0;
    end = 0;
  }

  function unlock() {
    if (unlocked || active) return;
    audio.src = SILENT_WAV;
    audio.muted = true;
    audio
      .play()
      .then(() => {
        audio.pause();
        audio.muted = false;
        unlocked = true;
      })
      .catch(() => {
        audio.muted = false;
      });
  }

  function waitFor(event, signal) {
    return new Promise((resolve, reject) => {
      const finish = (fn, value) => {
        clearTimeout(timeout);
        audio.removeEventListener(event, success);
        audio.removeEventListener("error", fail);
        signal?.removeEventListener("abort", fail);
        fn(value);
      };
      const success = () => finish(resolve);
      const fail = () => finish(reject, Error("clue unavailable"));
      const timeout = setTimeout(fail, 10000);
      audio.addEventListener(event, success);
      audio.addEventListener("error", fail);
      signal?.addEventListener("abort", fail);
      if (signal?.aborted) fail();
    });
  }

  async function prepare(url, section, cue, isPreview, signal) {
    clear();
    const current = generation;
    const clipLen = clipSecondsFor(section);
    audio.muted = false;
    audio.volume = 1;
    const metadata = waitFor("loadedmetadata", signal);
    audio.src = url;
    audio.load();
    await metadata;
    if (
      current !== generation ||
      signal?.aborted ||
      !Number.isFinite(audio.duration) ||
      audio.duration <= 0
    ) {
      throw Error("clue unavailable");
    }

    if (section === "trio") {
      start = isPreview
        ? 0
        : Number.isFinite(cue) && cue >= 0 && cue + clipLen <= audio.duration + 0.1
          ? cue
          : Math.max(0, Math.min(audio.duration - clipLen, audio.duration * 0.35));
    } else if (section === "outro") {
      start = Math.max(0, audio.duration - clipLen);
    } else {
      start = 0;
    }

    end = Math.min(audio.duration, start + clipLen);
    if (start > 0) {
      const seek = waitFor("seeked", signal);
      audio.currentTime = start;
      await seek;
    }
    unlocked = true;
  }

  audio.addEventListener("timeupdate", () => {
    if (active && !audio.paused && audio.currentTime >= end) pause(true);
  });
  audio.addEventListener("ended", () => {
    if (active) pause(true);
  });
  audio.addEventListener("playing", () => {
    if (!active) return;
    clearTimeout(timer);
    timer = setTimeout(
      () => pause(true),
      Math.max(20, (end - audio.currentTime) * 1000),
    );
  });
  audio.addEventListener("waiting", () => clearTimeout(timer));

  async function play() {
    const current = generation;
    pause(false);
    active = true;
    audio.muted = false;
    audio.volume = 1;
    audio.currentTime = start;
    try {
      await audio.play();
    } catch (err) {
      active = false;
      throw err;
    }
    if (current !== generation) {
      pause(false);
      throw Error("stale");
    }
    setQuizMediaSession();
  }

  return { prepare, play, pause: () => pause(false), clear, unlock };
}

export function createCluePlayer({ onEnded } = {}) {
  const shield = createShieldAudio();
  let activeSlots = [];
  let finishedCount = 0;
  let abortCtrl = null;

  function handleSlotEnded() {
    finishedCount++;
    if (activeSlots.length && finishedCount >= activeSlots.length) {
      shield.stop();
      onEnded?.();
    }
  }

  const ytSlot = createYouTubeSlot(0, handleSlotEnded);
  const audioSlots = [0, 1, 2].map(() => createAudioSlot(handleSlotEnded));

  loadYouTubeAPI()
    .then(() => ytSlot.unlock())
    .catch(() => {});

  function pause() {
    shield.stop();
    activeSlots.forEach((p) => p.pause());
  }

  function clear() {
    abortCtrl?.abort();
    abortCtrl = null;
    shield.stop();
    ytSlot.clear();
    audioSlots.forEach((a) => a.clear());
    activeSlots = [];
    finishedCount = 0;
  }

  function unlock() {
    shield.unlock();
    ytSlot.unlock();
    audioSlots.forEach((a) => a.unlock());
  }

  async function prepare(tracks, section) {
    clear();
    abortCtrl = new AbortController();
    const { signal } = abortCtrl;

    if (section === "trio") {
      const chosen = audioSlots.slice(0, tracks.length);
      const results = await Promise.allSettled(
        tracks.map(async (track, i) => {
          if (track.localUrl) {
            await chosen[i].prepare(
              track.localUrl,
              "trio",
              track.cue,
              false,
              signal,
            );
            return;
          }
          const meta = await getItunesMeta(track, signal);
          if (!meta?.previewUrl) throw Error("no itunes preview");
          await chosen[i].prepare(meta.previewUrl, "trio", 0, true, signal);
        }),
      );
      const failed = results
        .map((r, i) => (r.status === "rejected" ? tracks[i]?.id : null))
        .filter(Boolean);
      if (failed.length) {
        clear();
        const err = Error("trio unavailable");
        err.badIds = failed;
        throw err;
      }
      activeSlots = chosen;
      return;
    }

    const track = tracks[0];
    if (!track) throw Error("empty track");
    try {
      if (track.localUrl) {
        await audioSlots[0].prepare(
          track.localUrl,
          section,
          track.cue,
          false,
          signal,
        );
        activeSlots = [audioSlots[0]];
      } else if (track.video) {
        await ytSlot.prepare(track.video, section, track.cue, signal);
        activeSlots = [ytSlot];
      } else {
        throw Error("no video");
      }
    } catch (e) {
      clear();
      const err = Error(e?.message || "clue unavailable");
      err.badIds = [track.id];
      throw err;
    }
  }

  async function play() {
    if (!activeSlots.length) throw Error("not prepared");
    finishedCount = 0;
    shield.start();
    try {
      await Promise.all(activeSlots.map((p) => p.play()));
    } catch (error) {
      pause();
      throw error;
    }
  }

  return { unlock, clear, pause, prepare, play };
}
