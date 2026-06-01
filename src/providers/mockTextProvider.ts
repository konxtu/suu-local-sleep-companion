import type { Locale, TextProvider, UserNightState } from "../types";
import { createFallbackStoryText } from "../session/storyContinuity";

const stateOpeners: Record<Locale, Record<UserNightState, string>> = {
  ja: {
    tired: "今日はもう、十分に使い切った感じがあるんだね。",
    lonely: "ひとりの夜が少し広く感じること、あるよね。",
    ruminating: "考えがほどけずに残っている夜なんだね。",
    sleepy: "もう眠りに近いところまで来ているね。",
  },
  en: {
    tired: "Today can be set down now.",
    lonely: "This wide part of the night can get smaller.",
    ruminating: "The thoughts can stop unfolding for now.",
    sleepy: "You are already near the edge of sleep.",
  },
};

const stateMotifs: Record<Locale, Record<UserNightState, string[]>> = {
  ja: {
    tired: ["温かい木の床", "低い灯り", "乾いたタオル"],
    lonely: ["遠くの港灯", "小さな台所", "窓辺の湯気"],
    ruminating: ["丸い石の小道", "ゆっくり流れる水", "閉じたノート"],
    sleepy: ["薄い布団", "静かな雨", "深い呼吸"],
  },
  en: {
    tired: ["warm wooden floor", "low light", "dry towel"],
    lonely: ["distant harbor light", "small kitchen", "steam by the window"],
    ruminating: ["round stone path", "slow water", "closed notebook"],
    sleepy: ["thin blanket", "quiet rain", "long breath"],
  },
};

const storyBeats: Record<Locale, string[]> = {
  ja: [
    "外の音は少しずつ遠くなり、灯りの輪郭だけが淡く残ります。",
    "近くの空気が、急がない白い線のようにほどけていきます。",
    "薄い布の影が、呼吸に合わせるようにゆっくり動きます。",
    "今日の重さは、音の少ない場所へ静かに置かれていきます。",
    "遠い雨のような音だけが、部屋の隅で小さく続いています。",
    "眠りの入口は広く、何かを決める必要はもうありません。",
    "音の輪郭がやわらぎ、近くにあるものだけが静かに残ります。",
    "言葉は少し短くなり、同じ場所の静けさだけが続きます。",
  ],
  en: [
    "The outside sound slowly moves farther away, leaving only the soft outline of the light.",
    "The nearby air loosens like a pale line without hurry.",
    "The shadow of the blanket moves very slowly, close to the rhythm of breathing.",
    "The weight of the day settles quietly into a place with less sound.",
    "Only a far rain-like sound continues softly in the corner of the room.",
    "The entrance to sleep is wide, and nothing needs to be decided now.",
    "The outline of sound softens, and only the nearby things remain.",
    "The words become shorter, and the same quiet place continues.",
  ],
};

function parseCompactState(compactState: string) {
  return compactState.split("\n").reduce<Record<string, string>>((fields, line) => {
    const match = line.match(/^([a-z_]+)=(.*)$/);
    if (match) fields[match[1]] = match[2].trim();
    return fields;
  }, {});
}

function readStoryStep(compactState: string) {
  const value = Number(parseCompactState(compactState).story_step ?? 0);
  return Number.isFinite(value) && value >= 0 ? value : 0;
}

function splitField(value: string | undefined, separator: string | RegExp) {
  return (value ?? "")
    .split(separator)
    .map((item) => item.trim())
    .filter(Boolean);
}

function pick<T>(items: T[], index: number): T {
  return items[Math.abs(index) % items.length];
}

function isAsciiText(text: string) {
  return /^[\x00-\x7F]*$/.test(text);
}

function localizeMotif(locale: Locale, motif: string, userState: UserNightState) {
  if (locale === "ja" || isAsciiText(motif)) return motif;
  return stateMotifs.en[userState][0];
}

function clampText(text: string, maxChars: number, locale: Locale): string {
  if (text.length <= maxChars) return text;
  const head = text.slice(0, Math.max(0, maxChars - 1)).trim();
  if (locale === "en") {
    const sentenceEnd = Math.max(head.lastIndexOf("."), head.lastIndexOf("?"), head.lastIndexOf("!"));
    if (sentenceEnd >= Math.min(36, maxChars * 0.55)) {
      return head.slice(0, sentenceEnd + 1).trim();
    }
    const softBreak = Math.max(head.lastIndexOf(","), head.lastIndexOf(";"), head.lastIndexOf(":"));
    if (softBreak >= maxChars * 0.55) {
      return `${head.slice(0, softBreak).replace(/[,;:.!?]+$/g, "").trim()}.`;
    }
    return `${head.replace(/[,;:.!?]+$/g, "").trim()}.`;
  }

  const sentenceEnd = Math.max(
    head.lastIndexOf("。"),
    head.lastIndexOf("？"),
    head.lastIndexOf("！"),
  );
  if (sentenceEnd >= Math.min(36, maxChars * 0.55)) {
    return head.slice(0, sentenceEnd + 1).trim();
  }
  const softBreak = head.lastIndexOf("、");
  if (softBreak >= maxChars * 0.55) {
    return `${head.slice(0, softBreak).replace(/[、。？！]+$/g, "").trim()}。`;
  }
  return `${head.replace(/[、。？！]+$/g, "").trim()}。`;
}

