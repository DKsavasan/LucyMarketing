/**
 * Reading the texts of a website: what is a whole sentence, a rating, a name or a price, and how a person would say it.
 * Facts come off a website as it is, so among them are legal notes, bad reviews, opening hours and full shop names. What may stand in an ad is in safe.ts.
 */
export const has = (list: string): RegExp => new RegExp(`(?<![\\p{L}\\p{N}])(?:${list})(?![\\p{L}\\p{N}])`, "iu");

/** Conditions, exclusions, money lending, safety notes and paperwork. True, and no reason to buy. */
export const SMALL_PRINT = has([
  "terms|conditions|t&cs?|t&c's|withdraw\\w*|right of withdrawal|statutory|liab\\w+|pursuant|subject to|unless|except\\w*|exclu\\w+|other than|otherwise|responsib\\w+|cancell?(?:ed|ation|ations|s)|eligib\\w+|regulations?|complian\\w+|requirements?|applicable",
  "(?:does|do|is|are|was|were|can) ?not (?:be )?(?:cover\\w*|includ\\w*|apply|valid|availab\\w*|refund\\w*|return\\w*|deliver\\w*|combin\\w*)|(?:isn|aren|doesn|don)['’]t (?:cover\\w*|includ\\w*|apply|valid|availab\\w*)|non-?(?:refundable|returnable)|unused|original (?:condition|packaging)|restocking",
  "warnings?|hazards?|must|required|anchored|allerg\\w+|side effects?|privacy|cookies?|vat|tax(?:es)?|customs|apr|financ\\w+|credit|loans?|instal?ments?|interest-free|points?|regular price|members (?:pay|get|only)|minimum (?:order|spend)\\w*|supplies last|stocks? lasts?|out of stock|back-?orders?|opening hours|(?:working|business) days?|werktage\\w*|jours ouvr\\w+|d[íi]as (?:h[áa]biles|laborables)|giorni lavorativi|werkdagen|i[sş] g[üu]n\\w*|customer (?:support|service) (?:centre|center|line)",
  "widerruf\\w*|agb|ausgeschlossen|ausgenommen|gilt nicht|zzgl|storn\\w+|bedingungen|mindestbestellwert|haftung\\w*|mwst",
  "r[ée]tractation|conditions g[ée]n[ée]rales|exclu\\w*|sous r[ée]serve|hors|annul\\w+|ne s['’]applique\\w* pas|tva",
  "desistimiento|condiciones|no se aplica\\w*|excepto|salvo|cancelaci\\w+|anulaci\\w+|iva|recesso|condizioni|escluso?\\w*|non si applica\\w*|annullament\\w+",
  "herroep\\w+|voorwaarden|uitgesloten|uitgezonderd|niet van toepassing|annuler\\w+|btw|arrependimento|condi[cç][oõ]es|exceto|n[aã]o se aplica\\w*",
  "cayma|ko[sş]ul\\w*|[sş]art\\w*|hari[cç]|ge[cç]erli de[gğ]il\\w*|iade edilmez|iptal\\w*|kdv|[åa]ngerr[äa]tt\\w*|fortrydelsesret\\w*|angrerett\\w*|villkor\\w*|vilk[åa]r\\w*|odst[ąa]pieni\\w*|regulamin\\w*|z wyj[ąa]tkiem",
].join("|"));
/** Something went wrong for somebody. */
export const FAULTS = has([
  "disappoint\\w*|broken?|broke|damaged?|defect\\w*|fault\\w*|sagg\\w*|sags?|uncomfortable|poor(?:ly)?|bad(?:ly)?|worst|worse|terrible|awful|horrible|complain\\w*|problems?|issues?|missing|delay\\w*|wast(?:e|ed|ing)|overpriced|flimsy|struggl\\w*|unfortunately|sadly|wrong|fail\\w*|scam|rude|leak(?:s|ed|ing|y)?|rust\\w*|loss|crack(?:s|ed)?|dent(?:s|ed)?|scratch\\w*|torn|stained|smell(?:s|ed|y)?|returned it|sent (?:it )?back|hard to|difficult|very different|lost|late",
  "schlecht\\w*|entt[äa]usch\\w*|kaputt\\w*|defekt\\w*|leider|mangelhaft\\w*|d[ée][çc]u\\w*|mauvais\\w*|cass[ée]\\w*|malheureusement|decepcion\\w*|desgraciadamente|rot[oa]s?|mal[oa]s?|p[ée]sim\\w*|delus\\w*|pessim\\w*|purtroppo|teleurgesteld\\w*|slecht\\w*|kapot|helaas|decepcionad\\w*|quebrad\\w*|infelizmente|k[öo]t[üu]\\w*|berbat\\w*|bozuk\\w*|k[ıi]r[ıi]k\\w*|maalesef|pi[sş]man\\w*",
].join("|"));
/** In a review even a "not" or a "but" usually carries a doubt. */
const DOUBT = has("not|never|no longer|but|however|although|though|except|only|wish|too|cheap|cheaply|(?:does|do|did|is|was|would|could|ca|wo)n['’]?t|cannot|nicht|aber|nie|pas|mais|jamais|pero|nunca|per[oò]|mai|niet|maar|nooit|por[ée]m|de[gğ]il|ama|fakat|hi[cç]");

