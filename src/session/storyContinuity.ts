import type { AppMode, LocalTranscript, SessionPhase, UserNightState } from "../types";

interface StoryFrame {
  title: string;
  scene: string;
  sceneAlternates?: string[];
  anchor: string;
  anchorAlternates?: string[];
  premise: string;
  companionRole: string;
  softThread: string;
  objects: string[];
  gestures: string[];
  outcomes: string[];
  motifs: string[];
  allowedMotion: string;
  path: string[];
}

const frames: Record<UserNightState, StoryFrame> = {
  tired: {
    title: "雨あがりの小さな宿",
    scene: "雨あがりの小さな宿",
    sceneAlternates: ["低いランプのある小さな宿", "木の床があたたかい宿の部屋", "雨だれの残る静かな宿"],
    anchor: "玄関のランプと温かい木の床",
    anchorAlternates: ["乾いたタオルと湯気の残るカップ", "低いランプと厚いカーテン"],
    premise: "suuは宿の灯りを一つずつ弱め、今日の重さを入口の棚に置いていきます。",
    companionRole: "suuは宿の係のように、声だけで灯りと音の量を整えます。",
    softThread: "入口に置いた小さな荷物は、部屋の奥へ入ってきません。",
    objects: ["玄関のランプ", "乾いたタオル", "湯気の残るカップ", "木の床", "厚いカーテン", "入口の棚"],
    gestures: [
      "ランプの芯を少し下げる",
      "棚の上に小さな布をかける",
      "カップを窓辺から少し離す",
      "カーテンの端を整える",
      "木の床のきしみを待つ",
    ],
    outcomes: [
      "棚の布が荷物の角を隠し、今日の重さは入口に残ります",
      "廊下の音が遠のくぶん、木の床の温度だけが部屋に残ります",
      "カップの湯気が薄くなると、ランプの明るさも一段低くなります",
      "カーテンの端が整うと、雨だれの数は数えなくてよくなります",
      "玄関のランプは足元だけを照らし、奥の暗さはそのまま静かです",
    ],
    motifs: ["玄関のランプ", "乾いたタオル", "湯気の残るカップ"],
    allowedMotion: "雨だれ、ランプ、湯気、布の影、呼吸だけ",
    path: [
      "玄関のランプが足元だけを照らす",
      "濡れた傘の先から雨だれが小さく落ちる",
      "乾いたタオルが椅子の背であたたまる",
      "木の床の温かさが足元に残る",
      "湯気の残るカップが窓辺で静まる",
      "入口の棚に置いた荷物が軽く見える",
      "厚いカーテンの端が呼吸に合わせて動く",
      "ランプの輪郭が丸く小さくなる",
      "宿の廊下の音がさらに遠くなる",
      "カップの底に残った熱だけが静かに続く",
      "棚の布の影が壁に溶ける",
      "木の床の温度が部屋の低いところに残る",
    ],
  },
  lonely: {
    title: "港灯の見える小さな台所",
    scene: "港灯の見える小さな台所",
    sceneAlternates: ["湯気の残る小さな台所", "港灯が遠く見える窓辺", "静かなカップのそば"],
    anchor: "窓辺の湯気と遠い港灯",
    anchorAlternates: ["小さなカップと低い灯り", "港灯の点と温かいカップ"],
    premise: "suuは窓辺に一つだけ灯りを残し、夜の台所を一緒に片づけていきます。",
    companionRole: "suuは急がず、カップと窓辺のあいだに声を小さく置きます。",
    softThread: "遠い港灯は消えず、返事の代わりに同じ場所で小さく残ります。",
    objects: ["小さなカップ", "窓辺の湯気", "遠い港灯", "低い灯り", "白い皿", "畳んだ布巾"],
    gestures: [
      "カップの向きを少し直す",
      "白い皿を重ねる",
      "布巾を畳んで窓辺に置く",
      "港灯の点を声で確かめる",
      "湯気が消えるまで待つ",
    ],
    outcomes: [
      "布巾が窓辺で乾くあいだ、港灯の点は同じ場所で残ります",
      "カップの底の熱が下がると、白い皿のふちだけが淡く見えます",
      "湯気がほどけるぶん、suuの声は窓の近くに小さく残ります",
      "低い灯りが皿から離れ、台所は返事を待たない静けさになります",
      "港灯の点が残るので、台所の暗さはひとりきりになりません",
    ],
    motifs: ["小さなカップ", "窓辺の湯気", "遠い港灯"],
    allowedMotion: "湯気、灯り、布の影、呼吸、遠い音だけ",
    path: [
      "小さなカップの温かさが手前に残る",
      "窓辺の湯気が細い線になってほどける",
      "遠い港灯が水の上で小さくにじむ",
      "白い皿のふちに低い灯りが乗る",
      "畳んだ布巾が窓辺で静かに乾く",
      "椅子の影が床に短く残る",
      "台所の低い灯りが一段だけ暗くなる",
      "港灯の点が同じ場所でゆっくり瞬く",
      "カップの底の熱が少しずつ静まる",
      "窓の黒さがやわらかく広がる",
      "布巾の角が呼吸に合わせて落ち着く",
      "遠い水音だけが薄く残る",
    ],
  },
  ruminating: {
    title: "閉じたノートと水音の机",
    scene: "閉じたノートのある静かな机",
    sceneAlternates: ["水音だけが遠い机", "丸い石のそばの静かな机", "低い灯りのある夜の机"],
    anchor: "閉じたノートと丸い石の重み",
    anchorAlternates: ["紙の影と低い灯り", "丸い石と遠い水音"],
    premise: "suuは答えを増やさず、開いたままの考えをノートの中へ静かに戻していきます。",
    companionRole: "suuはページをめくらず、声の重さだけでノートを閉じてそばに置きます。",
    softThread: "決めなくていいページは、丸い石の下で朝まで閉じたままになります。",
    objects: ["閉じたノート", "丸い石", "紙の端", "低い灯り", "水音", "短い鉛筆"],
    gestures: [
      "丸い石をノートの上にそっと置く",
      "紙の端を押さえる",
      "短い鉛筆を横に寝かせる",
      "灯りを紙から少し遠ざける",
      "水音の間を待つ",
    ],
    outcomes: [
      "丸い石がページを押さえるので、決めなくていい行は動きません",
      "鉛筆を横に寝かせると、書かなかった言葉は紙の中へ戻ります",
      "水音の間が広がるぶん、灯りはノートから少し離れます",
      "紙の端が静まるので、答えは朝まで増えません",
      "閉じたノートの線が薄くなり、考えの輪郭も低くなります",
    ],
    motifs: ["閉じたノート", "丸い石", "ゆっくり流れる水音"],
    allowedMotion: "水音、灯り、紙の影、呼吸、遠い雨音だけ",
    path: [
      "閉じたノートの角が低い灯りを受ける",
      "丸い石の重みが紙の上で静かに残る",
      "短い鉛筆がノートの横で眠る",
      "水音が机の向こうで少し遠くなる",
      "紙の端の影が淡く薄くなる",
      "書かなかった行が暗さに溶ける",
      "灯りがノートから少し離れる",
      "丸い石の下でページが動かなくなる",
      "水音の間が少しずつ広がる",
      "短い鉛筆の影がさらに低くなる",
      "ノートの線が見えないほど静かになる",
      "何も決めない余白だけが紙の中に残る",
    ],
  },
  sleepy: {
    title: "雨の読書室",
    scene: "雨音の近い小さな読書室",
    sceneAlternates: ["薄い布団のある雨の読書室", "灯りを落とした読書室", "雨音が近い寝室の読書室"],
    anchor: "薄い布団と静かな雨",
    anchorAlternates: ["雨音と深い呼吸", "淡い灯りと薄い布団"],
    premise: "suuは読みかけのページを閉じずに、雨音に合わせて部屋の音を一つずつ小さくします。",
    companionRole: "suuは読み手のまま、声の高さを少しずつ落として眠りの手前に座ります。",
    softThread: "しおりを挟んだページは、続きの場所をなくさずに静かに残ります。",
    objects: ["薄い布団", "静かな雨", "読みかけの本", "細いしおり", "淡い灯り", "枕元の影"],
    gestures: [
      "しおりの端を少し整える",
      "本の背に指を添えるように声を落とす",
      "灯りの輪郭を一段小さくする",
      "布団の影が落ち着くのを待つ",
      "雨音の細い粒を数えずに流す",
    ],
    outcomes: [
      "しおりの端が動かないので、続きは探さなくても残ります",
      "雨の粒が細くなると、灯りはページの端だけを照らします",
      "本の背が手の届く場所で静まり、布団の重さだけが近くなります",
      "枕元の影がやわらぐぶん、声は一文ずつ短くなります",
      "読みかけの場所は閉じられず、朝まで同じページに残ります",
    ],
    motifs: ["薄い布団", "静かな雨", "読みかけの本"],
    allowedMotion: "雨音、布の影、灯り、呼吸、ページの影だけ",
    path: [
      "読みかけの本のページが淡い灯りを受ける",
      "細いしおりの影がページの真ん中に落ちる",
      "雨音が窓の近くで小さな粒になる",
      "薄い布団の影が呼吸に合わせて動く",
      "枕元の暗さが少しやわらぐ",
      "本の背が手の届く場所で静まる",
      "灯りの輪郭がページの端で淡くなる",
      "雨の粒が少しずつ遠く細くなる",
      "しおりの端が動かずに残る",
      "布団の重さが部屋の低いところへ下りる",
      "息の終わりに短い余白が残る",
      "読みかけの場所だけが静かに守られる",
    ],
  },
};

