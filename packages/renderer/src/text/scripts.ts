/** Scripts whose words are not separated by spaces, so lines may break between segments. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
const RTL = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;
const ALPHABETIC = /[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}]/u;

export interface FallbackFont {
  sans: string;
  serif: string;
  /** Fetch only the characters in use: the complete font weighs megabytes. */
  subset: boolean;
}

const SCRIPT_FONTS: [RegExp, FallbackFont][] = [
  [/[\p{Script=Hiragana}\p{Script=Katakana}]/u, { sans: "Noto Sans JP", serif: "Noto Serif JP", subset: true }],
  [/\p{Script=Hangul}/u, { sans: "Noto Sans KR", serif: "Noto Serif KR", subset: true }],
  [/[\p{Script=Han}　-〿＀-￯]/u, { sans: "Noto Sans SC", serif: "Noto Serif SC", subset: true }],
  [/\p{Script=Arabic}/u, { sans: "Noto Sans Arabic", serif: "Noto Naskh Arabic", subset: false }],
  [/\p{Script=Hebrew}/u, { sans: "Noto Sans Hebrew", serif: "Noto Serif Hebrew", subset: false }],
  [/\p{Script=Thai}/u, { sans: "Noto Sans Thai", serif: "Noto Serif Thai", subset: false }],
  [/\p{Script=Lao}/u, { sans: "Noto Sans Lao", serif: "Noto Serif Lao", subset: false }],
  [/\p{Script=Khmer}/u, { sans: "Noto Sans Khmer", serif: "Noto Serif Khmer", subset: false }],
  [/\p{Script=Myanmar}/u, { sans: "Noto Sans Myanmar", serif: "Noto Serif Myanmar", subset: false }],
  [/\p{Script=Devanagari}/u, { sans: "Noto Sans Devanagari", serif: "Noto Serif Devanagari", subset: false }],
  [/\p{Script=Bengali}/u, { sans: "Noto Sans Bengali", serif: "Noto Serif Bengali", subset: false }],
  [/\p{Script=Gujarati}/u, { sans: "Noto Sans Gujarati", serif: "Noto Serif Gujarati", subset: false }],
  [/\p{Script=Gurmukhi}/u, { sans: "Noto Sans Gurmukhi", serif: "Noto Serif Gurmukhi", subset: false }],
  [/\p{Script=Tamil}/u, { sans: "Noto Sans Tamil", serif: "Noto Serif Tamil", subset: false }],
  [/\p{Script=Telugu}/u, { sans: "Noto Sans Telugu", serif: "Noto Serif Telugu", subset: false }],
  [/\p{Script=Kannada}/u, { sans: "Noto Sans Kannada", serif: "Noto Serif Kannada", subset: false }],
  [/\p{Script=Malayalam}/u, { sans: "Noto Sans Malayalam", serif: "Noto Serif Malayalam", subset: false }],
  [/\p{Script=Sinhala}/u, { sans: "Noto Sans Sinhala", serif: "Noto Serif Sinhala", subset: false }],
  [/\p{Script=Georgian}/u, { sans: "Noto Sans Georgian", serif: "Noto Serif Georgian", subset: false }],
  [/\p{Script=Armenian}/u, { sans: "Noto Sans Armenian", serif: "Noto Serif Armenian", subset: false }],
  [/\p{Script=Ethiopic}/u, { sans: "Noto Sans Ethiopic", serif: "Noto Serif Ethiopic", subset: false }],
  [ALPHABETIC, { sans: "Noto Sans", serif: "Noto Serif", subset: false }],
  [/\p{Extended_Pictographic}/u, { sans: "Noto Emoji", serif: "Noto Emoji", subset: true }],
  [/[\p{S}\p{P}]/u, { sans: "Noto Sans Symbols 2", serif: "Noto Sans Symbols 2", subset: false }],
];

/** Fonts that together cover some characters, most specific script first. Han text with kana is treated as Japanese. */
export function fallbackFontsFor(characters: string, context: string): FallbackFont[] {
  const found: FallbackFont[] = [];
  let rest = [...characters];
  for (const [pattern, font] of SCRIPT_FONTS) {
    if (font.sans === "Noto Sans SC" && found.some((f) => f.sans === "Noto Sans JP" || f.sans === "Noto Sans KR")) continue;
    const covers = rest.some((c) => pattern.test(c)) || (font.sans === "Noto Sans JP" && pattern.test(context) && rest.some((c) => UNSPACED.test(c)));
    if (!covers) continue;
    found.push(font);
    rest = rest.filter((c) => !pattern.test(c));
  }
  return found;
}

export const isAlphabetic = (character: string): boolean => ALPHABETIC.test(character);

/** Direction of the first letter, as browsers do for dir="auto". */
export function isRtl(text: string): boolean {
  for (const c of text) {
    if (RTL.test(c)) return true;
    if (/\p{L}/u.test(c)) return false;
  }
  return false;
}

export interface Token {
  text: string;
  /** A space separates this token from the one before it on the same line. */
  space: boolean;
}

const segmenter = new Intl.Segmenter(undefined, { granularity: "word" });

/** Places where a line may break. Closing punctuation never starts a line and opening punctuation never ends one. */
export function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  for (const word of text.trim().split(/[^\S  ]+/u).filter(Boolean)) {
    if (!UNSPACED.test(word)) {
      tokens.push({ text: word, space: tokens.length > 0 });
      continue;
    }
    let first = true;
    let opening = "";
    for (const { segment } of segmenter.segment(word)) {
      const previous = tokens[tokens.length - 1];
      // Japanese particles belong to the word before them, so a line never opens with one.
      if (!first && previous && (/^[\p{Pe}\p{Pf}\p{Po}ー々ぁぃぅぇぉっゃゅょァィゥェォッャュョ]/u.test(segment) || /^\p{Script=Hiragana}{1,2}$/u.test(segment))) {
        previous.text += opening + segment;
        opening = "";
        continue;
      }
      if (/^[\p{Ps}\p{Pi}]$/u.test(segment)) {
        opening += segment;
        continue;
      }
      tokens.push({ text: opening + segment, space: first && tokens.length > 0 });
      opening = "";
      first = false;
    }
    if (opening) tokens.push({ text: opening, space: false });
  }
  return tokens;
}
