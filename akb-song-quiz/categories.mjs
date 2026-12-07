import { cleanSongTitle, normalize } from "./songs.mjs";

export const CATEGORIES = [
  "kickoff2027",
  "reiwa",
  "top100",
  "singlesA",
  "singlesB",
  "singlesAll",
  "albums",
  "all",
];

export const KICKOFF_2027_URL =
  "https://music.youtube.com/playlist?list=PLDypL2bF1DMQ";

const KICKOFF_2027_TITLES = [
  "Dear my teacher",
  "スカート、ひらり",
  "桜の花びらたち",
  "桜の花びらたち2008",
  "ガラスの I LOVE YOU",
  "背中から抱きしめて",
  "Blue rose",
  "禁じられた2人",
  "転がる石になれ",
  "Bird",
  "草原の奇跡",
  "Only today",
  "7時12分の初恋",
  "純愛のクレッシェンド",
  "君が教えてくれた",
  "軽蔑していた愛情",
  "アイドルなんて呼ばないで",
  "向日葵",
  "夕陽を見ているか?",
  "僕の太陽",
  "愛とプライド",
  "ロックだよ、人生は…",
  "初日",
  "2人乗りの自転車",
  "天使のしっぽ",
  "てもでもの涙",
  "最終ベルが鳴る",
  "ごめんね ジュエル",
  "回遊魚のキャパシティ",
  "Baby! Baby! Baby!",
  "甘い股関節",
  "スコールの間に",
  "君に会うたび 恋をする",
  "ハート型ウイルス",
  "ツンデレ!",
  "ひこうき雲",
  "AKB参上!",
  "大声ダイヤモンド",
  "Relax!",
  "残念少女",
  "女子高生はやめられない",
  "そばかすのキス",
  "手をつなぎながら",
  "チャイムはLOVE SONG",
  "10年桜",
  "エンドロール",
  "涙サプライズ!",
  "FIRST LOVE",
  "言い訳Maybe",
  "飛べないアゲハチョウ",
  "RIVER",
  "君のことが好きだから",
  "マジスカロックンロール",
  "遠距離ポスター",
  "彼女になれますか?",
  "引っ越しました",
  "自分らしさ",
  "君と虹と太陽と",
  "隕石の確率",
  "嵐の夜には",
  "夜風の仕業",
  "好き 好き 好き",
  "オネストマン",
  "チームB推し",
  "ポニーテールとシュシュ",
  "マジジョテッペンブルース",
  "Seventeen",
  "憧れのポップスター",
  "美しき者",
  "摩天楼の距離",
  "Pioneer",
  "ヘビーローテーション",
  "野菜シスターズ",
  "涙のシーソーゲーム",
  "Beginner",
  "僕だけのvalue",
  "君について",
  "チャンスの順番",
  "If",
  "桜の木になろう",
  "黄金センター",
  "Everyday、カチューシャ",
  "これからWonderland",
  "少女たちよ",
  "波乗りかき氷",
  "フライングゲット",
  "風は吹いている",
  "君の背中",
  "ペラペラペラオ",
  "ゼロサム太陽",
  "呼び捨てファンタジー",
  "走れ!ペンギン",
  "ペディキュアday",
  "GIVE ME FIVE!",
  "それでも好きだよ",
  "真夏のSounds good !",
  "ファースト・ラビット",
  "恋愛総選挙",
  "スキャンダラスに行こう",
  "ノーカン",
  "アボガドじゃね~し・・・",
  "やさしさの地図",
  "ギンガムチェック",
  "重力シンパシー",
  "君のc/w",
  "1994年の雷鳴",
  "次のSeason",
  "スクラップ&ビルド",
  "AKBフェスティバル",
  "永遠プレッシャー",
  "永遠より続くように",
  "私たちのReason",
  "Waiting room",
  "この涙を君に捧ぐ",
  "さよならクロール",
  "LOVE 修行",
  "キミが思ってるより…",
  "恋するフォーチュンクッキー",
  "細雪リグレット",
  "清純フィロソフィー",
  "選んでレインボー",
  "After rain",
  "シャワーの後だから",
  "前しか向かねえ",
  "昨日よりもっと好き",
  "47の素敵な街へ",
  "バラの儀式",
  "希望的リフレイン",
  "従順なSlave",
  "制服の羽根",
  "ここがロドスだ、ここで跳べ!",
  "愛の存在",
  "アイドルはウーニャニャの件",
  "僕たちは戦わない",
  "水の中の伝導率",
  "唇にBe My Baby",
  "365日の紙飛行機",
  "なんか、ちょっと、急に・・・",
  "ラベンダーフィールド",
  "夢でKiss me!",
  "君はメロディー",
  "夢へのルート",
  "LOVE TRIP",
  "伝説の魚",
  "抑えきれない衝動",
  "また あなたのことを考えてた",
  "すべては途中経過",
  "#好きなんだ",
  "だらしない愛し方",
  "抱きつこうか?",
  "野蛮な求愛",
  "法定速度と優越感",
  "涙の表面張力",
  "ごめんね、好きになっちゃって・・・",
  "国境のない時代",
  "Teacher Teacher",
  "猫アレルギー",
  "蜂の巣ダンス",
  "センチメンタルトレイン",
  "サンダルじゃできない恋",
  "おはようから始まる世界",
  "最強ツインテール",
  "ジワるDAYS",
  "初恋ドア",
  "サステナブル",
  "好きだ 好きだ 好きだ",
  "モニカ、夜明けだ",
  "ジタバタ",
  "根も葉もRumor",
  "大騒ぎ天国",
  "久しぶりのリップグロス",
  "Wonderful Love",
  "どうしても君が好きだ",
  "あの夏の防波堤",
  "アイドルなんかじゃなかったら",
  "全力反抗期",
  "カラコンウインク",
  "星が消えないうちに",
  "マチビト",
  "恋 詰んじゃった",
  "君と僕のポールスター",
  "ここからだ",
  "劇場へ ようこそ!",
  "奇跡が消えても",
  "緞帳を上げてくれ!",
  "まさかのConfession",
  "晴れ渡る",
  "アイドルだよ、人生は・・・",
  "名残り桜",
  "単!サイ!ボーグ",
  "初恋に似てる",
  "好きish",
  "酸っぱすぎるレモネード",
  "君のDoodle",
  "会いたかった 2026",
];