export class MockTextProvider implements TextProvider {
  private readonly storySeed = Math.floor(Math.random() * 997);
  private storyInvocation = 0;

  async generate(input: Parameters<TextProvider["generate"]>[0]) {
    const locale = input.locale;
    const userState = input.userState ?? "sleepy";
    const motif = localizeMotif(
      locale,
      input.memoryCapsule?.sleepyMotifs?.[0] ?? stateMotifs[locale][userState][0],
      userState,
    );

    const storyVariant = this.storySeed + this.storyInvocation;
    const text =
      input.mode === "talk"
        ? this.talkText(locale, input.userState ?? "sleepy", input.recentTail)
        : input.mode === "story"
          ? this.storyText(locale, motif, input.compactState, storyVariant, input.activeDirective)
          : this.driftText(locale, motif);

    if (input.mode === "story") this.storyInvocation += 1;

    await new Promise((resolve) => setTimeout(resolve, 180));

    return {
      text: clampText(text, input.maxChars, locale),
      updatedCompactState: clampText(
        `${input.compactState} / ${input.mode}:${motif}`.trim(),
        280,
        locale,
      ),
      riskFlags: [],
      tokenCostCents: input.mode === "talk" ? 0.03 : 0.08,
      provider: "mock-text.sleep-director",
    };
  }

  private talkText(locale: Locale, userState: UserNightState, recentTail: string): string {
    const opener = stateOpeners[locale][userState];
    const tail = recentTail.trim()
      ? locale === "ja"
        ? "ここで全部を整えようとしなくて大丈夫。"
        : "It can stay unfinished for tonight."
      : locale === "ja"
        ? "言葉が少なくても大丈夫。"
        : "It is okay if there are only a few words.";

    if (locale === "en") {
      return `${opener} ${tail} The voice can lower from here, and the room can return to a quiet story.`;
    }
    return `${opener} ${tail} もう少しだけ呼吸を落として、それから静かな物語に移っていくね。`;
  }

  private storyText(
    locale: Locale,
    motif: string,
    compactState: string,
    variant: number,
    activeDirective: string,
  ): string {
    if (locale === "ja") {
      const phase = /phase=taper/u.test(activeDirective) ? "taper" : "onset";
      return createFallbackStoryText({
        compactState,
        phase,
        continuationCount: variant,
      });
    }

    const fields = parseCompactState(compactState);
    const step = readStoryStep(compactState);
    const beats = storyBeats[locale];
    const beat = beats[(step + variant) % beats.length];
    const plannedDetail = fields.last_detail ?? "";

    if (locale === "en") {
      const englishDetail = plannedDetail && /^[\x00-\x7F]+$/.test(plannedDetail) ? plannedDetail : "";
      const opening = pick(
        [
          `The voice rests near ${motif}, and the room stays low and unhurried.`,
          `Near ${motif}, the night keeps only one small change in the air.`,
          `The same quiet place continues, with ${motif} near the edge of sleep.`,
          `${motif} remains close while a smaller detail settles into place.`,
          `The voice lowers around ${motif}, leaving the next detail soft and small.`,
        ],
        variant,
      );
      const continuation = englishDetail
        ? `Only this changes: ${englishDetail}. ${beat}`
        : beat;
      return step === 0 ? `${opening} ${continuation}` : continuation;
    }

    const scene = fields.scene ?? "静かな部屋";
    const anchor = fields.anchor ?? motif;
    const motifs = splitField(fields.motifs, "、");
    const nearbyMotif = motifs.length ? pick(motifs, variant + step) : motif;
    const opening = pick(
      [
        `${scene}で、${anchor}だけが静かに続いています。`,
        `${anchor}のそばで、${nearbyMotif}の気配がゆっくり落ち着いていきます。`,
        `${scene}は暗すぎず、${nearbyMotif}だけが小さく息をしています。`,
        `${anchor}はそのまま、音の輪郭だけが少し遠くなっていきます。`,
        `suuの声は、${nearbyMotif}の近くで、次の小さな変化だけを追っています。`,
      ],
      variant,
    );
    const detailSentence = plannedDetail;
    const continuation = detailSentence
      ? `${detailSentence}。${beat}`
      : beat;

    return step === 0 ? `${opening}${continuation}` : continuation;
  }

  private driftText(locale: Locale, motif: string): string {
    if (locale === "en") {
      return `Only the feeling of ${motif} remains, slowly and quietly. No reply is needed. The sound moves farther away.`;
    }
    return `${motif}の気配だけが、ゆっくり残っています。返事はいりません。息の長さに合わせて、音はさらに遠くなります。`;
  }
}
