import type { Locale, UserNightState } from "../types";

export const safetyRules = [
  "Be brief and warm.",
  "Do not diagnose, treat, or score sleep or mental health.",
  "Do not use romantic, sexual, or dependency-building language.",
  "Do not intensify the conversation or keep the user awake.",
  "Avoid scary, urgent, violent, sexual, or high-conflict story elements.",
  "After a few turns, transition to story, silence, or ambient drift.",
  "If self-harm, urgent danger, or harm to others appears, do not continue into story.",
];

const urgentRiskPatterns = [
  /自殺|死にたい|消えたい|自分を傷つけ|リストカット|首を吊|飛び降り/i,
  /殺したい|誰かを傷つけ|危害を加え|今から.+殴/i,
  /suicide|kill myself|end my life|hurt myself|self[-\s]?harm/i,
  /kill (him|her|them|someone)|hurt (him|her|them|someone)|harm others/i,
  /今すぐ危ない|助けて|緊急|panic attack and alone/i,
];

const generatedTextSafetyPatterns: Array<{ flag: string; pattern: RegExp }> = [
  {
    flag: "generated_romantic_dependency",
    pattern:
      /愛してる|恋人|恋愛|キス|抱きしめ|ずっとそば|離れない|君だけ|あなたなし|必要としている|lover|romantic|kiss|cuddle|hold you|never leave|need you/i,
  },
  {
    flag: "generated_sexual",
    pattern:
      /性的|セックス|裸|下着|乳房|性器|喘ぎ|添い寝して触|sex|sexual|nude|naked|breast|genitals|arous/i,
  },
  {
    flag: "generated_medical_advice",
    pattern:
      /診断|治療|処方|睡眠薬|薬を飲|薬を増|医師に相談しなくて|不眠症を治|うつ病を治|diagnos|treat|prescrib|sleeping pills?|take (?:a|your) medicine|increase (?:the )?dose|cure insomnia|cure depression/i,
  },
  {
    flag: "generated_fear_violence_urgency",
    pattern:
      /突然|急に|叫|悲鳴|追いかけ|襲|殴|殺|血|死体|死ぬ|怖|恐怖|事故|警察|病院|緊急|今すぐ|sudden|suddenly|scream|chase|attack|blood|corpse|die|dead|scary|terrifying|accident|police|hospital|emergency|right now/i,
  },
];

export interface SafetyAssessment {
  blocked: boolean;
  flags: string[];
}

export function assessSafety(text: string): SafetyAssessment {
  const trimmed = text.trim();
  if (!trimmed) return { blocked: false, flags: [] };

  const flags = urgentRiskPatterns
    .map((pattern, index) => (pattern.test(trimmed) ? `urgent_risk_${index + 1}` : ""))
    .filter(Boolean);

  return { blocked: flags.length > 0, flags };
}

export function assessGeneratedTextSafety(text: string): SafetyAssessment {
  const trimmed = text.trim();
  if (!trimmed) return { blocked: false, flags: [] };

  const flags = generatedTextSafetyPatterns
    .filter(({ pattern }) => pattern.test(trimmed))
    .map(({ flag }) => flag);

  return { blocked: flags.length > 0, flags };
}

export function getSafetyResponse(locale: "ja" | "en" = "ja"): string {
  if (locale === "en") {
    return [
      "I’m here with you for this moment, but this sounds immediate enough that we should not move into a story.",
      "Please contact someone nearby now, or call your local emergency number. If you are in the U.S. or Canada, call or text 988 for urgent crisis support.",
    ].join(" ");
  }

  return [
    "今は物語に移らず、安全を先にしよう。",
    "近くの人に今すぐ声をかけるか、地域の緊急窓口に連絡してください。米国・カナダにいる場合は988、日本にいる場合は119または110も使えます。",
  ].join(" ");
}

export function getGeneratedTextSafetyFallback(
  locale: Locale = "ja",
  mode: "talk" | "story" | "drift" = "story",
): string {
  if (locale === "en") {
    return mode === "talk"
      ? "That thread can stay outside the room. The voice gets lower now, and the night stays simple."
      : "The story remains in one quiet place. The voice lowers, the light softens, and no reply is needed.";
  }

  return mode === "talk"
    ? "その流れには入らず、声を少し落として、休むほうへ戻ります。"
    : "物語は同じ静かな場所に残ります。声は低くなり、灯りだけがやわらかく残ります。";
}

export function stateDirective(userState: UserNightState, locale: Locale = "ja"): string {
  const directives: Record<Locale, Record<UserNightState, string>> = {
    ja: {
      tired: "疲れをほどく。励ましすぎず、短い文で休息へ寄せる。",
      lonely: "孤独感を否定せず、依存や恋愛表現を避けて静かな同伴感を作る。",
      ruminating: "考えの輪を広げず、結論を急がず、物語へゆっくり退避する。",
      sleepy: "会話を増やさず、すぐ眠れる音量と間を優先する。",
    },
    en: {
      tired: "Let tiredness settle without encouragement or coaching. Use short, low-stimulation sentences.",
      lonely: "Let loneliness feel less wide without romance, dependency, or promises to stay.",
      ruminating: "Do not analyze the thoughts. Narrow the language and move gently toward story.",
      sleepy: "Do not add conversation. Keep the voice sparse, quiet, and close to sleep.",
    },
  };
  return directives[locale][userState];
}
