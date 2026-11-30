let ctx, current;
export async function unlock() {
  ctx ??= new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state !== "running") await ctx.resume();
  return ctx;
}
export function silence() {
  if (current) {
    try {
      current.stop();
    } catch {}
    current.disconnect();
    current = null;
  }
}
export function playBuffer(buffer) {
  silence();
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.connect(ctx.destination);
  src.start();
  current = src;
}
export async function decode(bytes) {
  const data = ArrayBuffer.isView(bytes)
    ? bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
    : bytes.slice(0);
  return (await unlock()).decodeAudioData(data);
}
export async function makeClip(song, section, files) {
  const rate = 22050,
    seconds = 8;
  const offline = new OfflineAudioContext(1, rate * seconds, rate);
  if (song.notes) {
    const beat = 0.32;
    const phrase =
      section === "outro"
        ? [
            ...song.notes.slice(8),
            ...song.notes.slice(0, 8),
            song.notes[0],
            0,
            0,
            0,
          ]
        : song.notes;
    for (let n = 0; n * beat < seconds; n++) {
      const note = phrase[n % phrase.length];
      if (!note) continue;
      const osc = offline.createOscillator(),
        env = offline.createGain(),
        start = n * beat;
      osc.type = "triangle";
      osc.frequency.value = 440 * Math.pow(2, (note - 69) / 12);
      env.gain.setValueAtTime(0, start);
      env.gain.linearRampToValueAtTime(0.65, start + 0.015);
      env.gain.exponentialRampToValueAtTime(0.001, start + beat * 0.94);
      osc.connect(env);
      env.connect(offline.destination);
      osc.start(start);
      osc.stop(start + beat);
    }
  } else {
    const file = files.get(song.id);
    const buffer = await offline.decodeAudioData(
      await file.arrayBuffer(),
    );
    const offset = section === "outro" ? Math.max(0, buffer.duration - seconds) : 0;
    const src = offline.createBufferSource();
    src.buffer = buffer;
    src.connect(offline.destination);
    src.start(0, offset, seconds);
  }
  const buffer = await offline.startRendering();
  // Send only the question excerpt to friends, also playable on older Safari.
  const bytes = new ArrayBuffer(44 + buffer.length * 2),
    view = new DataView(bytes);
  const tag = (at, str) =>
    [...str].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  tag(0, "RIFF");
  view.setUint32(4, bytes.byteLength - 8, true);
  tag(8, "WAVE");
  tag(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  tag(36, "data");
  view.setUint32(40, buffer.length * 2, true);
  const pcm = buffer.getChannelData(0);
  for (let i = 0; i < pcm.length; i++)
    view.setInt16(
      44 + i * 2,
      Math.round(32767 * Math.max(-1, Math.min(1, pcm[i]))),
      true,
    );
  return { buffer, bytes };
}
let api;
function youtubeAPI() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (!api)
    api = new Promise((resolve, reject) => {
      const script = document.createElement("script"),
        fail = () => {
          clearTimeout(timer);
          api = null;
          script.remove();
          reject(Error("youtube"));
        };
      const timer = setTimeout(fail, 13000);
      window.onYouTubeIframeAPIReady = () => {
        clearTimeout(timer);
        resolve(window.YT);
      };
      script.src = "https://www.youtube.com/iframe_api";
      script.onerror = fail;
      document.head.append(script);
    });
  return api;
}
let player,
  videoEpoch = 0,
  stopTimer,
  pending;
export function stopVideo() {
  clearTimeout(stopTimer);
  player?.pauseVideo?.();
}
export function removeVideo() {
  videoEpoch++;
  pending?.();
  pending = null;
  clearTimeout(stopTimer);
  player?.destroy?.();
  player = null;
}
export async function cueVideo(container, video, start, manualPlay, failure, started) {
  removeVideo();
  const epoch = videoEpoch,
    yt = await youtubeAPI();
  if (epoch !== videoEpoch) throw Error("cancel");
  container.replaceChildren(document.createElement("div"));
  let didStart = false;
  const end = start + 8;
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => fail(), 15000);
    pending = () => {
      clearTimeout(timer);
      reject(Error("cancel"));
    };
    function fail(event) {
      if (epoch !== videoEpoch) return;
      clearTimeout(timer);
      pending = null;
      failure(event?.data);
      reject(Error("video"));
    }
    player = new yt.Player(container.firstChild, {
      width: "100%",
      height: 200,
      videoId: video,
      playerVars: {
        playsinline: 1,
        origin: location.origin,
        autoplay: 0,
        start: Math.floor(start),
        end: Math.ceil(end),
        controls: 1,
      },
      events: {
        onReady() {
          if (epoch !== videoEpoch) return;
          clearTimeout(timer);
          pending = null;
          resolve();
        },
        onError: fail,
        onAutoplayBlocked() {
          if (epoch === videoEpoch) manualPlay();
        },
        onStateChange({ data }) {
          if (epoch !== videoEpoch) return;
          if (data === yt.PlayerState.PAUSED || data === yt.PlayerState.ENDED) {
            didStart = false;
            clearTimeout(stopTimer);
            return;
          }
          if (data !== yt.PlayerState.PLAYING) return;
          if (document.hidden) {
            stopVideo();
            return;
          }
          const time = player.getCurrentTime();
          if (!didStart) {
            didStart = true;
            if (time < start - 0.8 || time > start + 1.5) {
              player.seekTo(start, true);
              return;
            }
          }
          started();
          clearTimeout(stopTimer);
          stopTimer = setTimeout(stopVideo, Math.max(0, end - time) * 1000);
        },
      },
    });
  });
  return () => {
    if (epoch !== videoEpoch || document.hidden) return;
    container.scrollIntoView({ block: "center" });
    const rect = container.getBoundingClientRect();
    const visibleHeight = Math.min(rect.bottom, innerHeight) - Math.max(rect.top, 0);
    if (visibleHeight > rect.height / 2) {
      didStart = false;
      player.seekTo(start, true);
      player.playVideo();
    } else manualPlay();
  };
}
