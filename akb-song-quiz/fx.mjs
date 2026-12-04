let ctx = null;

function getCtx() {
  if (typeof window === "undefined") return null;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  if (!ctx) ctx = new AC();
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  return ctx;
}

function haptic(pattern) {
  try {
    navigator.vibrate?.(pattern);
  } catch {}
}

function tone(ac, { freq, toFreq, type = "sine", start, dur, gain = 0.12 }) {
  const osc = ac.createOscillator();
  const g = ac.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  if (toFreq) {
    osc.frequency.exponentialRampToValueAtTime(
      Math.max(20, toFreq),
      start + dur,
    );
  }
  g.gain.setValueAtTime(0.0001, start);
  g.gain.exponentialRampToValueAtTime(
    gain,
    start + Math.min(0.015, dur * 0.25),
  );
  g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  osc.connect(g);
  g.connect(ac.destination);
  osc.start(start);
  osc.stop(start + dur + 0.01);
}

export const sfx = {
  unlock() {
    getCtx();
  },
  suspend() {
    if (ctx && ctx.state === "running") {
      return ctx.suspend().catch(() => {});
    }
    return Promise.resolve();
  },
  tap() {
    haptic(6);
    const ac = getCtx();
    if (!ac) return;
    const t = ac.currentTime;
    tone(ac, {
      freq: 580,
      toFreq: 860,
      type: "triangle",
      start: t,
      dur: 0.032,
      gain: 0.055,
    });
  },
  buzz() {
    haptic([18, 24, 18]);
    const ac = getCtx();
    if (!ac) return;
    const t = ac.currentTime;
    tone(ac, { freq: 880, type: "triangle", start: t, dur: 0.11, gain: 0.16 });
    tone(ac, { freq: 1760, type: "sine", start: t, dur: 0.11, gain: 0.06 });
    tone(ac, {
      freq: 1318.5,
      type: "triangle",
      start: t + 0.09,
      dur: 0.26,
      gain: 0.18,
    });
    tone(ac, {
      freq: 2637,
      type: "sine",
      start: t + 0.09,
      dur: 0.24,
      gain: 0.06,
    });
  },
  right() {
    haptic([20, 35, 30]);
    const ac = getCtx();
    if (!ac) return;
    const t = ac.currentTime;
    const notes = [1046.5, 1318.5, 1568.0, 2093.0];
    notes.forEach((f, i) => {
      tone(ac, {
        freq: f,
        type: "triangle",
        start: t + i * 0.075,
        dur: i === notes.length - 1 ? 0.36 : 0.14,
        gain: 0.16,
      });
    });
  },
  partial() {
    haptic([15, 30, 15]);
    const ac = getCtx();
    if (!ac) return;
    const t = ac.currentTime;
    tone(ac, { freq: 880, type: "triangle", start: t, dur: 0.12, gain: 0.14 });
    tone(ac, {
      freq: 1174.7,
      type: "triangle",
      start: t + 0.1,
      dur: 0.24,
      gain: 0.15,
    });
  },
  wrong() {
    haptic([50, 40, 70]);
    const ac = getCtx();
    if (!ac) return;
    const t = ac.currentTime;
    for (const offset of [0, 0.18]) {
      tone(ac, {
        freq: 150,
        toFreq: 130,
        type: "sawtooth",
        start: t + offset,
        dur: 0.15,
        gain: 0.12,
      });
      tone(ac, {
        freq: 161,
        toFreq: 139,
        type: "square",
        start: t + offset,
        dur: 0.15,
        gain: 0.08,
      });
    }
  },
  win() {
    haptic([25, 40, 25, 40, 60]);
    const ac = getCtx();
    if (!ac) return;
    const t = ac.currentTime;
    const fanfare = [
      [523.25, 0, 0.14],
      [659.25, 0.12, 0.14],
      [783.99, 0.24, 0.14],
      [1046.5, 0.36, 0.48],
      [783.99, 0.56, 0.14],
      [1046.5, 0.7, 0.65],
    ];
    for (const [f, delay, dur] of fanfare) {
      tone(ac, {
        freq: f,
        type: "triangle",
        start: t + delay,
        dur,
        gain: 0.15,
      });
      tone(ac, {
        freq: f * 0.5,
        type: "sine",
        start: t + delay,
        dur,
        gain: 0.08,
      });
    }
  },
  pop() {
    const ac = getCtx();
    if (!ac) return;
    const t = ac.currentTime;
    tone(ac, {
      freq: 260 + Math.random() * 220,
      toFreq: 70,
      type: "sine",
      start: t,
      dur: 0.09,
      gain: 0.035,
    });
  },
};

