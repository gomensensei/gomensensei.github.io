import { recordings } from "./catalog.mjs";
export { recordings };

const NON_QUIZ_RE =
  /(?:off\s*vocal|カラオケ|instrumental|\bshort\s*ver|(?:tv|テレビ)\s*(?:size|サイズ)|^overture(?:\s|$|\())/i;

export function normalize(value) {
  return String(value)
    .normalize("NFKC")
    .normalize("NFD")
    .replace(/([a-zA-Z])[\u0300-\u036f]+/g, "$1")
    .normalize("NFC")
    .toLowerCase()
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 96))
    .replace(/[^\p{L}\p{N}ー]/gu, "");
}

export function isQuizSong(song) {
  return Boolean(song?.title && !NON_QUIZ_RE.test(song.title));
}

export function cleanSongTitle(title) {
  let s = String(title || "").normalize("NFC").trim();
  let prev;
  do {
    prev = s;
    s = s
      .replace(/\s*(?:<[^>]+>|（[^）]+）|\([^)]+\))\s*$/u, "")
      .replace(/\s+完全版$/u, "")
      .trim();
  } while (s && s !== prev);
  return s || String(title || "").normalize("NFC").trim();
}

function buildQuizSongs(list) {
  const result = [];
  const byBase = new Map();
  const byVideo = new Map();

  for (const item of list) {
    if (!isQuizSong(item)) continue;
    const clean = cleanSongTitle(item.title);
    const baseKey = normalize(clean);
    if (!baseKey) continue;

    const existing =
      byBase.get(baseKey) || (item.video ? byVideo.get(item.video) : undefined);

    if (existing) {
      if (item.audioVideo) {
        existing.video = item.audioVideo;
        existing.audioVideo = item.audioVideo;
      } else if (!existing.video && item.video) {
        existing.video = item.video;
        byVideo.set(item.video, existing);
      }
      if (!existing.apple && item.apple) existing.apple = item.apple;
      if (item.apple && !existing.apples.includes(item.apple)) {
        existing.apples.push(item.apple);
      }
      if (!existing.release && item.release) existing.release = item.release;
      if (item.year && (!existing.year || item.year < existing.year)) {
        existing.year = item.year;
      }
      if (!existing.sourceIds.includes(item.id)) existing.sourceIds.push(item.id);
      for (const alias of [item.title, clean, ...(item.aliases || [])]) {
        if (
          alias &&
          alias !== existing.title &&
          !existing.aliases.includes(alias)
        ) {
          existing.aliases.push(alias);
        }
      }
      continue;
    }

    const aliases = [];
    for (const alias of [item.title, ...(item.aliases || [])]) {
      if (alias && alias !== clean && !aliases.includes(alias)) {
        aliases.push(alias);
      }
    }

    const entry = {
      id: item.id,
      title: clean,
      rawTitle: item.title,
      year: item.year,
      apple: item.apple,
      apples: item.apple ? [item.apple] : [],
      video: item.audioVideo || item.video,
      audioVideo: item.audioVideo || "",
      release: item.release || "",
      aliases,
      sourceIds: [item.id],
    };

    result.push(entry);
    byBase.set(baseKey, entry);
    if (entry.video) byVideo.set(entry.video, entry);
  }

  return result;
}

export const quizSongs = buildQuizSongs(recordings);

export function matches(term, songs, exact = false) {
  const q = normalize(term);
  if (!q) return [];
  return songs
    .map((song) => {
      const names = [song.title, ...(song.aliases || [])].map(normalize);
      const rank = names.includes(q)
        ? 0
        : exact
          ? 9
          : names.some((n) => n.startsWith(q))
            ? 1
            : names.some((n) => n.includes(q))
              ? 2
              : 9;
      return { song, rank };
    })
    .filter((m) => m.rank < 9)
    .sort((a, b) => a.rank - b.rank)
    .map((m) => m.song);
}

export function relatedHits(hits, songs) {
  const first = hits[0];
  if (!first || !first.year || hits.length > 4) return [];

  return songs
    .filter((s) => s.year && !hits.includes(s) && s.year === first.year)
    .slice(0, 2);
}