export { recordings } from "./catalog.mjs";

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
export function matches(term, songs, exact = false) {
  const q = normalize(term);
  if (!q) return [];
  return songs
    .map((song) => {
      const names = [song.title, ...song.aliases].map(normalize);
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