const TOP_100_RANKED = [
  "恋するフォーチュンクッキー",
  "ヘビーローテーション",
  "フライングゲット",
  "Everyday、カチューシャ",
  "ポニーテールとシュシュ",
  "大声ダイヤモンド",
  "365日の紙飛行機",
  "ギンガムチェック",
  "涙サプライズ!",
  "真夏のSounds good !",
  "Beginner",
  "RIVER",
  "言い訳Maybe",
  "君はメロディー",
  "ラブラドール・レトリバー",
  "10年桜",
  "野菜シスターズ",
  "君のことが好きだから",
  "ハイテンション",
  "GIVE ME FIVE!",
  "マジジョテッペンブルース",
  "希望的リフレイン",
  "風は吹いている",
  "さよならクロール",
  "心のプラカード",
  "UZA",
  "マジスカロックンロール",
  "永遠プレッシャー",
  "上からマリコ",
  "NO WAY MAN",
  "桜の木になろう",
  "チャンスの順番",
  "#好きなんだ",
  "Teacher Teacher",
  "桜の栞",
  "好きish",
  "ハロウィン・ナイト",
  "ラッキーセブン",
  "遠距離ポスター",
  "サステナブル",
  "LOVE TRIP",
  "根も葉もRumor",
  "ジワるDAYS",
  "ハート・エレキ",
  "どうしても君が好きだ",
  "前しか向かねえ",
  "Green Flash",
  "ジャーバージャ",
  "Choose me!",
  "アイドルなんかじゃなかったら",
  "願いごとの持ち腐れ",
  "僕たちは戦わない",
  "飛べないアゲハチョウ",
  "鈴懸の木の道で・・・(略)やや気恥ずかしい結論のようなもの",
  "盗まれた唇",
  "会いたかった",
  "久しぶりのリップグロス",
  "唇にBe My Baby",
  "元カレです",
  "So long !",
  "センチメンタルトレイン",
  "失恋、ありがとう",
  "11月のアンクレット",
  "翼はいらない",
  "シュートサイン",
  "軽蔑していた愛情",
  "BINGO!",
  "夕陽を見ているか?",
  "制服が邪魔をする",
  "僕の太陽",
  "ロマンス、イラネ",
  "しあわせを分けなさい",
  "光と影の日々",
  "カラコンウインク",
  "恋 詰んじゃった",
  "まさかのConfession",
  "Oh my pumpkin!",
  "名残り桜",
  "離れていても",
  "掌が語ること",
  "ファースト・ラビット",
  "少女たちよ",
  "重力シンパシー",
  "初日",
  "てもでもの涙",
  "ハート型ウイルス",
  "夜風の仕業",
  "チームB推し",
  "走れ!ペンギン",
  "呼び捨てファンタジー",
  "予約したクリスマス",
  "とっておきクリスマス",
  "夢の河",
  "47の素敵な街へ",
  "清純フィロソフィー",
  "涙の表面張力",
  "初恋ドア",
  "抱きしめちゃいけない",
  "ヤンキーソウル",
  "これからWonderland",
  "次のSeason",
  "Waiting room",
  "愛の存在",
  "涙のシーソーゲーム",
  "君の背中",
];