export function bindGlobalTapFeedback() {
  document.addEventListener(
    "pointerdown",
    (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      const target = e.target?.closest?.(
        "button, select, summary, a.playlist-link, a.brand",
      );
      if (!target || target.disabled) return;
      if (
        target.classList?.contains("buzz") ||
        target.id === "dictate" ||
        target.id === "speak"
      )
        return;
      sfx.tap();
    },
    { passive: true },
  );
}

export function startFireworks(canvas) {
  if (!canvas) return () => {};
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
    canvas.hidden = true;
    return () => {};
  }

  canvas.hidden = false;
  const c = canvas.getContext("2d");
  if (!c) return () => {};

  const palette = [
    "#f873a0",
    "#fbd381",
    "#a3e2d5",
    "#ccc0f9",
    "#ffffff",
    "#ff9ebb",
  ];
  let width = 0;
  let height = 0;
  let rafId = 0;
  let running = true;
  let popCount = 0;
  const rockets = [];
  const sparks = [];

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  resize();
  window.addEventListener("resize", resize);

  function launch() {
    const x = width * (0.15 + Math.random() * 0.7);
    const targetY = height * (0.12 + Math.random() * 0.38);
    rockets.push({
      x,
      y: height + 10,
      vx: (Math.random() - 0.5) * 1.8,
      vy: -(7.5 + Math.random() * 3.5),
      targetY,
      color: palette[Math.floor(Math.random() * palette.length)],
    });
  }

  function explode(x, y, baseColor) {
    if (popCount < 5) {
      popCount++;
      sfx.pop();
    }
    const count = 34 + Math.floor(Math.random() * 20);
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.2;
      const speed = 1.4 + Math.random() * 4.4;
      sparks.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        alpha: 1,
        decay: 0.013 + Math.random() * 0.014,
        size: 2 + Math.random() * 2.2,
        color:
          Math.random() < 0.75
            ? baseColor
            : palette[Math.floor(Math.random() * palette.length)],
      });
    }
  }

  launch();
  setTimeout(() => running && launch(), 260);
  const launcher = setInterval(() => {
    if (!running || document.hidden) return;
    launch();
    if (Math.random() < 0.35) setTimeout(() => running && launch(), 220);
  }, 850);

  function frame() {
    if (!running) return;
    c.clearRect(0, 0, width, height);

    for (let i = rockets.length - 1; i >= 0; i--) {
      const r = rockets[i];
      r.x += r.vx;
      r.y += r.vy;
      r.vy += 0.09;
      c.fillStyle = r.color;
      c.beginPath();
      c.arc(r.x, r.y, 2.6, 0, Math.PI * 2);
      c.fill();
      if (r.y <= r.targetY || r.vy >= -1) {
        explode(r.x, r.y, r.color);
        rockets.splice(i, 1);
      }
    }

    for (let i = sparks.length - 1; i >= 0; i--) {
      const p = sparks[i];
      p.x += p.vx;
      p.y += p.vy;
      p.vx *= 0.97;
      p.vy = p.vy * 0.97 + 0.065;
      p.alpha -= p.decay;
      if (p.alpha <= 0) {
        sparks.splice(i, 1);
        continue;
      }
      c.globalAlpha = p.alpha;
      c.fillStyle = p.color;
      c.beginPath();
      c.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 1;
    rafId = requestAnimationFrame(frame);
  }
  rafId = requestAnimationFrame(frame);

  return function stop() {
    if (!running) return;
    running = false;
    clearInterval(launcher);
    cancelAnimationFrame(rafId);
    window.removeEventListener("resize", resize);
    c.clearRect(0, 0, width, height);
    canvas.hidden = true;
  };
}