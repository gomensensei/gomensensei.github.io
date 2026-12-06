import { cleanSongTitle, normalize } from "./songs.mjs";

const INTRO_TRIO_SECONDS = 30;
const OUTRO_SECONDS = 15;
const TRIO_VOLUME = 0.28;
const clipSecondsFor = (section) =>
  section === "outro" ? OUTRO_SECONDS : INTRO_TRIO_SECONDS;

function makeSilentWav(samples = 400, rate = 8000) {
  const buf = new ArrayBuffer(44 + samples * 2);
  const v = new DataView(buf);
  const w = (o, s) =>
    [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, "RIFF");
  v.setUint32(4, 36 + samples * 2, true);
  w(8, "WAVE");
  w(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  w(36, "data");
  v.setUint32(40, samples * 2, true);
  return (
    "data:audio/wav;base64," +
    btoa(String.fromCharCode(...new Uint8Array(buf)))
  );
}

const SILENT_WAV = makeSilentWav();
const NON_VOCAL_RE = /(?:off\s*vocal|カラオケ|instrumental)/i;
const MV_TITLE_RE = /(?:\bMV\b|Music\s*Video|【MV|PV|予告|ダイジェスト)/i;

const itunesCache = new Map();
let ytApiPromise = null;

function isAutoplayError(err) {
  if (!err) return false;
  if (err.name === "NotAllowedError") return true;
  const msg = String(err.message || err);
  return /notallowed|autoplay|user gesture|permission/i.test(msg);
}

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
  a.muted = false;
  a.volume = 0.001;
  a.playsInline = true;
  let blessed = false;
  return {
    unlock() {
      if (blessed) return;
      a.muted = false;
      a.volume = 0.001;
      const p = a.play();
      if (p !== undefined) {
        p.then(() => {
          blessed = true;
          a.pause();
        }).catch(() => {});
      }
    },
    start() {
      a.muted = false;
      a.volume = 0.001;
      a.play().catch(() => {});
      setQuizMediaSession();
    },
    stop() {
      a.pause();
    },
    invalidateUnlock() {
      blessed = false;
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
      6500,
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
    const timer = setTimeout(() => ctrl.abort(), 4000);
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
    const appleIds = [
      ...new Set(
        [...(song.apples || []), song.apple]
          .map((x) => String(x || "").trim())
          .filter(Boolean),
      ),
    ];

    if (appleIds.length) {
      const url =
        "https://itunes.apple.com/lookup?id=" +
        encodeURIComponent(appleIds.slice(0, 6).join(",")) +
        "&country=jp";
      const data = await fetchItunesJson(url, signal);
      picked = (data?.results || []).find(
        (r) => r.previewUrl && !NON_VOCAL_RE.test(r.trackName || ""),
      );
      if (!picked) {
        picked = (data?.results || []).find(
          (r) => r.artworkUrl100 && !NON_VOCAL_RE.test(r.trackName || ""),
        );
      }
    }

    if (!picked?.previewUrl && song.title) {
      const clean = cleanSongTitle(song.title);
      const target = normalize(clean);
      for (const countryParam of ["&country=jp", ""]) {
        const url =
          "https://itunes.apple.com/search?term=" +
          encodeURIComponent("AKB48 " + clean) +
          countryParam +
          "&media=music&entity=song&limit=8";
        const data = await fetchItunesJson(url, signal);
        const candidates = (data?.results || []).filter(
          (r) => r.previewUrl && !NON_VOCAL_RE.test(r.trackName || ""),
        );
        const hit =
          candidates.find(
            (r) => normalize(cleanSongTitle(r.trackName || "")) === target,
          ) ||
          candidates.find((r) =>
            normalize(r.trackName || "").startsWith(target),
          );
        if (hit) {
          picked = hit;
          break;
        }
      }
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
    document.body.append(wrap);
  }
  wrap.style.cssText =
    "position:fixed;bottom:0;right:0;width:2px;height:2px;opacity:0.001;pointer-events:none;overflow:hidden;z-index:-1";
  return wrap;
}

function createYouTubeSlot(index, onClipEnded) {
  let playerPromise = null;
  let ytInstance = null;
  let start = 0;
  let end = INTRO_TRIO_SECONDS;
  let slotVol = 100;
  let generation = 0;
  let playingActive = false;
  let stopTimer;
  let pollTimer;
  const stateListeners = new Set();
  const errorListeners = new Set();

  function forceLowQuality(p) {
    try {
      p.setPlaybackQuality?.("small");
    } catch {}
  }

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
            vq: "small",
            origin: location.origin,
          },
          events: {
            onReady: () => {
              clearTimeout(timer);
              ytInstance = p;
              try {
                p.mute();
                p.setVolume(0);
                forceLowQuality(p);
              } catch {}
              resolve(p);
            },
            onStateChange: (e) => {
              if (e.data === 3 || e.data === 1) forceLowQuality(p);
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
    slotVol = 100;
  }

  function unlock() {
    ensurePlayer()
      .then((yt) => {
        if (playingActive) return;
        try {
          yt.mute();
          yt.setVolume(0);
          forceLowQuality(yt);
        } catch {}
      })
      .catch(() => {});
  }

  async function prepare(videoId, section, cue, signal) {
    clear();
    const current = generation;
    const clipLen = clipSecondsFor(section);
    slotVol = section === "trio" ? Math.round(TRIO_VOLUME * 100) : 100;
    const yt = await ensurePlayer();
    if (signal?.aborted || current !== generation) throw Error("aborted");

    yt.mute();
    yt.setVolume(0);
    forceLowQuality(yt);

    const meta = await new Promise((resolve, reject) => {
      const startedAt = performance.now();
      let probeTimer;
      const timeout = setTimeout(
        () => finish(reject, Error("yt prepare timeout")),
        8500,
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
        const data = yt.getVideoData?.() || {};
        if (data.video_id && data.video_id !== videoId) return;
        const dur = Number(yt.getDuration?.() || 0);
        if (!Number.isFinite(dur) || dur <= 0) return;
        const elapsed = performance.now() - startedAt;
        if (
          state === 1 ||
          (state === 2 && elapsed >= 650) ||
          elapsed >= 1700
        ) {
          finish(resolve, {
            duration: dur,
            title: String(data.title || ""),
            author: String(data.author || ""),
          });
        }
      }
      function onState(state) {
        if (state === 1 || state === 2 || state === 3 || state === 5) {
          tryResolve(state);
        }
      }

      stateListeners.add(onState);
      errorListeners.add(onErr);
      signal?.addEventListener("abort", onAbort, { once: true });
      probeTimer = setInterval(
        () => tryResolve(yt.getPlayerState?.()),
        55,
      );

      try {
        yt.loadVideoById({
          videoId,
          startSeconds: 0,
          suggestedQuality: "small",
        });
      } catch (err) {
        finish(reject, err);
      }
    });

    if (signal?.aborted || current !== generation) throw Error("aborted");
    const { duration, title: ytTitle, author: ytAuthor } = meta;
    if (duration < 20 || duration > 520) throw Error("yt-drama-length");

    const isTopicAudio = /-\s*Topic$/i.test(ytAuthor);
    const isMvVideo =
      !isTopicAudio && (MV_TITLE_RE.test(ytTitle) || duration > 375);

    if (section === "trio") {
      start =
        Number.isFinite(cue) && cue >= 0 && cue + clipLen <= duration
          ? cue
          : Math.max(0, Math.min(duration - clipLen, duration * 0.35));
    } else if (section === "outro") {
      start = isMvVideo
        ? Math.max(0, duration - clipLen - 22)
        : Math.max(0, duration - clipLen);
    } else {
      start = isMvVideo ? Math.min(32, Math.max(0, duration * 0.14)) : 0;
    }
    end = Math.min(duration, start + clipLen);

    if (start > 0.4) {
      yt.seekTo(start, true);
      await new Promise((r) => setTimeout(r, 220));
    }
    yt.pauseVideo();
    if (start === 0) {
      try {
        yt.seekTo(0, true);
      } catch {}
    }
  }

  async function play() {
    const current = generation;
    stopTimers();
    const yt = await ensurePlayer();
    if (current !== generation) throw Error("stale");

    playingActive = true;
    forceLowQuality(yt);
    const nowPos = Number(yt.getCurrentTime?.() ?? -99);
    if (!Number.isFinite(nowPos) || Math.abs(nowPos - start) > 0.65) {
      yt.seekTo(start, true);
    }
    yt.unMute();
    yt.setVolume(slotVol);
    yt.playVideo();

    await new Promise((resolve, reject) => {
      const startedAt = performance.now();
      let lastKick = startedAt;
      let kicks = 0;
      let checkTimer;
      const maxTimer = setTimeout(() => {
        const e = Error("autoplay blocked");
        e.autoplayBlocked = true;
        done(reject, e);
      }, 4500);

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
        const now = performance.now();
        if (kicks < 4 && now - lastKick > 240 && st !== 1 && st !== 3) {
          kicks++;
          lastKick = now;
          try {
            yt.unMute();
            yt.setVolume(slotVol);
            yt.playVideo();
          } catch {}
        }
        if (st !== 3 && now - startedAt > 2400) {
          const e = Error("autoplay blocked");
          e.autoplayBlocked = true;
          return done(reject, e);
        }
      }
      function onState(st) {
        if (st === 1) done(resolve);
      }

      stateListeners.add(onState);
      errorListeners.add(onErr);
      checkTimer = setInterval(check, 50);
      check();
    });

    if (current !== generation) {
      pause(false);
      throw Error("stale");
    }

    yt.unMute();
    yt.setVolume(slotVol);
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
  audio.setAttribute("playsinline", "");
  audio.setAttribute("webkit-playsinline", "");
  let start = 0;
  let end = 0;
  let slotVolume = 1;
  let generation = 0;
  let active = false;
  let preparing = false;
  let hasSource = false;
  let unlocked = false;
  let slotSection = "intro";
  let slotCue = 0;
  let slotIsPreview = true;
  let metaPending = false;
  let muteSafetyTimer;
  let timer;

  function scheduleStopTimer() {
    clearTimeout(timer);
    if (!active || audio.paused) return;
    timer = setTimeout(
      () => pause(true),
      Math.max(20, (end - (audio.currentTime || 0)) * 1000),
    );
  }

  function applyResolvedDuration() {
    const clipLen = clipSecondsFor(slotSection);
    if (slotSection === "trio") {
      start = slotIsPreview
        ? 0
        : Number.isFinite(slotCue) &&
            slotCue >= 0 &&
            slotCue + clipLen <= audio.duration + 0.1
          ? slotCue
          : Math.max(
              0,
              Math.min(audio.duration - clipLen, audio.duration * 0.35),
            );
    } else if (slotSection === "outro") {
      start = Math.max(0, audio.duration - clipLen);
    } else {
      start = 0;
    }
    end = Math.min(audio.duration, start + clipLen);
  }

  function pause(notify = false) {
    const wasActive = active;
    active = false;
    clearTimeout(timer);
    clearTimeout(muteSafetyTimer);
    audio.muted = false;
    audio.pause();
    if (notify && wasActive) onClipEnded?.();
  }

  function rewind() {
    pause(false);
    if (!hasSource) return;
    try {
      audio.currentTime = start;
    } catch {}
  }

  function clear() {
    generation++;
    pause(false);
    hasSource = false;
    preparing = false;
    metaPending = false;
    slotSection = "intro";
    slotCue = 0;
    slotIsPreview = true;
    start = 0;
    end = 0;
    slotVolume = 1;
  }

  function invalidateUnlock() {
    unlocked = false;
  }

  function unlock() {
    // Only unlock idle slots using the silent WAV; never trigger playback on a prepared song
    // (on iOS Safari audio.volume is read-only, so playing a prepared track would leak audio).
    if (unlocked || active || preparing || hasSource) return;
    const unlockGen = generation;
    audio.muted = false;
    audio.volume = 0.01;
    audio.src = SILENT_WAV;
    const p = audio.play();
    if (p !== undefined) {
      p.then(() => {
        unlocked = true;
        if (generation === unlockGen && !active && !preparing && !hasSource) {
          audio.pause();
          audio.currentTime = 0;
        }
      }).catch(() => {});
    }
  }

  function isRealDuration() {
    const src = audio.currentSrc || audio.src || "";
    return (
      src !== SILENT_WAV &&
      !src.startsWith("data:audio/wav") &&
      Number.isFinite(audio.duration) &&
      audio.duration >= 0.5
    );
  }

  function waitForMetadata(signal, expectedGen, allowDeferred) {
    return new Promise((resolve, reject) => {
      if (
        expectedGen === generation &&
        isRealDuration() &&
        audio.readyState >= 1
      ) {
        return resolve(true);
      }
      const finish = (fn, value) => {
        clearTimeout(timeout);
        audio.removeEventListener("loadedmetadata", success);
        audio.removeEventListener("canplay", success);
        audio.removeEventListener("durationchange", onDur);
        audio.removeEventListener("error", fail);
        signal?.removeEventListener("abort", abortFail);
        fn(value);
      };
      const success = () => {
        if (expectedGen !== generation) return fail();
        if (isRealDuration()) finish(resolve, true);
      };
      const onDur = () => {
        if (expectedGen !== generation) return fail();
        if (isRealDuration()) finish(resolve, true);
      };
      const abortFail = () => finish(reject, Error("aborted"));
      const fail = () => finish(reject, Error("clue unavailable"));
      const onTimeout = () => {
        if (allowDeferred && expectedGen === generation && !audio.error) {
          // iOS Safari often defers loading new remote audio URLs until play() is called.
          finish(resolve, false);
        } else {
          fail();
        }
      };
      const timeout = setTimeout(onTimeout, allowDeferred ? 3000 : 9000);
      audio.addEventListener("loadedmetadata", success);
      audio.addEventListener("canplay", success);
      audio.addEventListener("durationchange", onDur);
      audio.addEventListener("error", fail);
      signal?.addEventListener("abort", abortFail);
      if (signal?.aborted) abortFail();
    });
  }

  async function prepare(url, section, cue, isPreview, signal) {
    clear();
    const current = generation;
    const clipLen = clipSecondsFor(section);
    slotSection = section;
    slotCue = cue;
    slotIsPreview = isPreview;
    slotVolume = section === "trio" ? TRIO_VOLUME : 1;
    audio.muted = false;
    audio.volume = slotVolume;
    preparing = true;
    hasSource = true;

    try {
      // Assign src and call load() BEFORE waiting for metadata so we never
      // read stale duration/readyState from the silent unlock WAV.
      audio.src = url;
      audio.load();
      const metaReady = await waitForMetadata(signal, current, isPreview);

      if (current !== generation || signal?.aborted) {
        throw Error("clue unavailable");
      }

      if (metaReady && isRealDuration()) {
        metaPending = false;
        applyResolvedDuration();
      } else if (isPreview && !audio.error) {
        metaPending = true;
        start = section === "outro" ? clipLen : 0;
        end = start + clipLen;
      } else {
        throw Error("clue unavailable");
      }

      if (start > 0 && !metaPending) {
        await new Promise((resolve) => {
          const done = () => {
            clearTimeout(t);
            audio.removeEventListener("seeked", done);
            resolve();
          };
          const t = setTimeout(done, 450);
          audio.addEventListener("seeked", done, { once: true });
          try {
            audio.currentTime = start;
          } catch {
            done();
          }
        });
      }
    } finally {
      if (current === generation) preparing = false;
    }
  }

  function syncDeferredMeta() {
    if (!metaPending || !isRealDuration()) return;
    metaPending = false;
    applyResolvedDuration();
    if (start > 0 && Math.abs((audio.currentTime || 0) - start) > 0.6) {
      try {
        audio.currentTime = start;
      } catch {}
    }
    audio.muted = false;
    clearTimeout(muteSafetyTimer);
    if (active) scheduleStopTimer();
  }

  audio.addEventListener("loadedmetadata", syncDeferredMeta);
  audio.addEventListener("durationchange", syncDeferredMeta);
  audio.addEventListener("timeupdate", () => {
    if (active && !audio.paused && audio.currentTime >= end) pause(true);
  });
  audio.addEventListener("ended", () => {
    if (active) pause(true);
  });
  audio.addEventListener("playing", scheduleStopTimer);
  audio.addEventListener("waiting", () => clearTimeout(timer));

  async function play() {
    const current = generation;
    pause(false);
    active = true;
    const hideIntroUntilSeek = metaPending && slotSection === "outro";
    audio.muted = hideIntroUntilSeek;
    audio.volume = slotVolume;
    if (hideIntroUntilSeek) {
      clearTimeout(muteSafetyTimer);
      muteSafetyTimer = setTimeout(() => {
        audio.muted = false;
      }, 1500);
    }
    try {
      if (!metaPending && Math.abs((audio.currentTime || 0) - start) > 0.25) {
        audio.currentTime = start;
      }
    } catch {}
    try {
      await audio.play();
      unlocked = true;
    } catch (err) {
      active = false;
      clearTimeout(muteSafetyTimer);
      audio.muted = false;
      if (isAutoplayError(err)) {
        unlocked = false;
        const blockErr = Error("autoplay blocked");
        blockErr.autoplayBlocked = true;
        throw blockErr;
      }
      throw err;
    }
    if (current !== generation || !active) {
      pause(false);
      throw Error("stale");
    }
    if (metaPending && isRealDuration()) syncDeferredMeta();
    try {
      if (
        !metaPending &&
        start > 0 &&
        Math.abs((audio.currentTime || 0) - start) > 0.6
      ) {
        audio.currentTime = start;
      }
    } catch {}
    setQuizMediaSession();
  }

  return {
    prepare,
    play,
    pause: () => pause(false),
    rewind,
    clear,
    unlock,
    invalidateUnlock,
    isUnlocked: () => unlocked,
  };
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

  function rewind() {
    shield.stop();
    activeSlots.forEach((p) => p.rewind?.());
  }

  function invalidateUnlock() {
    shield.invalidateUnlock();
    audioSlots.forEach((a) => a.invalidateUnlock());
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

  function isUnlocked() {
    return audioSlots.every((a) => a.isUnlocked());
  }

  async function prepare(tracks, section, { forceAudio = false } = {}) {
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
          const previewUrl =
            track.previewUrl ||
            (await getItunesMeta(track, signal))?.previewUrl;
          if (!previewUrl) throw Error("no itunes preview");
          await chosen[i].prepare(previewUrl, "trio", 0, true, signal);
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
        return;
      }

      if (track.previewUrl) {
        await audioSlots[0].prepare(
          track.previewUrl,
          section,
          0,
          true,
          signal,
        );
        activeSlots = [audioSlots[0]];
        return;
      }

      if (forceAudio) {
        const meta = await getItunesMeta(track, signal);
        if (!meta?.previewUrl) throw Error("no itunes preview");
        await audioSlots[0].prepare(meta.previewUrl, section, 0, true, signal);
        activeSlots = [audioSlots[0]];
        return;
      }

      if (track.video) {
        try {
          await ytSlot.prepare(track.video, section, track.cue, signal);
          activeSlots = [ytSlot];
          return;
        } catch (ytErr) {
          if (signal.aborted) throw ytErr;
          const meta = await getItunesMeta(track, signal).catch(() => null);
          if (meta?.previewUrl) {
            await audioSlots[0].prepare(
              meta.previewUrl,
              section,
              0,
              true,
              signal,
            );
            activeSlots = [audioSlots[0]];
            return;
          }
          throw ytErr;
        }
      }

      const meta = await getItunesMeta(track, signal);
      if (meta?.previewUrl) {
        await audioSlots[0].prepare(meta.previewUrl, section, 0, true, signal);
        activeSlots = [audioSlots[0]];
        return;
      }
      throw Error("no video");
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
    if (activeSlots.includes(ytSlot)) shield.start();
    try {
      await Promise.all(activeSlots.map((p) => p.play()));
    } catch (error) {
      pause();
      throw error;
    }
  }

  return {
    unlock,
    invalidateUnlock,
    isUnlocked,
    clear,
    pause,
    rewind,
    prepare,
    play,
  };
}