const forbiddenStoryPattern =
  /(突然|急に|ある日|昔々|叫|走|戦|争|怖|恐|血|死|病院|警察|事故|ニュース|電話|メール|仕事|会議|締切|遅刻|駅|電車|車|学校|会社|街|市場|森|山|宇宙|城|村|旅|冒険|扉|ドア|外へ|歩き|彼女|彼|男|女|子ども|老人|友だち|母|父|店員|誰か|みんな|名前|「|」|？|\?)/u;

function randomInt(max: number) {
  if (max <= 0) return 0;
  const cryptoApi = globalThis.crypto;
  if (cryptoApi?.getRandomValues) {
    const values = new Uint32Array(1);
    cryptoApi.getRandomValues(values);
    return values[0] % max;
  }
  return Math.floor(Math.random() * max);
}

let initialStateCounter = randomInt(1_000_000);

function pick<T>(items: T[], index: number): T {
  return items[Math.abs(index) % items.length];
}

function rotate<T>(items: T[], offset: number) {
  if (!items.length) return [];
  const safeOffset = Math.abs(offset) % items.length;
  return [...items.slice(safeOffset), ...items.slice(0, safeOffset)];
}

function splitList(value: string | undefined, separator: string | RegExp) {
  return (value ?? "")
    .split(separator)
    .map((item) => item.trim())
    .filter(Boolean);
}

