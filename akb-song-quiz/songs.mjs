// Official music videos have different story and credit sequences from the audio releases.
// Music boundaries in seconds are based on public SponsorBlock annotations for each MV.
export const recordings = [
  [
    "ヘビーローテーション",
    "heavy rotation|hebii rooteeshon|へびーろーてーしょん|ヘビロテ",
    "8bALOZ5K7QU",
    2010,
    "385919648", "lkHlnWFnA0c", 9.2, 294.2,
  ],
  [
    "ポニーテールとシュシュ",
    "ponytail to shushu|poniiteeru to shushu|ponyteeru to chouchou|ぽにーてーるとしゅしゅ|ポニシュ",
    "EzFJ3GPwHRA",
    2010,
    "372367684", "SwXtaahxjls", 124.6, 392.7,
  ],
  [
    "恋するフォーチュンクッキー",
    "koisuru fortune cookie|koisuru foochun kukkii|こいするふぉーちゅんくっきー|恋チュン|kfc",
    "v2khLhMnQRc",
    2013,
    "681040874", "dFf4AgBNR1E", 24.8, 304.4,
  ],
  [
    "大声ダイヤモンド",
    "oogoe diamond|ogoe diamond|oogoe daiyamondo|おおごえだいやもんど",
    "fBG7KUi7RuE",
    2008,
    "365242901", "F32epua9VQs", 81.6, 325.8,
  ],
  [
    "言い訳Maybe",
    "iiwake maybe|iiwake meibii|いいわけめいびー",
    "RnxpW8o9vlI",
    2009,
    "365242921", "qJ-Drv9tVjI", 124.4, 375.4,
  ],
  [
    "フライングゲット",
    "flying get|furaingu getto|ふらいんぐげっと|フラゲ",
    "okylopo7IN0",
    2011,
    "454109457", "WdhMjzfg6-k", 0, 253.1,
  ],
  [
    "ギンガムチェック",
    "gingham check|gingamu chekku|ぎんがむちぇっく",
    "0Wu4D0_wXgo",
    2012,
    "551555154", "XHdcW2axwMk", 29.9, 347.9,
  ],
  [
    "Everyday、カチューシャ",
    "everyday kachuusha|everyday kachusha|えぶりでいかちゅーしゃ|エビカツ",
    "ZztVywOTfnM",
    2011,
    "435459290", "vEVq_Bx7_KY", 75.7, 384.7,
  ],
  ["RIVER", "ribaa|りばー|リヴァー", "T4nveBRh-fI", 2009, "365242896", "bQqLKCg-UgA", 8.8, 291.3],
  ["Beginner", "biginaa|びぎなー", "zSexzSvtneQ", 2010, "397971666", "HDn_EK7VRwQ", 22.2, 203.2],
  [
    "真夏のSounds good !",
    "manatsu no sounds good|manatsu no saunzu guddo|まなつのさうんずぐっど",
    "ki6GXlRBDX0",
    2012,
    "525642496", "MBuJ5R2KBKo", 27.0, 298.2,
  ],
  [
    "風は吹いている",
    "kaze wa fuiteiru|kaze wa fuite iru|かぜはふいている",
    "njqJa7QZlBI",
    2011,
    "472169666", "fgESmgZ4ld8", 33.2, 251.8,
  ],
].map(([title, aliases, video, year, apple, mv, musicStart, musicEnd], i) => ({
  id: "a" + i,
  title,
  aliases: aliases.split("|"),
  video,
  year,
  apple,
  mv,
  musicStart,
  musicEnd,
}));

// Traditional / public-domain melodies. The short instrumental arrangements are synthesized locally.
export const practice = [
  [
    "きらきら星",
    "twinkle twinkle little star|kirakira boshi|kirakiraboshi|小星星|きらきらぼし",
    [60, 60, 67, 67, 69, 69, 67, 0, 65, 65, 64, 64, 62, 62, 60, 0],
  ],
  [
    "歓喜の歌",
    "ode to joy|kanki no uta|歡樂頌|かんきのうた",
    [64, 64, 65, 67, 67, 65, 64, 62, 60, 60, 62, 64, 64, 62, 62, 0],
  ],
  [
    "ロンドン橋",
    "london bridge|rondon bashi|倫敦橋|ろんどんばし",
    [67, 69, 67, 65, 64, 65, 67, 0, 62, 64, 65, 0, 64, 65, 67, 0],
  ],
  [
    "フレール・ジャック",
    "frere jacques|fureeru jakku|兩隻老虎|兄弟歌|ふれーるじゃっく",
    [60, 62, 64, 60, 60, 62, 64, 60, 64, 65, 67, 0, 64, 65, 67, 0],
  ],
  [
    "かえるの合唱",
    "kaeru no gasshou|kaeru no gassho|frog song|青蛙合唱|かえるのがっしょう",
    [60, 62, 64, 65, 64, 62, 60, 0, 64, 65, 67, 69, 67, 65, 64, 0],
  ],
  [
    "ジングルベル",
    "jingle bells|jinguru beru|鈴兒響叮噹|じんぐるべる",
    [64, 64, 64, 0, 64, 64, 64, 0, 64, 67, 60, 62, 64, 0, 0, 0],
  ],
].map(([title, aliases, notes], i) => ({
  id: "p" + i,
  title,
  aliases: aliases.split("|"),
  notes,
}));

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
  if (!first || !first.video || hits.length > 4) return [];

  return songs
    .filter((s) => s.video && !hits.includes(s) && s.year === first.year)
    .slice(0, 2);
}