// 官方歷代單曲 A 面完整清單（インディーズ 1st–2nd + メジャー 1st–68th + 雙 A 面 + 官方配信單曲）
const SINGLE_MAIN_TITLES = [
  // インディーズ (2006)
  "桜の花びらたち",
  "スカート、ひらり",
  // メジャー 1st – 20th (2006–2011)
  "会いたかった",
  "制服が邪魔をする",
  "軽蔑していた愛情",
  "BINGO!",
  "僕の太陽",
  "夕陽を見ているか?",
  "ロマンス、イラネ",
  "桜の花びらたち2008",
  "Baby! Baby! Baby!",
  "大声ダイヤモンド",
  "10年桜",
  "涙サプライズ!",
  "言い訳Maybe",
  "RIVER",
  "桜の栞",
  "ポニーテールとシュシュ",
  "ヘビーローテーション",
  "Beginner",
  "チャンスの順番",
  "桜の木になろう",
  // メジャー 21st – 40th (2011–2015)
  "Everyday、カチューシャ",
  "フライングゲット",
  "風は吹いている",
  "上からマリコ",
  "GIVE ME FIVE!",
  "真夏のSounds good !",
  "ギンガムチェック",
  "UZA",
  "永遠プレッシャー",
  "So long !",
  "さよならクロール",
  "恋するフォーチュンクッキー",
  "ハート・エレキ",
  "鈴懸の木の道で・・・(略)やや気恥ずかしい結論のようなもの",
  "前しか向かねえ",
  "ラブラドール・レトリバー",
  "心のプラカード",
  "希望的リフレイン",
  "Green Flash",
  "僕たちは戦わない",
  // メジャー 41st – 60th (2015–2022)
  "ハロウィン・ナイト",
  "唇にBe My Baby",
  "君はメロディー",
  "翼はいらない",
  "LOVE TRIP",
  "しあわせを分けなさい",
  "ハイテンション",
  "シュートサイン",
  "願いごとの持ち腐れ",
  "#好きなんだ",
  "11月のアンクレット",
  "ジャーバージャ",
  "Teacher Teacher",
  "センチメンタルトレイン",
  "NO WAY MAN",
  "ジワるDAYS",
  "サステナブル",
  "失恋、ありがとう",
  "根も葉もRumor",
  "元カレです",
  "久しぶりのリップグロス",
  // メジャー 61st – 68th (2023–2026)
  "どうしても君が好きだ",
  "アイドルなんかじゃなかったら",
  "カラコンウインク",
  "恋 詰んじゃった",
  "まさかのConfession",
  "Oh my pumpkin!",
  "名残り桜",
  "好きish",
  // 官方慈善／配信限定單曲
  "誰かのために -What can I do for someone?-",
  "掌が語ること",
  "離れていても",
];

const REIWA_EXTRA_TITLES = [
  "サステナブル",
  "好きだ 好きだ 好きだ",
  "青春 ダ・カーポ",
  "モニカ、夜明けだ",
  "流れ星に何を願えばいいのだろう",
  "失恋、ありがとう",
  "愛する人",
  "また会える日まで",
  "ジタバタ",
  "思い出マイフレンド",
  "大騒ぎ天国",
  "セシル",
];

const ALBUM_ONLY_YT_TITLES = [
  "クリスマスイブに泣かないように",
  "始まりの雪",
  "ロザリオ",
  "あの日の自分",
  "Get you!",
  "誕生日TANGO",
  "コイントス",
  "ひび割れた鏡",
  "過ち",
  "青くさいロック",
  "ランナーズハイ",
  "だから君が好きなのか",
  "バケット",
  "誰が私を泣かせた?",
  "すべては途中経過",
  "彼女",
  "ダウンタウンホテル100号室",
  "純情ソーダ水",
  "愛と悲しみの時差",
  "Birth",
  "7回目の「レミゼ」",
  "ここがロドスだ、ここで跳べ!",
  "僕たちのイデオロギー",
  "切ないリプライ",
  "パナマ運河",
  "赤いピンヒールとプロフェッサー",
  "よわむしけむし",
  "All of you",
  "友達でいられるなら",
  "生き続ける",
  "散ればいいのに…",
  "ボーイハントの方法 教えます",
  "10クローネとパン",
  "さくらんぼと孤独",
  "やさしさの地図",
  "風の行方",
  "わがままコレクション",
  "人魚のバカンス",
  "君と僕の関係",
  "イイカゲンのススメ",
  "ここにいたこと",
  "ぽんこつブルース",
  "やさしくありたい",
  "トイプードルと君の物語",
  "あの頃、好きだった人",
  "LOVE ASH",
];