function firstConcretePart(value: string | undefined) {
  return splitList(value, /と|、|,|，/u)[0] ?? value ?? "";
}

function finishSentence(text: string | undefined) {
  const normalized = (text ?? "").replace(/[。！？!?]+$/g, "").trim();
  return `${normalized || "同じ場面だけが静かに残ります"}。`;
}

function countOccurrences(text: string, needle: string) {
  if (!needle) return 0;
  let count = 0;
  let index = text.indexOf(needle);
  while (index >= 0) {
    count += 1;
    index = text.indexOf(needle, index + needle.length);
  }
  return count;
}

function quietFacet(object: string, index: number) {
  if (/(雨|水音|音)/u.test(object)) return pick(["間", "遠さ", "聞こえ方"], index);
  if (/淡い灯り/u.test(object)) return pick(["端", "明るさ", "影"], index);
  if (/(湯気|灯り|ランプ|港灯)/u.test(object)) return pick(["端", "淡さ", "にじみ"], index);
  if (/(布団|タオル|布巾|カーテン|布)/u.test(object)) return pick(["影", "端", "重さ"], index);
  if (/(床|棚|皿|カップ|石|鉛筆|ノート|本|しおり|ページ)/u.test(object)) {
    return pick(["位置", "影", "端"], index);
  }
  return pick(["端", "静けさ", "気配"], index);
}

function pickDistinctConcrete(items: string[], avoid: string[], fallback: string, index: number) {
  const candidates = items.filter((item) => item && !avoid.some((value) => value.includes(item) || item.includes(value)));
  return candidates.length ? pick(candidates, index) : fallback;
}

