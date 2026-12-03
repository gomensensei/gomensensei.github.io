export const sections = ["intro", "outro", "trio"];

export function createGame(
  { mode, counts, players },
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

  const bags = {};
  const banned = new Set();
  const s = {
    mode,
    total: plan.length,
    number: 0,
    players: Array.from({ length: players }, () => ({ points: 0, lives: 3 })),
    phase: "lobby",
  };
  let answer = [];

  function refill(key) {
    const available = [...new Set(pools[key] || [])].filter(
      (id) => !banned.has(id),
    );
    for (let i = available.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [available[i], available[j]] = [available[j], available[i]];
    }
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
  function over() {
    if (mode !== "survival") return s.number >= s.total;
    return (
      s.players.filter((_, i) => alive(i)).length <= (players === 1 ? 0 : 1)
    );
  }
  function reveal(reason) {
    Object.assign(s, {
      phase: "reveal",
      answer: [...answer],
      reason,
      owner: null,
    });
  }

  return {
    state: s,
    get clue() {
      return [...answer];
    },
    next() {
      if (!["lobby", "reveal"].includes(s.phase)) return false;
      if (s.number && over()) {
        s.phase = "end";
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
      Object.assign(s, {
        section: key,
        number: s.number + 1,
        phase: "prepare",
        owner: null,
        attempted: [],
        answer: [],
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
      Object.assign(s, { phase: "answer", owner: player });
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
      const right =
        ids.length === answer.length && answer.every((id) => ids.includes(id));
      const p = s.players[player];
      p.points += right ? 1 : -1;
      if (!right && mode === "survival") p.lives--;
      s.last = { player, right };
      s.attempted.push(player);
      s.owner = null;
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
      if (s.players.every((_, i) => !alive(i) || s.attempted.includes(i)))
        reveal("skip");
      else s.phase = "listen";
      return true;
    },
    pass() {
      if (!["listen", "prepare"].includes(s.phase)) return false;
      reveal("skip");
      return true;
    },
  };
}