const ALBUM_APPLE_RANGES = [
  [292706927, 292706927],
  [365242896, 365242934],
  [557508600, 557508693],
  [586836392, 586948702],
  [592654345, 592654377],
  [793025507, 793576450],
  [955709951, 956101004],
  [1057080429, 1057113990],
  [1194428395, 1194927072],
  [1333450458, 1333900210],
  [1529845182, 1529845197],
  [1536115312, 1536124047],
  [1785084007, 1785084294],
  [1856281427, 1856281721],
  [6823147670, 6823148256],
  [6836652452, 6836652621],
];

const TEAM_SURPRISE_RANGES = [
  [605262766, 605674252],
  [984342536, 985091358],
];

function inRanges(num, ranges) {
  return (
    Number.isFinite(num) && ranges.some(([lo, hi]) => num >= lo && num <= hi)
  );
}

const toKeySet = (arr) =>
  new Set(arr.map((t) => normalize(cleanSongTitle(t))));

const kickoffSet = toKeySet(KICKOFF_2027_TITLES);
const singleMainSet = toKeySet(SINGLE_MAIN_TITLES);
const reiwaExtraSet = toKeySet(REIWA_EXTRA_TITLES);
const albumOnlyYtSet = toKeySet(ALBUM_ONLY_YT_TITLES);
const top100RankMap = new Map(
  TOP_100_RANKED.map((t, idx) => [normalize(cleanSongTitle(t)), idx]),
);

function songKey(song) {
  return normalize(cleanSongTitle(song.title));
}

function isAlbumSong(song) {
  const key = songKey(song);
  if (albumOnlyYtSet.has(key)) return true;
  const apples = (song.apples || [song.apple])
    .map((a) => Number(a))
    .filter(Boolean);
  return apples.some((n) => inRanges(n, ALBUM_APPLE_RANGES));
}

export function isSingleASide(song) {
  const key = songKey(song);
  if (singleMainSet.has(key)) return true;
  return key.startsWith(normalize("鈴懸の木の道で"));
}

export function isSingleSong(song) {
  if (isSingleASide(song)) return true;
  if (song.release === "single-b" || song.release === "single") return true;

  const key = songKey(song);
  if (albumOnlyYtSet.has(key)) return false;

  const apples = (song.apples || [song.apple])
    .map((a) => Number(a))
    .filter(Boolean);

  if (
    apples.some(
      (n) =>
        !inRanges(n, ALBUM_APPLE_RANGES) && !inRanges(n, TEAM_SURPRISE_RANGES),
    )
  ) {
    return true;
  }

  if (!apples.length && song.video && !isAlbumSong(song)) {
    return true;
  }
  return false;
}

export function isSingleBSide(song) {
  return !isSingleASide(song) && isSingleSong(song);
}

function isReiwaSong(song) {
  if (song.year && song.year >= 2020) return true;
  return reiwaExtraSet.has(songKey(song));
}

function isKickoffSong(song) {
  const key = songKey(song);
  if (kickoffSet.has(key)) return true;
  return [song.rawTitle, ...(song.aliases || [])].some((a) =>
    kickoffSet.has(normalize(cleanSongTitle(a))),
  );
}

export function filterByCategory(category, songs) {
  switch (category) {
    case "kickoff2027":
      return songs.filter(isKickoffSong);
    case "reiwa":
      return songs.filter(isReiwaSong);
    case "top100":
      return songs
        .filter((s) => {
          const key = songKey(s);
          return (
            top100RankMap.has(key) ||
            key.startsWith(normalize("鈴懸の木の道で"))
          );
        })
        .sort((a, b) => {
          const ra = top100RankMap.get(songKey(a)) ?? 999;
          const rb = top100RankMap.get(songKey(b)) ?? 999;
          return ra - rb;
        })
        .slice(0, 100);
    case "singlesA":
      return songs.filter(isSingleASide);
    case "singlesB":
      return songs.filter(isSingleBSide);
    case "singlesAll":
    case "singles":
      return songs.filter(isSingleSong);
    case "albums":
      return songs.filter(isAlbumSong);
    case "all":
    default:
      return songs;
  }
}