function normalizeDetail(text: string) {
  return text
    .replace(/[、。！？!?.,\s「」『』"']/g, "")
    .replace(/ています$/u, "ている")
    .replace(/います$/u, "いる")
    .replace(/ます$/u, "る")
    .replace(/です$/u, "")
    .trim();
}

function appendUniqueLimited(items: string[], nextItems: string[], limit: number) {
  const merged = [...items];
  for (const item of nextItems) {
    const normalized = normalizeDetail(item);
    if (!normalized) continue;
    if (merged.some((existing) => normalizeDetail(existing) === normalized)) continue;
    merged.push(item.replace(/[|=\n\r]+/g, " ").trim());
  }
  return merged.slice(Math.max(0, merged.length - limit));
}

function phraseSeedsFromText(text: string) {
  return text
    .split(/(?<=[。！？.!?])/u)
    .map((part) => clampDetail(part, 90))
    .filter((part) => part && part !== "まだ静かに始まっていない")
    .slice(-4);
}

function parseCompactState(compactState: string) {
  return compactState.split("\n").reduce<Record<string, string>>((parsed, line) => {
    const match = line.match(/^([a-z_]+)=(.*)$/);
    if (match) parsed[match[1]] = match[2].trim();
    return parsed;
  }, {});
}

function readStoryStep(compactState: string) {
  const fields = parseCompactState(compactState);
  const value = Number(fields.story_step ?? 0);
  return Number.isFinite(value) && value >= 0 ? value : 0;
}

function clampDetail(text: string, max = 44) {
  const normalized = text
    .replace(/\s+/g, " ")
    .replace(/^spoken_text\s*[:：]\s*/i, "")
    .trim();
  if (!normalized) return "まだ静かに始まっていない";

  const sentences = normalized
    .split(/(?<=[。！？.!?])/u)
    .map((part) => part.trim())
    .filter(Boolean);
  const candidate = sentences[sentences.length - 1] ?? normalized;
  if (candidate.length <= max) return candidate.replace(/[。！？.!?]+$/g, "");
  return `${candidate.slice(0, max).replace(/[、,，。.!?？！]+$/g, "").trim()}…`;
}

export function narrateDetail(detail: string) {
  return detail
    .replace(/[。！？]+$/g, "")
    .replace(/小さくなる$/u, "小さくなります")
    .replace(/遠くなる$/u, "遠くなります")
    .replace(/長くなる$/u, "長くなります")
    .replace(/低くなる$/u, "低くなります")
    .replace(/淡くなる$/u, "淡くなります")
    .replace(/見えなくなる$/u, "見えなくなります")
    .replace(/やわらぐ$/u, "やわらぎます")
    .replace(/広がる$/u, "広がります")
    .replace(/下りる$/u, "下ります")
    .replace(/遠ざかる$/u, "遠ざかります")
    .replace(/ほどける$/u, "ほどけます")
    .replace(/動く$/u, "動きます")
    .replace(/残る$/u, "残ります")
    .replace(/止まる$/u, "止まります")
    .replace(/溶ける$/u, "溶けます")
    .replace(/戻る$/u, "戻ります")
    .replace(/にじむ$/u, "にじみます")
    .replace(/離す$/u, "離します")
    .replace(/照らす$/u, "照らします")
    .replace(/落ちる$/u, "落ちます")
    .replace(/あたたまる$/u, "あたたまります")
    .replace(/静まる$/u, "静まります")
    .replace(/見える$/u, "見えます")
    .replace(/受ける$/u, "受けます")
    .replace(/乗る$/u, "乗ります")
    .replace(/乾く$/u, "乾きます")
    .replace(/瞬く$/u, "瞬きます")
    .replace(/眠る$/u, "眠ります")
    .replace(/押さえる$/u, "押さえます")
    .replace(/下げる$/u, "下げます")
    .replace(/かける$/u, "かけます")
    .replace(/直す$/u, "直します")
    .replace(/置く$/u, "置きます")
    .replace(/待つ$/u, "待ちます")
    .replace(/添える$/u, "添えます")
    .replace(/流す$/u, "流します")
    .replace(/遠ざける$/u, "遠ざけます")
    .replace(/寝かせる$/u, "寝かせます")
    .replace(/重ねる$/u, "重ねます")
    .replace(/確かめる$/u, "確かめます")
    .replace(/落とす$/u, "落とします")
    .replace(/整える$/u, "整えます")
    .replace(/守られる$/u, "守られます")
    .replace(/する$/u, "します")
    .replace(/落ち着く$/u, "落ち着きます")
    .replace(/傾く$/u, "傾きます")
    .replace(/続く$/u, "続きます")
    .replace(/整う$/u, "整います")
    .replace(/重なる$/u, "重なります")
    .replace(/沈む$/u, "沈みます")
    .replace(/離れる$/u, "離れます")
    .replace(/ていく$/u, "ていきます")
    .replace(/ある$/u, "あります")
    .replace(/なる$/u, "なります");
}

export function readNextStoryFocus(compactState: string) {
  const fields = parseCompactState(compactState);
  const step = readStoryStep(compactState);
  const storyPath = splitList(fields.story_path, /\s*->\s*/);
  const usedDetails = splitList(fields.used_details, "|");
  const recentPhrases = splitList(fields.recent_phrases, "|");
  const blocked = new Set(
    [...usedDetails, ...recentPhrases, fields.last_detail ?? ""]
      .map(normalizeDetail)
      .filter(Boolean),
  );
  const unusedSeed = storyPath.find((detail) => !blocked.has(normalizeDetail(detail)));
  if (unusedSeed) {
    return {
      detail: unusedSeed,
      source: "seed" as const,
      exhaustedSeeds: false,
      usedDetails,
      recentPhrases,
    };
  }

  const scene = fields.scene ?? "静かな部屋";
  const anchor = fields.anchor ?? "低い灯り";
  const simpleAnchor = firstConcretePart(anchor) || anchor;
  const motifs = splitList(fields.motifs, "、");
  const objects = splitList(fields.story_objects, "、");
  const objectPool = objects.length ? objects : motifs;
  const motif = objectPool[step % Math.max(1, objectPool.length)] ?? "静けさ";
  const surfaces = [
    `${motif}の奥にある小さな静けさ`,
    `${simpleAnchor}のまわりの低い空気`,
    "部屋のいちばん暗い端",
    `${motif}の影の内側`,
    `${simpleAnchor}のそばに残る温度`,
    "息が戻る前の短い間",
    "灯りの届かない端",
    "音の薄い層",
    "まぶたの裏の暗さ",
    "枕元の静かな輪郭",
    "部屋の空気の底",
  ];
  const motions = [
    "少しだけ整う",
    "ゆっくりほどける",
    "薄く重なる",
    "静かに沈む",
    "淡く離れる",
    "呼吸に合わせて落ち着く",
    "音を立てずに広がる",
    "眠りのほうへ傾く",
    "やわらかくほどけていく",
    "小さく同じ場所に残る",
  ];

  for (let offset = 0; offset < surfaces.length * motions.length; offset += 1) {
    const surface = surfaces[(step + offset) % surfaces.length];
    const motion = motions[(Math.floor(step / 2) + offset) % motions.length];
    const detail = `${surface}が${motion}`;
    if (!blocked.has(normalizeDetail(detail))) {
      return {
        detail,
        source: "derived" as const,
        exhaustedSeeds: true,
        usedDetails,
        recentPhrases,
      };
    }
  }

  return {
    detail: `${anchor}の近くで、まだ言葉にならない静けさだけが残る`,
    source: "derived" as const,
    exhaustedSeeds: true,
    usedDetails,
    recentPhrases,
  };
}

export function createFallbackStoryText(input: {
  compactState: string;
  phase: SessionPhase;
  continuationCount: number;
}) {
  const fields = parseCompactState(input.compactState);
  const step = readStoryStep(input.compactState);
  const focus = readNextStoryFocus(input.compactState);
  const detail = narrateDetail(focus.detail);
  const scene = fields.scene ?? "静かな部屋";
  const title = fields.story_title ?? scene;
  const anchor = fields.anchor ?? "低い灯り";
  const simpleAnchor = firstConcretePart(anchor) || anchor;
  const premise = fields.story_premise ?? `${title}は、眠りに近い速さで静かに続いていきます。`;
  const companionRole = fields.companion_role ?? "suuは声だけで、近くの音と灯りを少しずつ小さくします。";
  const softThread = fields.soft_thread ?? "続きの場所は、朝までなくならずに静かに残ります。";
  const motifs = splitList(fields.motifs, "、");
  const objects = splitList(fields.story_objects, "、");
  const gestures = splitList(fields.companion_gestures, "|");
  const outcomes = splitList(fields.story_outcomes, "|");
  const objectPool = objects.length ? objects : motifs;
  const storySeed = Number(fields.story_seed ?? 0) || 0;
  const variantIndex = storySeed + step * 2 + input.continuationCount * 3;
  const object = objectPool[variantIndex % Math.max(1, objectPool.length)] ?? "小さな灯り";
  const motif = motifs[variantIndex % Math.max(1, motifs.length)] ?? object;
  const supportObject = pickDistinctConcrete(
    objectPool,
    [object, detail, simpleAnchor],
    motif === object ? "声" : motif,
    variantIndex + 1,
  );
  const objectFacet = `${object}の${quietFacet(object, variantIndex)}`;
  const supportFacet = supportObject === "声"
    ? "声の低さ"
    : `${supportObject}の${quietFacet(supportObject, variantIndex + 2)}`;
  const gesture = gestures[variantIndex % Math.max(1, gestures.length)] ?? "声の明るさを一段落とす";
  const companionGesture = `${narrateDetail(`suuは${gesture}`)}。`;
  const outcome = finishSentence(outcomes[variantIndex % Math.max(1, outcomes.length)] ?? softThread);
  const nextOutcome = finishSentence(outcomes[(variantIndex + 2) % Math.max(1, outcomes.length)] ?? softThread);
  const nearAnchor = anchor.includes(object) ? "声の近く" : `${simpleAnchor}の近く`;
  const quietPlace = nearAnchor === "声の近く" ? "その近く" : nearAnchor;
  const recent = splitList(fields.recent_phrases, "|").map(normalizeDetail);
  const detailUsesObject = detail.includes(object);
  const detailWithObject = detailUsesObject
    ? detail
    : pick(
        [
          `${object}のそばで、${detail}`,
          `${object}を目印にして、${detail}`,
          `${object}の向こうで、${detail}`,
          `${object}の近くで声が低くなると、${detail}`,
        ],
        variantIndex,
      );
  const softObjectLead = detailUsesObject ? "その気配を残したまま" : `${object}の気配を残したまま`;
  const closeObjectLead = detailUsesObject ? `${objectFacet}だけを近くに残して` : `${object}を近くに残して`;
  const sceneLead = pick(
    ["同じ場面で", "声の届く範囲で", "灯りを低くしたまま", "前の静けさの続きで", "音を増やさず"],
    variantIndex,
  );
  const focusOpenings = [
    `${sceneLead}、${detailWithObject}。`,
    `${detailWithObject}。`,
    `${softObjectLead}、${detail}。`,
    `suuの声が少し低くなるころ、${detailWithObject}。`,
    `${closeObjectLead}、${detail}。`,
    `${supportFacet}が静まるあいだ、${detailWithObject}。`,
  ];
  const focusSentence = focusOpenings[variantIndex % focusOpenings.length];
  const onsetBridges = [
    premise,
    companionRole,
    companionGesture,
    softThread,
    outcome,
    `${objectFacet}が一段低くなり、${quietPlace}の音だけが残ります。`,
    `${supportFacet}の近くで声が少し細くなり、同じ場面の中へ戻ります。`,
    `suuは${object}の近くで短く息を置き、次の音を急がせません。`,
    `${supportFacet}を目印に、suuは灯りと声の量をもう少しだけそろえます。`,
    nextOutcome,
  ];
  const taperBridges = [
    `${objectFacet}だけが残り、同じ場面はそれ以上広がりません。`,
    companionGesture,
    softThread,
    outcome,
    `${object}から離れた音は一つずつ小さくなります。`,
    `${quietPlace}で、suuの声は文を短くしていきます。`,
    `suuは声を急がせず、${objectFacet}だけをそっと確かめます。`,
    `${supportFacet}だけを残し、ほかの音はゆっくり薄くなります。`,
    `${supportObject}の近くで、suuは次の文を短いまま置きます。`,
    nextOutcome,
  ];
  const bridgeSurfaces = [
    `${simpleAnchor}の向こう`,
    `${object}のそば`,
    `${scene}の低いところ`,
    "声の近く",
    "息の間",
    "音の薄い端",
    "眠りの手前",
    "部屋の暗い角",
    "布の影の内側",
    "灯りの外側",
    "雨音の奥",
    "まぶたの裏",
  ];
  const onsetMotions = [
    "さっきより近く、低い灯りを小さく受け止めています",
    "まだ急がない場面として残ります",
    "声を急がせずに、同じ場所で待っています",
    "小さな変化だけを残して、ゆっくり平らになります",
    "呼吸の速さに合わせて、灯りの明るさを少し落とします",
    "聞こえるか聞こえないかの場所へ移ります",
  ];
  const taperMotions = [
    "もう追いかけなくていい遠さに置かれます",
    "声から少し離れて、眠りのほうへ寄ります",
    "形を減らしながら、同じ場面に残ります",
    "音の角を落として、ゆっくり暗さに混ざります",
    "言葉にならない長さで、そっとほどけます",
    "近いものを少なくして、聞こえ方だけを残します",
  ];
  const driftClosers = [
    "返事はいりません。",
    `${supportFacet}も、同じ場所で薄く残ります。`,
    "suuの声はここで短くなります。",
    "あとは音の余白だけが残ります。",
    `${objectFacet}だけが、音の余白に残ります。`,
    "続きは朝まで同じ場所に残ります。",
  ];
  const passageParts = [focusSentence];
  const usedInPassage = new Set([normalizeDetail(focusSentence)]);
  const staysVaried = (candidate: string) => {
    const combined = `${passageParts.join("")}${candidate}`;
    if (countOccurrences(combined, "輪郭") > 1) return false;
    if (countOccurrences(combined, "のそばで") > 2) return false;
    return objectPool.every((item) => countOccurrences(combined, item) <= 3);
  };
  const makeDerivedBridge = (phase: "onset" | "taper", offset: number) => {
    const motions = phase === "onset" ? onsetMotions : taperMotions;
    const surface = bridgeSurfaces[(variantIndex + offset) % bridgeSurfaces.length];
    const motion = motions[(Math.floor(variantIndex / 2) + offset) % motions.length];
    return `${surface}は、${motion}。`;
  };
  const pickSentence = (sentences: string[], offset: number, fallback: (offset: number) => string) => {
    const blocked = new Set(recent);
    for (let index = 0; index < sentences.length; index += 1) {
      const candidate = sentences[(offset + index) % sentences.length];
      const normalized = normalizeDetail(candidate);
      if (!blocked.has(normalized) && !usedInPassage.has(normalized) && staysVaried(candidate)) {
        usedInPassage.add(normalized);
        passageParts.push(candidate);
        return candidate;
      }
    }
    for (let index = 0; index < 48; index += 1) {
      const candidate = fallback(offset + index);
      const normalized = normalizeDetail(candidate);
      if (!blocked.has(normalized) && !usedInPassage.has(normalized) && staysVaried(candidate)) {
        usedInPassage.add(normalized);
        passageParts.push(candidate);
        return candidate;
      }
    }
    const candidate = fallback(offset + 97);
    usedInPassage.add(normalizeDetail(candidate));
    passageParts.push(candidate);
    return candidate;
  };

  if (input.phase === "drift") {
    const closer = pickSentence(
      driftClosers,
      input.continuationCount,
      (offset) => `ここから先は、${objectPool[offset % Math.max(1, objectPool.length)] ?? object}だけが残ります。`,
    );
    return passageParts.join("");
  }

  if (input.phase === "taper") {
    pickSentence(
      taperBridges,
      input.continuationCount,
      (offset) => makeDerivedBridge("taper", offset),
    );
    pickSentence(
      taperBridges,
      input.continuationCount + 3,
      (offset) => makeDerivedBridge("taper", offset + 7),
    );
    return passageParts.join("");
  }

  pickSentence(
    onsetBridges,
    input.continuationCount,
    (offset) => makeDerivedBridge("onset", offset),
  );
  pickSentence(
    onsetBridges,
    input.continuationCount + 3,
    (offset) => makeDerivedBridge("onset", offset + 7),
  );
  return passageParts.join("");
}

export function createInitialCompactState(input: {
  mode: AppMode;
  nightState: UserNightState;
}) {
  const frame = frames[input.nightState];
  const storySeed = initialStateCounter;
  initialStateCounter += 1;
  const scenes = [frame.scene, ...(frame.sceneAlternates ?? [])];
  const anchors = [frame.anchor, ...(frame.anchorAlternates ?? [])];
  const scene = pick(scenes, storySeed);
  const anchor = pick(anchors, Math.floor(storySeed / scenes.length));
  const motifs = rotate(frame.motifs, storySeed);
  const path = rotate(frame.path, storySeed);

  return [
    "story_contract=v2",
    `story_seed=${storySeed}`,
    `entry_mode=${input.mode}`,
    `story_title=${frame.title}`,
    `story_premise=${frame.premise}`,
    `companion_role=${frame.companionRole}`,
    `soft_thread=${frame.softThread}`,
    `scene=${scene}`,
    `anchor=${anchor}`,
    `story_objects=${rotate(frame.objects, storySeed).join("、")}`,
    `companion_gestures=${rotate(frame.gestures, storySeed).join(" | ")}`,
    `story_outcomes=${rotate(frame.outcomes, storySeed).join(" | ")}`,
    `motifs=${motifs.join("、")}`,
    `allowed_motion=${frame.allowedMotion}`,
    `story_path=${path.join(" -> ")}`,
    "forbidden=新しい主要人物、会話、事件、問題解決、回想、質問、急展開、強い感情",
    "story_step=0",
    "last_detail=まだ静かに始まっていない",
    "used_details=",
    "recent_phrases=",
    "last_talk=なし",
  ].join("\n");
}

export function createContinuityDirective(input: {
  compactState: string;
  mode: "talk" | "story" | "drift";
  phase: SessionPhase;
  continuationCount: number;
}) {
  const fields = parseCompactState(input.compactState);
  const step = readStoryStep(input.compactState);
  const nextStep = input.phase === "talk" ? step : step + 1;
  const focus = readNextStoryFocus(input.compactState);

  if (input.mode === "talk") {
    return [
      "Locale boundary: if locale=en, write natural English sleep narration and never copy Japanese compact_state text into the spoken output.",
      "会話は短く受け止めるだけ。解決策や分析を広げない。",
      "返答を促す質問は避け、眠りへ移る前提で終える。",
      `story_seed_scene=${fields.scene ?? "夜の小さな部屋"}`,
    ].join("\n");
  }

  const density =
    input.phase === "onset"
      ? "一つだけ小さな感覚を進める"
      : input.phase === "taper"
        ? "さらに情報量を減らし、出来事を増やさない"
        : "一文か二文で、音と余白だけに戻す";

  return [
    "Locale boundary: if locale=en, write natural English sleep narration and never copy Japanese compact_state text into the spoken output.",
    "次の物語生成では compact_state を絶対の設定として扱う。",
    `phase=${input.phase}`,
    `story_title=${fields.story_title ?? fields.scene ?? "静かな部屋"}`,
    `story_premise=${fields.story_premise ?? "小さな夜の場面を、眠りに向けて一つだけ進める。"}`,
    `companion_role=${fields.companion_role ?? "suuは声だけで、音と灯りを少しずつ小さくする。"}`,
    `soft_thread=${fields.soft_thread ?? "続きの場所は、朝まで静かに残る。"}`,
    `scene=${fields.scene ?? "夜の小さな部屋"}`,
    `anchor=${fields.anchor ?? "低い灯り"}`,
    `story_objects=${fields.story_objects ?? "低い灯り、静かな布、呼吸"}`,
    `companion_gestures=${fields.companion_gestures ?? "声の明るさを一段落とす"}`,
    `story_outcomes=${fields.story_outcomes ?? "同じ場面だけが静かに残る"}`,
    `motifs=${fields.motifs ?? "低い灯り、静かな雨、呼吸"}`,
    `allowed_motion=${fields.allowed_motion ?? "灯り、布、呼吸、雨音だけ"}`,
    `last_detail=${fields.last_detail ?? "まだ静かに始まっていない"}`,
    `next_focus=${focus.detail}`,
    `used_details=${focus.usedDetails.join(" | ") || "none"}`,
    `recent_phrases=${focus.recentPhrases.join(" | ") || "none"}`,
    `next_story_step=${nextStep}`,
    `continuation_index=${input.continuationCount}`,
    focus.source === "seed"
      ? `next_focusを起点にするが、同じ表現をそのまま読まず、前後の距離や質感も添える: ${focus.detail}`
      : `story_pathは使い切っている。next_focusのような隣接した新しい細部へ移る: ${focus.detail}`,
    density,
    input.phase === "drift"
      ? "一文か二文だけ。"
      : "二文から四文の、つながった短いpassageにする。各文を独立した箇条書きのようにしない。",
    "ただの抽象的な癒し文にしない。各passageにはstory_objectsの具体物を最低一つ入れる。",
    "物語の小さな因果を一つだけ入れる。story_outcomesを手がかりに、next_focusが変わる -> suuが声や灯りを少し整える -> soft_threadが残る。",
    "大きな場所移動、新しい主要人物、会話、回想、問題、用事、強い感情、質問を入れない。",
    "used_detailsやrecent_phrasesにある素材を言い換えて再使用しない。",
    "「Xが、Yします」の形を続けすぎない。文の主語、語順、長さを少しずつ変える。",
    "直前の文や導入を言い直さず、同じ場面の次の小さな変化だけを話す。",
  ].join("\n");
}

export function repairStoryCoherence(input: {
  text: string;
  transcript: LocalTranscript;
  mode: "talk" | "story" | "drift";
  phase: SessionPhase;
  continuationCount: number;
}) {
  if (input.mode === "talk") return { text: input.text, rewritten: false };

  const normalized = input.text.trim();
  if (!normalized || !forbiddenStoryPattern.test(normalized)) {
    return { text: input.text, rewritten: false };
  }

  return {
    text: createFallbackStoryText({
      compactState: input.transcript.compactState,
      phase: input.phase,
      continuationCount: input.continuationCount,
    }),
    rewritten: true,
  };
}

export function updateStoryCompactState(input: {
  compactState: string;
  text: string;
  phase: SessionPhase;
  mode: "talk" | "story" | "drift";
}) {
  const fields = parseCompactState(input.compactState);
  const step = readStoryStep(input.compactState);
  const nextStep = input.phase === "talk" ? step : step + 1;
  const lastDetail =
    input.phase === "talk"
      ? fields.last_detail ?? "まだ静かに始まっていない"
      : clampDetail(input.text);
  const lastTalk = input.phase === "talk" ? clampDetail(input.text) : fields.last_talk ?? "なし";
  const focus = input.phase === "talk" ? undefined : readNextStoryFocus(input.compactState);
  const usedDetails = input.phase === "talk"
    ? splitList(fields.used_details, "|")
    : appendUniqueLimited(
        splitList(fields.used_details, "|"),
        [focus?.detail, lastDetail].filter((item): item is string => Boolean(item)),
        48,
      );
  const recentPhrases = input.phase === "talk"
    ? splitList(fields.recent_phrases, "|")
    : appendUniqueLimited(splitList(fields.recent_phrases, "|"), phraseSeedsFromText(input.text), 96);

  return [
    "story_contract=v2",
    `story_seed=${fields.story_seed ?? "legacy"}`,
    `entry_mode=${fields.entry_mode ?? input.mode}`,
    `story_title=${fields.story_title ?? fields.scene ?? "静かな部屋"}`,
    `story_premise=${fields.story_premise ?? "小さな夜の場面を、眠りに向けて一つだけ進める。"}`,
    `companion_role=${fields.companion_role ?? "suuは声だけで、音と灯りを少しずつ小さくする。"}`,
    `soft_thread=${fields.soft_thread ?? "続きの場所は、朝まで静かに残る。"}`,
    `scene=${fields.scene ?? "夜の小さな部屋"}`,
    `anchor=${fields.anchor ?? "低い灯り"}`,
    `story_objects=${fields.story_objects ?? fields.motifs ?? "低い灯り、静かな布、呼吸"}`,
    `companion_gestures=${fields.companion_gestures ?? "声の明るさを一段落とす"}`,
    `story_outcomes=${fields.story_outcomes ?? "同じ場面だけが静かに残る"}`,
    `motifs=${fields.motifs ?? "低い灯り、静かな雨、呼吸"}`,
    `allowed_motion=${fields.allowed_motion ?? "灯り、布、呼吸、雨音だけ"}`,
    `story_path=${fields.story_path ?? "雨音が少し遠くなる -> 布の影がゆっくり動く -> 音の間が長くなる"}`,
    `forbidden=${fields.forbidden ?? "新しい主要人物、会話、事件、問題解決、回想、質問、急展開、強い感情"}`,
    `story_step=${nextStep}`,
    `last_detail=${lastDetail}`,
    `used_details=${usedDetails.join(" | ")}`,
    `recent_phrases=${recentPhrases.join(" | ")}`,
    `last_talk=${lastTalk}`,
  ].join("\n");
}
