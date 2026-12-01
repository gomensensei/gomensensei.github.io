function createSinglePlayer() {
  const audio = new Audio();
  audio.preload = "metadata";
  let start = 0;
  let end = 0;
  let generation = 0;
  let pending;
  let timer;

  function pause() {
    clearTimeout(timer);
    audio.pause();
  }
  function clear() {
    generation++;
    pending?.abort();
    pending = undefined;
    pause();
    audio.removeAttribute("src");
    audio.load();
  }
  function waitFor(event, signal) {
    return new Promise((resolve, reject) => {
      const finish = (fn, value) => {
        clearTimeout(timeout);
        audio.removeEventListener(event, success);
        audio.removeEventListener("error", fail);
        signal.removeEventListener("abort", fail);
        fn(value);
      };
      const success = () => finish(resolve);
      const fail = () => finish(reject, Error("clue unavailable"));
      const timeout = setTimeout(fail, 12000);
      audio.addEventListener(event, success);
      audio.addEventListener("error", fail);
      signal.addEventListener("abort", fail);
      if (signal.aborted) fail();
    });
  }

  async function prepare(url, section, cue) {
    clear();
    pending = new AbortController();
    const { signal } = pending;
    const metadata = waitFor("loadedmetadata", signal);
    audio.src = url;
    audio.load();
    await metadata;
    if (!Number.isFinite(audio.duration) || audio.duration <= 0 || signal.aborted)
      throw Error("clue unavailable");
    start = section === "trio" ? cue : section === "outro" ? Math.max(0, audio.duration - 8) : 0;
    if (!Number.isFinite(start) || start < 0 || start + 8 > audio.duration + 0.1) throw Error("cue");
    end = Math.min(audio.duration, start + 8);
    if (start > 0) {
      const seek = waitFor("seeked", signal);
      audio.currentTime = start;
      await seek;
    }
  }
  audio.addEventListener("timeupdate", () => {
    if (!audio.paused && audio.currentTime >= end) pause();
  });
  audio.addEventListener("playing", () => {
    clearTimeout(timer);
    timer = setTimeout(pause, Math.max(0, end - audio.currentTime) * 1000);
  });
  audio.addEventListener("waiting", () => clearTimeout(timer));

  async function play() {
    const current = generation;
    pause();
    audio.currentTime = start;
    await audio.play();
    if (current !== generation) throw Error("stale");
    if (navigator.mediaSession && window.MediaMetadata)
      navigator.mediaSession.metadata = new MediaMetadata({ title: "AKB楽曲愛選手権" });
  }
  return { prepare, play, pause, clear };
}

export function createCluePlayer() {
  let players = [];
  const clear = () => { players.forEach(p => p.clear()); players = []; };
  return {
    clear,
    pause() { players.forEach(p => p.pause()); },
    async prepare(tracks, section) {
      clear();
      players = tracks.map(() => createSinglePlayer());
      try { await Promise.all(players.map((p,i) => p.prepare(tracks[i].url, section, tracks[i].cue))); }
      catch (error) { clear(); throw error; }
    },
    async play() {
      try { await Promise.all(players.map(p => p.play())); }
      catch (error) { players.forEach(p => p.pause()); throw error; }
    }
  };
}
