export const sections = ["intro", "outro", "trio"];

function cleanName(raw, index) {
  const trimmed = String(raw ?? "").trim().slice(0, 16);
  return trimmed || "P" + (index + 1);
}

export function createGame(
  {
    mode,
    category = "all",
    answerMode = "input",
    counts,
    players,
    names = [],
    choicePool = [],
  },
  pools,
  rand = Math.random,
) {
  if (!Number.isInteger(players) || players < 1 || players > 4)
    throw Error("players");
  const size = { classic: 5, challenge: 10, survival: 3 }[mode];
  const plan = sections.flatMap((key) => {
    const n = size ?? counts?.[key];
    if (!Number.isInteger(n) || n < 0 || n > 99) throw Error("count");
    if (n && new Set(pools[key] || []).size < (key === "trio" ? 3 : 1))
      throw Error("pool");
    return Array(n).fill(key);
  });
  if (!plan.length) throw Error("count");

  const allDistractors = [
    ...new Set([
      ...choicePool,
      ...(pools.intro || []),
      ...(pools.outro || []),
      ...(pools.trio || []),
    ]),
  ];

  const bags = {};
  const banned = new Set();
  const s = {
    mode,
    category,
    answerMode: answerMode === "choice" ? "choice" : "input",
    total: plan.length,
    number: 0,
    players: Array.from({ length: players }, (_, i) => ({
      points: 0,
      lives: 3,
      name: cleanName(names[i], i),
    })),
    phase: "lobby",
    solved: [],
    skipVotes: [],
    choiceGroups: [],
    wrongChoices: [],
  };

  let answer = [];
  let internalGroups = [];

  function shuffle(arr) {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function buildChoicesForAnswer() {
    if (s.answerMode !== "choice") {
      internalGroups = [];
      return;
    }
    const used = new Set(answer);
    const pool = shuffle(allDistractors.filter((id) => !used.has(id)));
    let cursor = 0;
    internalGroups = answer.map((correctId, idx) => {
      const distractors = [];
      while (distractors.length < 3 && cursor < pool.length) {
        const d = pool[cursor++];
        if (!used.has(d)) {
          used.add(d);
          distractors.push(d);
        }
      }
      return {
        slot: idx + 1,
        targetId: correctId,
        options: shuffle([correctId, ...distractors]),
      };
    });
  }

  function syncVisibleChoices() {
    if (s.answerMode !== "choice" || s.phase !== "answer") {
      s.choiceGroups = [];
      return;
    }
    const solvedSet = new Set(s.solved.map((x) => x.id));
    s.choiceGroups = internalGroups
      .filter((g) => !solvedSet.has(g.targetId))
      .map((g) => ({ slot: g.slot, options: [...g.options] }));
  }

  function refill(key) {
    const available = shuffle(
      [...new Set(pools[key] || [])].filter((id) => !banned.has(id)),
    );
    bags[key] = available;
    return available;
  }

  function draw(key, exclude = []) {
    let bag = bags[key];
    if (!bag?.length) bag = refill(key);
    for (let i = bag.length - 1; i >= 0; i--) {
      const candidate = bag[i];
      if (!banned.has(candidate) && !exclude.includes(candidate)) {
        bag.splice(i, 1);
        return candidate;
      }
    }
    bag = refill(key);
    for (let i = bag.length - 1; i >= 0; i--) {
      const candidate = bag[i];
      if (!banned.has(candidate) && !exclude.includes(candidate)) {
        bag.splice(i, 1);
        return candidate;
      }
    }
    return null;
  }

  function alive(i) {
    return s.players[i] && (mode !== "survival" || s.players[i].lives > 0);
  }
  function aliveSeats() {
    return s.players.map((_, i) => i).filter(alive);
  }
  function over() {
    if (mode !== "survival") return s.number >= s.total;
    return aliveSeats().length <= (players === 1 ? 0 : 1);
  }
  function reveal(reason) {
    Object.assign(s, {
      phase: "reveal",
      answer: [...answer],
      reason,
      owner: null,
      skipVotes: [],
      choiceGroups: [],
    });
  }

  return {
    state: s,
    get clue() {
      return [...answer];
    },
    setName(seat, raw) {
      if (!s.players[seat]) return false;
      s.players[seat].name = cleanName(raw, seat);
      return true;
    },
    next() {
      if (!["lobby", "reveal"].includes(s.phase)) return false;
      if (s.number && over()) {
        s.phase = "end";
        s.choiceGroups = [];
        return true;
      }
      const key = plan[s.number % plan.length];
      const needed = key === "trio" ? 3 : 1;
      answer = [];
      while (answer.length < needed) {
        const id = draw(key, answer);
        if (!id) throw Error("pool");
        answer.push(id);
      }
      buildChoicesForAnswer();
      Object.assign(s, {
        section: key,
        number: s.number + 1,
        phase: "prepare",
        owner: null,
        attempted: [],
        answer: [],
        solved: [],
        skipVotes: [],
        choiceGroups: [],
        wrongChoices: [],
        reason: "",
        last: null,
      });
      return true;
    },
    replace(badIds = []) {
      if (s.phase !== "prepare") return false;
      const toReplace = badIds.length ? badIds : [...answer];
      for (const id of toReplace) banned.add(id);
      const nextAnswer = answer.filter((id) => !banned.has(id));
      const needed = s.section === "trio" ? 3 : 1;
      while (nextAnswer.length < needed) {
        const id = draw(s.section, nextAnswer);
        if (!id) return false;
        nextAnswer.push(id);
      }
      answer = nextAnswer;
      buildChoicesForAnswer();
      s.skipVotes = [];
      s.wrongChoices = [];
      return true;
    },
    open() {
      if (s.phase !== "prepare") return false;
      s.phase = "listen";
      return true;
    },
    buzz(player, number) {
      if (
        number !== s.number ||
        s.phase !== "listen" ||
        !alive(player) ||
        s.attempted.includes(player)
      )
        return false;
      Object.assign(s, { phase: "answer", owner: player, skipVotes: [] });
      syncVisibleChoices();
      return true;
    },
    submit(player, number, ids) {
      if (
        s.phase !== "answer" ||
        number !== s.number ||
        s.owner !== player ||
        !Array.isArray(ids)
      )
        return false;

      const p = s.players[player];

      if (s.section === "trio") {
        const remaining = answer.filter(
          (id) => !s.solved.some((x) => x.id === id),
        );
        const unique = [...new Set(ids.map(String).filter(Boolean))];
        if (!unique.length || unique.length > remaining.length) return false;

        let hits = 0;
        let misses = 0;
        for (const id of unique) {
          if (remaining.includes(id)) {
            hits++;
            s.solved.push({ id, player });
          } else {
            misses++;
            if (!s.wrongChoices.includes(id)) s.wrongChoices.push(id);
          }
        }

        const delta = hits - misses;
        p.points += delta;
        if (misses > 0 && mode === "survival") p.lives--;
        s.last = {
          player,
          right: misses === 0 && hits > 0,
          delta,
          hits,
          misses,
        };
        s.attempted.push(player);
        s.owner = null;
        s.skipVotes = [];
        s.choiceGroups = [];

        const allSolved = s.solved.length >= answer.length;
        const allTried = s.players.every(
          (_, i) => !alive(i) || s.attempted.includes(i),
        );
        if (allSolved || (mode === "survival" && over()) || allTried) {
          reveal(allSolved ? "right" : s.solved.length > 0 ? "partial" : "wrong");
        } else {
          s.phase = "listen";
        }
        return true;
      }

      const pickedId = String(ids[0] ?? "");
      const right = ids.length === answer.length && answer.includes(pickedId);
      if (!right && pickedId && !s.wrongChoices.includes(pickedId)) {
        s.wrongChoices.push(pickedId);
      }
      const delta = right ? 1 : -1;
      p.points += delta;
      if (!right && mode === "survival") p.lives--;
      if (right) s.solved = [{ id: answer[0], player }];
      s.last = {
        player,
        right,
        delta,
        hits: right ? 1 : 0,
        misses: right ? 0 : 1,
      };
      s.attempted.push(player);
      s.owner = null;
      s.skipVotes = [];
      s.choiceGroups = [];
      if (
        right ||
        (mode === "survival" && over()) ||
        s.players.every((_, i) => !alive(i) || s.attempted.includes(i))
      )
        reveal(right ? "right" : "wrong");
      else s.phase = "listen";
      return true;
    },
    yieldTurn(player, number) {
      if (s.phase !== "answer" || s.number !== number || s.owner !== player)
        return false;
      s.attempted.push(player);
      s.owner = null;
      s.last = null;
      s.skipVotes = [];
      s.choiceGroups = [];
      if (s.players.every((_, i) => !alive(i) || s.attempted.includes(i)))
        reveal(s.solved.length > 0 ? "partial" : "skip");
      else s.phase = "listen";
      return true;
    },
    voteSkip(player, number) {
      if (
        !["listen", "prepare"].includes(s.phase) ||
        number !== s.number ||
        !alive(player)
      )
        return false;
      const idx = s.skipVotes.indexOf(player);
      if (idx >= 0) s.skipVotes.splice(idx, 1);
      else s.skipVotes.push(player);

      const required = aliveSeats();
      if (required.length && required.every((seat) => s.skipVotes.includes(seat))) {
        reveal(s.solved.length > 0 ? "partial" : "skip");
      }
      return true;
    },
    pass() {
      if (!["listen", "prepare"].includes(s.phase)) return false;
      reveal(s.solved.length > 0 ? "partial" : "skip");
      return true;
    },
  };
}