/** Written about the business instead of to a buyer. */
export const REPORTED = has("says?|said|saying|describes?|described|claims?|states?|stated|lists?|listed|reports?|reported|mentions?|according to|reviewers?|is estimated|category|categories|web ?sites?|web ?page|(?:a|one) (?:buyer|customer|user|client|guest|student) (?:who|has|had|said|says|still|rated)|regular customers?|co-?workers?|checkout|details|read more|learn more|find out|click|see (?:our|the|page)|investors?|shareholders?");
/** An offer that ran out, or a date that was still far away when the sample ad is said to have run. */
export const DATED = has("until|till|valid|expir\\w+|ends (?:on|in|soon)|from now|today only|this (?:week|weekend|month)|last chance|limited time|black friday|cyber monday|(?:before|for|by) (?:christmas|easter|new year)|g[üu]ltig|bis zum|jusqu['’]au|valables?|hasta|v[áa]lid[oa]s?|fino al?|geldig|t\\/m|v[áa]lid[oa] at[ée]|kadar ge[cç]erli|son g[üu]n\\w*");
export const DATE = /\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{4}-\d{2}-\d{2}/;
/** "Opened its first shop in 1987", "was on three podcasts in 2025": news and history, not a reason to buy. "Since 1987" may stay. */
export const PAST = /(?<![\p{L}])(?:in|im|en|nel|em|år|w)\s+(?:(?:the year|jahre?|el año|l['’]an)\s+)?(?:19|20)\d{2}(?!\d|[.,]\d)|(?:19|20)\d{2}\s?(?:yılında|['’](?:de|da|te|ta)(?!\p{L}))/iu;
/** "Cheaper than Oakmere": a claim about somebody else, which platforms and courts both want proven. */
export const RIVAL = /\sthan\s+(?:at\s+|the\s+)?(?!I(?![\p{L}]))\p{Lu}|\p{L}er\s+als\s+(?:bei\s+|der\s+|die\s+|das\s+)?\p{Lu}|(?:[Pp]lus|[Mm]oins|[Mm][áa]s|[Mm]enos|[Mm]ais|[Pp]iù|[Mm]eno)\s[^.]*?\s(?:que|qu['’]|di|do que)\s*(?:chez\s+|en\s+)?\p{Lu}|\p{Lu}\p{L}+['’](?:den|dan|ten|tan)\s+daha\s|(?<!\p{L})(?:[Uu]nlike|[Cc]ompared (?:to|with))\s+\p{Lu}/u;
const CONTACT = /https?:|www\.|\S+@\S+\.\S+|\+?\d[\d\s().-]{8,}\d|\d{1,2}[:.]\d{2}\s*(?:to|until|bis|à|a|-|–)\s*\d{1,2}[:.]\d{2}/iu;
export const NORM = /(?<![\p{L}\p{N}])(?:EN|BS|ISO|DIN|ASTM|IEC)(?:\s(?:EN|ISO))?\s?\d{3,}/u;
/** "reviewerBooked", "spaceAnonymous", "end.Next": two parts of a page that ran together. */
const GLUED = /(?:review(?:er)?|stars?|verified|anonymous|buyer|customer)\p{Lu}|[.!?]\p{Lu}\p{Ll}|\p{Ll}{6,}\p{Lu}\p{Ll}{3,}|\d{2,}\p{Lu}\p{Ll}{2,}/u;
/** A remark that leans on the one before it. */
const FOLLOWS = /^(?:and|but|or|so|also|plus|because|then|however|they|those|which|und|aber|et|mais|y|pero|e|ma|en|maar|ve|ama)(?![\p{L}\p{N}])/iu;
/** A sentence that stops on one of these has lost its end. */
const DANGLING = /(?:[,:;(]|\.{2,}|…|(?<![\p{L}])(?:a|an|and|the|of|with|to|or|in|on|for|by|who|that|which|from|at|as|is|are|und|der|die|das|mit|f[üu]r|von|et|le|la|les|de|des|du|avec|pour|y|el|los|con|para|e|il|di|per|en|het|een|met|voor|ve|ile|i[cç]in))$/iu;
const EMOJI = /[\p{Extended_Pictographic}\p{Regional_Indicator}\u200d\ufe0f\u20e3]/gu;
/** Names of months in the languages brands write in, so "by 17 December" is a date in all of them. */
const MONTHS = new RegExp(`(?<![\\p{L}])(?:${[...new Set(["en", "de", "fr", "es", "it", "nl", "pt", "tr", "sv", "pl"].flatMap((l) => Array.from({ length: 12 }, (_, m) => new Intl.DateTimeFormat(l, { month: "long", timeZone: "UTC", day: "numeric" }).formatToParts(Date.UTC(2026, m, 1)).find((p) => p.type === "month")?.value ?? "").filter(Boolean)))].join("|")})(?![\\p{L}])`, "iu");
export const monthDay = (t: string): boolean => { const m = MONTHS.exec(t); return !!m && (/\d{1,2}(?:st|nd|rd|th|\.)?\s*(?:de\s+)?$/iu.test(t.slice(0, m.index)) || /^\s*\d{1,2}(?!\d)/u.test(t.slice(m.index + m[0].length))); };

/** How long a platform counts a text. Chinese, Japanese and Korean characters count twice on some, so they do here. */
export const letters = (t: string): number => [...new Intl.Segmenter("en", { granularity: "grapheme" }).segment(t)].length + (t.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu)?.length ?? 0);
export const wordsOf = (t: string): string[] => t.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const upperFirst = (t: string): string => t.replace(/^(["“'‘(]*)(\p{Ll})/u, (_, a: string, b: string) => a + b.toLocaleUpperCase());

/** One line, no emoji, no long dashes, no shouting. Nothing is cut. */
export function tidy(text: string): string {
  const t = text.replace(/[\u200b\u00ad\ufeff]/g, "").replace(EMOJI, "").replace(/\*{1,3}/g, "").replace(/\s+[—–]\s+/gu, ", ").replace(/—/g, ", ").replace(/\s+/g, " ").trim();
  return (t.match(/\p{L}{2,}/gu)?.length ?? 0) > 2 && /\p{Lu}/u.test(t) && !/\p{Ll}/u.test(t) ? upperFirst(t.toLowerCase()) : t;
}

const SHORT_FORMS = /(?:^|\s)(?:no|nr|st|mr|mrs|ms|dr|approx|incl|excl|inkl|min|max|ca|bzw|z\.\s?b|e\.g|i\.e|vs|etc|ave?)\.$/iu;
/** Whole sentences only. A last one without its full stop is left out when the text looks like it was cut off. */
export function sentencesOf(text: string): string[] {
  const out: string[] = [];
  for (const { segment } of new Intl.Segmenter("en", { granularity: "sentence" }).segment(tidy(text.replace(/\n+/g, ". ").replace(/([.!?:;,])\.\s/g, "$1 ")))) {
    const s = segment.trim(), last = out.at(-1);
    if (last && SHORT_FORMS.test(last)) out[out.length - 1] = `${last} ${s}`; else if (s) out.push(s);
  }
  return out.filter((s, n) => (n === 0 && out.length === 1 ? letters(s) <= 160 : true) && (/[.!?]["”’)]*$/u.test(s) || out.length === 1) && !DANGLING.test(s));
}
/** As it stands in running text. */
export const asSentence = (t: string): string => { const s = upperFirst(t.trim()); return /[.!?]["”’)]*$/u.test(s) ? s : `${s}.`; };
/** As it stands alone, large. */
export const asHeadline = (t: string): string => { const s = t.trim(); return upperFirst(/[.!?]\s/.test(s) ? s : s.replace(/(?<![.!?])\.$/u, "")); };

export const broken = (t: string): boolean => !t || /\.{3}|…|[|<>{}]|\*\*/.test(t) || GLUED.test(t) || DANGLING.test(t) || CONTACT.test(t);

export const GOOD = /(?<![\p{L}])(?:soft|smooth\w*|cosy|cozy|pretty|gorgeous|stunning|wonderful|charming|pleased|impressed|enjoy\w*|fun|useful|clever|spot on|works well|fits well|love\w*|great|good|best|better|easy|easily|perfect\w*|excellent|sturdy|solid|beautiful\w*|comfortabl\w*|comfy|(?:highly|would|can|definitely) recommend\w*|recommend (?:it|them|this|her|him)|quality|amazing|happy|worth|favou?rite|delicious|tasty|friendly|helpful|quick\w*|fast|still|finally|lovely|brilliant|fantastic|super|toll\w*|klasse|gut\w*|lecker\w*|freundlich\w*|parfait\w*|d[ée]licieu\w*|g[ée]nial\w*|excelente\w*|buen\w*|encant\w*|perfett\w*|ottim\w*|buon\w*|lekker\w*|geweldig\w*|[oó]tim\w*|harika\w*|m[üu]kemmel\w*|lezzetli\w*|g[üu]zel\w*)(?![\p{L}])/iu;
/** The sentences of a review worth repeating, the warmest first. None from a buyer whose stars we do not know: without them, "Great, if you like waiting" looks like praise. */
export function praiseIn(quote: string, rating: number | null, around = ""): string[] {
  const given = rating ?? starsIn(around) ?? starsIn(quote);
  if (given === null || given < 4) return [];
  const out = sentencesOf(quote.replace(/^["“”'‘’\s]+|["“”'‘’\s]+$/g, "")).filter((s) => !broken(s) && !FOLLOWS.test(s) && !/["“”]/.test(s) && wordsOf(s).length >= 3 && letters(s) >= 12 && !FAULTS.test(s) && !DOUBT.test(s) && !SMALL_PRINT.test(s) && !DATED.test(s) && !monthDay(s) && starsIn(s) === null);
  return out.sort((a, b) => Number(GOOD.test(b)) - Number(GOOD.test(a)));
}
/** A first name is worth showing. "Verified buyer" is not. */
export function nameIn(attribution: string | null | undefined): string | null {
  const t = attribution?.trim() ?? "";
  return /^\p{Lu}[\p{L}.'’-]*(?: \p{Lu}[\p{L}.'’-]*)?$/u.test(t) && letters(t) <= 24 && !/review|custom|buyer|anonym|verified|user|client|guest|kund|gast|m[üu][sş]teri|acheteu|google|trust|advisor|member|student|shopper/iu.test(t) ? t : null;
}

const num = (t: string): number => Number(t.replace(",", "."));
const PEOPLE = "customers?|people|buyers?|guests?|students?|learners?|clients?|members?|owners?|parents?|kund\\w+|g[äa]sten?|clientes?|clienti|m[üu][sş]teri\\w*";
const OUT_OF = new RegExp(`(?<![\\d.,])(\\d{1,2}(?:[.,]\\d{1,2})?)\\s*(?:stars?\\s*)?(?:out of|/|von|sur|su|de|van|av|na)\\s*(5|10)(?![\\d.,/]*\\d)(?!\\s*(?:of\\s+)?(?:our\\s+)?(?:${PEOPLE}))`, "iu");
export interface Rating { value: number; of: number }
/** A rating, whichever way it is written. "4 out of 5 customers" is something else. */
export function ratingIn(text: string): Rating | null {
  const given = OUT_OF.exec(text), turkish = /(?<!\d)(5|10)\s*(?:yıldız\s*)?üzerinden\s*(\d{1,2}(?:[.,]\d{1,2})?)/iu.exec(text);
  const r = given ? { value: num(given[1]!), of: Number(given[2]) } : turkish ? { value: num(turkish[2]!), of: Number(turkish[1]) } : null;
  if (r) return r.value <= r.of ? r : null;
  const plain = /(\d(?:[.,]\d{1,2})?)[\s-]*(?:stars?|sterne[n]?|[ée]toiles?|estrellas?|stelle|sterren|estrelas?|yıldız|stj[äa]rnor|gwiazd\w*)(?![\p{L}])/iu.exec(text) ?? /(?:rated|rating(?: of)?|bewertet mit|not[ée]e?)\s*(?:us\s*)?(\d(?:[.,]\d{1,2})?)(?![\d%])/iu.exec(text);
  return plain && num(plain[1]!) <= 5 ? { value: num(plain[1]!), of: 5 } : null;
}
const starsIn = (text: string): number | null => { const r = ratingIn(text); return r && (r.value / r.of) * 5; };
/** How many people that rating comes from. */
export function raters(text: string): number | null {
  const m = /(\d{1,3}(?:[.,'’\s]\d{3})+|\d+)\s*\+?\s*(?:\p{L}+\s+){0,2}?(?:reviews?|ratings?|customers?|people|buyers?|guests?|students?|learners?|clients?|bewertungen|kund\w+|g[äa]sten?|avis|rese[ñn]as|opiniones|valoraciones|recensioni|beoordelingen|avalia[cç][oõ]es|yorum\w*|de[gğ]erlendirme\w*|omd[öo]men|anmeldelser|opinii)(?![\p{L}])/iu.exec(text);
  return m ? Number(m[1]!.replace(/\D/g, "")) : null;
}

/* ---------- Names ---------- */

const SIZE = "(?:\\d+(?:[.,]\\d+)?\\s*(?:x|×)\\s*)*\\d+(?:[.,/]\\d+)?\\s*(?:cm|mm|m|km|ml|cl|dl|l|lt|litres?|liters?|g|gr|kg|mg|oz|lbs?|inch(?:es)?|in(?!\\s*\\d)|ft|″|”|\"|''|′|pcs|st[üu]ck|adet|pack|er[- ]?pack|w|v|mah|gb|tb)";
const SIZES = new RegExp(`(?<![\\p{L}\\p{N}])(?:(?:size|gr(?:ö|oe)(?:ß|ss)e|taille|talla|taglia|maat|beden)\\s+\\S+|${SIZE}|\\d+(?:[.,]\\d+)?(?:\\s*(?:x|×)\\s*\\d+(?:[.,]\\d+)?)+|(?:pack|set) of \\d+)(?![\\p{L}\\p{N}])`, "giu");
const LETTER_SIZE = /\s+(?:XXS|XS|S|M|L|XL|XXL|3XL|4XL)(?:\s*[/-]\s*(?:XXS|XS|S|M|L|XL|XXL))?$/u;
const CODE = /\s+#?(?:SKU[:\s-]*)?(?:\p{Lu}{1,5}-?\d{3,}|\d{5,})[\p{Lu}\d-]*$/u;
/** Furniture and clothes come in colours. A flat white does not. */
const MEASURED = /\d\s*(?:x|×|cm|mm|inch|″|"|'')|(?<![\p{L}])(?:size|gr(?:ö|oe)(?:ß|ss)e|taille|talla|taglia|maat|beden|XXS|XS|XL|XXL|3XL|4XL)(?![\p{L}])|\s[SML]$/iu;
const COLOURS = "black|white|off-white|grey|gray|red|blue|green|yellow|orange|pink|purple|brown|beige|cream|ivory|navy|silver|natural|transparent|multicolou?r\\w*|schwarz|wei[sß]s?|grau|rot|blau|gr[üu]n|gelb|rosa|braun|natur|noir|blanc|gris|rouge|bleu|vert|jaune|marron|negro|blanco|rojo|azul|verde|nero|bianco|grigio|rosso|zwart|wit|grijs|rood|blauw|groen|siyah|beyaz|gri|k[ıi]rm[ıi]z[ıi]|mavi|ye[sş]il|bej|lacivert";
const COLOUR_END = new RegExp(`(?:[\\s/-]+(?:(?:light|dark|deep|pale|matt?e?|hell|dunkel)[\\s-]?)?(?:${COLOURS}))+$`, "iu");
const JOINING = /\s+(?:of|with|for|in|by|from|and|aus|f[üu]r|mit|von|und|de|du|des|en|avec|pour|et|con|para|y|di|da|per|e|met|voor|van|com|ile|i[cç]in|ve|&|\+)\s+/iu;
/** The first words of a long name say how good it is, not what it is. */
const PUFF = /^(?:the|a|an|new|complete|ultimate|official|original|definitive|premium|full|all-new|das|der|die|le|la|les|el|los|il|lo|het)\s+(?=\S+\s+\S)/iu;
/** The longest product name that still reads like something a person says. */
const SAID = 30;

/** What a person calls the product: "Oak side table - natural 45x45 cm" is an oak side table. Cut only between words. */
export function sayName(name: string, brand = ""): string {
  const whole = tidy(name.replace(/&amp;/g, "&").replace(/&#39;|&rsquo;/g, "’").replace(/[®™©]/g, "")), solid = (t: string): boolean => /\p{L}{3,}/u.test(t) || /\p{L}\p{N}|\p{N}\p{L}/u.test(t);
  const parts = name.replace(/&amp;/g, "&").replace(/&#39;|&rsquo;/g, "’").replace(/[®™©]/g, "").split(/\s+[-–—|·•/]\s+|\s*[|;]\s*|,\s+|\s*[([{]/u).map((p) => tidy(p.replace(/[)\]}]+\s*$/u, ""))).filter(solid);
  const own = brand.trim().toLowerCase(), at = parts.findIndex((p) => p.toLowerCase() !== own), first = parts[at] ?? whole, next = parts[at + 1] ?? "";
  // "Harlow - Kitchen scissors" needs its second half: one word alone says nothing
  const head = at >= 0 && wordsOf(first).length === 1 && letters(first) < 12 && /^\p{L}[\p{L}\s'’-]*$/u.test(next) && wordsOf(next).length <= 3 && !COLOUR_END.test(` ${next}`) ? `${first} ${next}` : first;
  const [before = "", ...after] = head.split(/:\s+/u), tail = after.join(": ");
  let t = tail && solid(tail) && wordsOf(before).length < 2 ? tail : before || head;
  // "Oak shelf now £25 in store"
  const unpriced = t.split(new RegExp(`(?:\\s+(?:now|for|from|only|nur|ab|jetzt|d[èe]s|desde|da|vanaf))?\\s+(?=${MONEY.source})`, "iu"))[0]!;
  if (solid(unpriced)) t = unpriced;
  const sized = tidy(t.replace(SIZES, " ").replace(/^[\s,x×-]+|[\s,-]+$/gu, "")), smaller = solid(sized) ? sized.replace(LETTER_SIZE, "") : t;
  const measured = MEASURED.test(t);
  t = smaller;
  const bare = measured ? t.replace(COLOUR_END, "") : t.replace(CODE, "");
  if (solid(bare) && (measured || wordsOf(bare).length >= 2)) t = bare;
  while (letters(t) > SAID && PUFF.test(t)) t = t.replace(PUFF, "");
  if (letters(t) > SAID) {
    const at = [...t.matchAll(new RegExp(JOINING.source, "giu"))].map((m) => m.index).filter((n) => n > 0 && wordsOf(t.slice(0, n)).length >= 2 && letters(t.slice(0, n)) <= SAID);
    if (at.length) t = t.slice(0, at.at(-1));
    else if (letters(t) > SAID + 10) { const list = t.split(" "); while (list.length > 2 && letters(list.join(" ")) > SAID) list.pop(); while (list.length > 2 && DANGLING.test(list.join(" "))) list.pop(); t = list.join(" "); }
  }
  t = t.replace(/[\s,;:.&+-]+$/u, "");
  if (!solid(t)) return whole;
  return wordsOf(t).length > 1 && !/\p{Ll}/u.test(t) && /\p{Lu}{4,}/u.test(t) ? upperFirst(t.toLowerCase()) : upperFirst(t);
}

/* ---------- Prices ---------- */

const CURRENCIES = new Set(Intl.supportedValuesOf("currency")), SIGN = "(?:R\\$|CA\\$|A\\$|US\\$|[€$£¥₺₹₽₩₪₫฿₴₦]|z[łl]|K[čc]|kr\\.?|Ft|lei|TL|Fr\\.)";
const AMOUNT = "\\d{1,3}(?:[.,'’\\s\\u00a0]\\d{3})+(?:[.,]\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?";
const MONEY = new RegExp(`(?:${SIGN}|(?<![\\p{L}])[A-Z]{3}(?![\\p{L}]))\\s?(?:${AMOUNT})|(?:${AMOUNT})(?:\\s|\\u00a0)?(?:${SIGN}(?![\\p{L}])|[A-Z]{3}(?![\\p{L}]))`, "gu");
/** 1.299,00 and 1,299.00 are the same number. */
function amountOf(t: string): number {
  const d = t.replace(/[^\d.,]/g, ""), last = Math.max(d.lastIndexOf("."), d.lastIndexOf(",")), cents = last >= 0 && d.length - last - 1 < 3 ? d.slice(last + 1) : "";
  return Number(`${d.slice(0, cents ? last : d.length).replace(/\D/g, "")}.${cents || "0"}`);
}
/** Prices named in a text, written the way people write them. The same one twice counts once. */
export function pricesIn(text: string, language = "en"): string[] {
  const out = (text.match(MONEY) ?? []).flatMap((raw) => {
    const code = /[A-Z]{3}/.exec(raw)?.[0], value = amountOf(raw);
    if (!(value > 0) || (code && !CURRENCIES.has(code))) return [];
    if (code) return [new Intl.NumberFormat(language, { style: "currency", currency: code, currencyDisplay: "narrowSymbol", ...(Number.isInteger(value) ? { maximumFractionDigits: 0 } : {}) }).format(value).replace(/\u00a0/g, " ")];
    return [raw.replace(/([.,])00(?!\d)/, "").replace(/\u00a0/g, " ").trim()];
  });
  return [...new Set(out.map((p) => p.replace(/^(\D+)\s(?=\d)/u, (_, s: string) => (/^[€$£¥₺₹₽₩₪₫฿₴₦]$/u.test(s) ? s : `${s} `))))];
}
const PERIOD = /^\s*(?:\/|(?:a|an|per|pro|par|por|al|alla|à|je|each|every)\s)\s*(?:month|mo|year|yr|week|wk|day|night|hour|hr|session|class|lesson|seat|person|head|ticket|visit|box|bag|cup|kg|monat|jahr|woche|tag|nacht|stunde|mois|an|semaine|jour|nuit|heure|personne|s[ée]ance|mes|a[ñn]o|semana|d[íi]a|noche|hora|persona|clase|mese|anno|settimana|giorno|notte|ora|maand|jaar|dag|uur|persoon|ay|y[ıi]l|hafta|g[üu]n|saat|ki[sş]i|m[êe]s|ano|pessoa|m[åa]nad|[åa]r|vecka)(?![\p{L}])/iu;
/** "55.00 GBP" is £55, "starting at £33" is from £33 and £12 a month stays £12 a month. Null when the text holds no price or several. */
export function sayPrice(text: string | null | undefined, language = "en"): string | null {
  const t = tidy(text ?? ""), found = pricesIn(t, language), from = has("from|starting|starts|ab|d[èe]s|[àa] partir|desde|a partire|da|vanaf|ba[sş]layan|fr[åa]n").test(t);
  if (found.length !== 1) return null;
  const raw = (t.match(MONEY) ?? []).at(-1) ?? "", period = PERIOD.exec(t.slice(t.lastIndexOf(raw) + raw.length))?.[0].replace(/\s+/g, " ");
  if (period) return `${from && language.startsWith("en") ? "from " : ""}${found[0]}${period}`;
  if (from) return language.startsWith("en") ? `from ${found[0]}` : letters(t) <= 22 ? t : null;
  return found[0]!;
}

export const FREE = has("free|complimentary|no extra cost|gratis|kostenlos\\w*|kostenfrei\\w*|versandkostenfrei\\w*|gratuit\\w*|offerte?s?|gr[áa]tis|gratuit[oa]s?|[üu]cretsiz\\w*|bedava|fri(?:tt)?|ilmai\\w*|darmow\\w*|zdarma|ingyenes\\w*");
/** A cost hidden in a sentence about something free. */
export const COSTS = has("costs?|fees?|charges?|surcharge|kostet|co[ûu]te\\w*|cuesta\\w*|costa\\w*|kost");
const ENGLISH = /(?<![\p{L}])(?:the|and|with|your|you|for|from|are|is|that|this|can|our|it|has|have|its|their|every|what|who)(?![\p{L}])/giu;
/** Two small English words are enough to know. */
export const looksEnglish = (t: string): boolean => new Set((t.match(ENGLISH) ?? []).map((w) => w.toLowerCase())).size >= 2;
