import { COSTS, FREE, has, pricesIn, tidy, wordsOf } from "./selling.ts";

/**
 * What a shop promises, read from its own sentence and said again in one fixed form. It only counts when every word of the sentence is one we know, so
 * a condition we cannot read ("if the bottle is dropped", "to members", "on the frame") always leads to no promise at all instead of a wrong one.
 */
interface Saying {
  delivery: (what: string, over: string | null) => string; days: (n: number, unit: string) => string; guarantee: (n: number, unit: "year" | "month", word: string) => string;
  rating: (value: string, of: number, count: string) => string[];
}
const many = (count: string, value: string, sep: string, of: number, word: string): string[] => [`${value} ${sep} ${of}, ${count} ${word}`];
const SAYINGS: Record<string, Saying> = {
  en: { delivery: (what, over) => `Free ${what}${over ? ` over ${over}` : ""}`, days: (n, unit) => `${n} ${unit}s to change your mind`, guarantee: (n, unit, word) => `${n} ${unit} ${word}`, rating: (v, of, n) => [`Rated ${v} out of ${of} from ${n} reviews`, `Rated ${v} from ${n} reviews`] },
  de: { delivery: (_, over) => `Kostenloser Versand${over ? ` ab ${over}` : ""}`, days: (n) => `${n} Tage Rückgaberecht`, guarantee: (n, u) => `${n} ${u === "year" ? "Jahre" : "Monate"} Garantie`, rating: (v, of, n) => many(n, v, "von", of, "Bewertungen") },
  fr: { delivery: (_, over) => `Livraison offerte${over ? ` dès ${over}` : ""}`, days: (n) => `${n} jours pour changer d'avis`, guarantee: (n, u) => `${n} ${u === "year" ? "ans" : "mois"} de garantie`, rating: (v, of, n) => many(n, v, "sur", of, "avis") },
  es: { delivery: (_, over) => `Envío gratis${over ? ` desde ${over}` : ""}`, days: (n) => `${n} días para cambiar de opinión`, guarantee: (n, u) => `${n} ${u === "year" ? "años" : "meses"} de garantía`, rating: (v, of, n) => many(n, v, "de", of, "opiniones") },
  it: { delivery: (_, over) => `Spedizione gratuita${over ? ` da ${over}` : ""}`, days: (n) => `${n} giorni per cambiare idea`, guarantee: (n, u) => `${n} ${u === "year" ? "anni" : "mesi"} di garanzia`, rating: (v, of, n) => many(n, v, "su", of, "recensioni") },
  nl: { delivery: (_, over) => `Gratis verzending${over ? ` vanaf ${over}` : ""}`, days: (n) => `${n} dagen bedenktijd`, guarantee: (n, u) => `${n} ${u === "year" ? "jaar" : "maanden"} garantie`, rating: (v, of, n) => many(n, v, "van", of, "beoordelingen") },
  pt: { delivery: (_, over) => `Envio grátis${over ? ` a partir de ${over}` : ""}`, days: (n) => `${n} dias para mudar de ideias`, guarantee: (n, u) => `${n} ${u === "year" ? "anos" : "meses"} de garantia`, rating: (v, of, n) => many(n, v, "de", of, "avaliações") },
  tr: { delivery: (_, over) => (over ? `${over} üzeri ücretsiz kargo` : "Ücretsiz kargo"), days: (n) => `${n} gün iade hakkı`, guarantee: (n, u) => `${n} ${u === "year" ? "yıl" : "ay"} garanti`, rating: (v, of, n) => [`${of} üzerinden ${v}, ${n} yorum`] },
};
const sayingOf = (language: string): Saying | undefined => SAYINGS[language.slice(0, 2).toLowerCase()];

const words = (list: string): ReadonlySet<string> => new Set(list.split(/\s+/));
const DELIVERY = words(`free fast quick standard home delivery deliveries deliver delivered delivers shipping ships postage click collect collection pick up pickup to on all every any each your order orders over above from for of we our offer get enjoy is are the a an with and in store stores shop shops when you spend or more worldwide nationwide next day same
  kostenloser kostenlose kostenfreie kostenfreier kostenlos gratis versand versandkostenfrei versandkostenfreie lieferung ab über alle bestellungen bestellung jede wir liefern ist die der
  livraison offerte gratuite dès de à partir pour toute toutes commande commandes la est les
  envío envio gratis gratuito desde en todos los pedidos el para pedido compras superiores a
  spedizione gratuita partire da su tutti gli ordini per oltre è
  verzending vanaf bij bestellingen boven op bestelling frete entrega grátis em todas as encomendas acima
  ücretsiz kargo üzeri üzerinde alışverişlerde siparişlerde tüm tl`);
const RETURNS = words(`return returns returned back send it try at home the a an full refund money within up to for in you your can be have we give all any every product products item items order orders change mind day days night nights week weeks month months free easy guarantee guaranteed with our is are
  rückgabe rückgaberecht zurück geld garantie tage tagen innerhalb von umtausch und jours pour changer d avis retour retours gratuits sous satisfait ou remboursé días para cambiar de opinión devoluciones devolución gratis en
  giorni per cambiare idea reso resi gratuito entro dagen bedenktijd retourneren binnen dias devolução grátis até gün içinde iade hakkı ücretsiz`);
const GUARANTEE = words(`a an the with comes come has have is are covered by for of on every each all our your we give you get it its full year years month months lifetime guarantee guaranteed guarantees warranty product products item items
  jahre jahren monate monaten garantie auf alle jede jeden jedes mit ans mois de garantie sur tous toutes nos produits años meses garantía en todos los productos con anni mesi di garanzia su tutti i prodotti jaar maanden op alle producten anos garantia em todos os yıl ay garanti garantili tüm ürünlerde`);
const OFFER = words(`save get take buy off your you first next order orders every each any all everything bundle set pair second third extra free half price one two three four five and with the a an of for on when is are quote quotes estimate estimates consultation call callout visit trial sample samples lesson class session tasting fitting
  anfahrt beratung erstberatung angebot kostenvoranschlag probestunde ist sind die der das devis essai
    rabatt auf deine ihre erste ersten bestellung alles alle spare sparen gratis kostenlos zum zur jede jeden zweite zweiter de réduction remise sur votre première commande tout offert offerte gratuit gratuite le la les un une deuxième descuento en tu su primera compra pedido todo segunda segundo sconto sul primo ordine tutto korting op je eerste alles desconto na sua primeira encomenda tudo ilk siparişte siparişinizde`);

/** Everything the sentence says is a word we know, a number, a price or the name of what is sold. */
const knownIn = (t: string, list: ReadonlySet<string>, names: ReadonlySet<string>): boolean => wordsOf(t.replace(/\bof (?:purchase|buying|delivery)\b/gi, "")).every((w) => list.has(w) || names.has(w) || names.has(w.replace(/s$/u, "")) || /^\d/.test(w));
const WHOLE = has("every|each|all|any|jede[rnms]?|alle|tou(?:s|tes)|chaque|tod[oa]s|cada|tutt[ie]|ogni|elke|t[üu]m|her");
const OVER = has("over|above|from|spend|ab|[üu]ber|d[èe]s|partir|desde|superiores|partire|oltre|vanaf|boven|acima|[üu]zeri(?:nde)?");
const LENGTH = /(\d+)[\s-]*(days?|nights?|weeks?|months?|years?|tagen?|monaten?|jahren?|jours|mois|ans|d[íi]as|meses|a[ñn]os|giorni|mesi|anni|dagen|maanden|jaar|anos|g[üu]n|ay|y[ıi]l)(?!\p{L})/giu;
const UNIT: [RegExp, "day" | "night" | "week" | "month" | "year"][] = [[/^night/i, "night"], [/^week/i, "week"], [/^(?:mon|mois|mes|maand|ay)/i, "month"], [/^(?:y|jahr|an|a[ñn]o|jaar)/i, "year"], [/./, "day"]];
/** One length of time, or none when the sentence names several. */
function lengthIn(t: string): { n: number; unit: "day" | "night" | "week" | "month" | "year" } | null {
  const all = [...t.matchAll(LENGTH)];
  return all.length === 1 && (t.match(/\d+/g) ?? []).length === 1 ? { n: Number(all[0]![1]), unit: UNIT.find(([r]) => r.test(all[0]![2]!))![1] } : null;
}

export interface PromiseAsk { kind: string; text: string; language: string; /** Words of the product's and the brand's own name. */ names: ReadonlySet<string>; /** What the brand sells, in its own words. */ trade: ReadonlySet<string> }
/** The promise in this fact, in the language of the ads. Null when there is none, or when it comes with anything we do not understand. */
export function promiseIn({ kind, text, language, names, trade }: PromiseAsk): string | null {
  const say = sayingOf(language), t = tidy(text).replace(/[.!]+$/u, "");
  if (!say) return null;
  const english = language.startsWith("en"), prices = pricesIn(t, language), length = lengthIn(t);
  if (kind === "delivery" || (kind === "offer" && /(?<!\p{L})(?:delivery|shipping|postage|versand|livraison|env[íi]o|spedizione|verzending|frete|kargo)(?!\p{L})/iu.test(t))) {
    if (!knownIn(t.replace(/(?:[€$£¥₺]|\p{Lu}{3})\s?\d[\d.,]*|\d[\d.,]*\s?(?:[€$£¥₺]|\p{Lu}{3}|TL|kr)/gu, " "), DELIVERY, NOTHING) || prices.length > 1 || COSTS.test(t) || (prices.length === 1 && !OVER.test(t)) || (prices.length === 0 && /\d/.test(t))) return null;
    const what = /click (?:and|&) collect/i.test(t) ? "click and collect" : /shipping|ships/i.test(t) ? "shipping" : "delivery", quick = english ? /(?<!\p{L})(next|same)[- ]day/iu.exec(t)?.[1]?.toLowerCase() : undefined;
    if (!FREE.test(t)) return quick && prices.length === 0 ? `${quick === "next" ? "Next" : "Same"}-day ${what}` : null;
    return say.delivery(quick ? `${quick}-day ${what}` : what, prices[0] ?? null);
  }
  if ((kind === "returns" || kind === "guarantee" || kind === "offer") && length && !["year", "month"].includes(length.unit) && knownIn(t, RETURNS, names) && /return|send|try|mind|money[- ]back|r[üu]ckgabe|zur[üu]ck|umtausch|changer|retour|rembours|cambiar|devoluci|cambiare|res[oi]|bedenktijd|devolu[çc]|iade/iu.test(t)) {
    // Two weeks is what the law already gives. Less than that is no argument
    if (length.n * (length.unit === "week" ? 7 : 1) < 14 || (!english && length.unit !== "day")) return null;
    return english && /money[- ]back guarantee/i.test(t) ? `${length.n} ${length.unit} money back guarantee` : say.days(length.n, length.unit);
  }
  if (kind === "guarantee" && knownIn(t, GUARANTEE, names)) {
    const word = /warranty/i.test(t) ? "warranty" : "guarantee";
    if (english && !/\d/.test(t) && /(?<!\p{L})lifetime (?:guarantee|warranty)/iu.test(t)) return `Lifetime ${word}`;
    return length && (length.unit === "year" || length.unit === "month") && /guarant|warranty|garant|garanz/iu.test(t) && (english || length.n > 1) ? say.guarantee(length.n, length.unit, word) : null;
  }
  const sold = new Set([...names, ...trade]);
  // "On every repair" is said with the repair in it, because a guarantee on one thing must not read as one on everything
  if (kind === "guarantee") return length && WHOLE.test(t) && knownIn(t, GUARANTEE, sold) && /guarant|warranty|garant|garanz/iu.test(t) ? t : null;
  return kind === "offer" && knownIn(t, OFFER, sold) && (FREE.test(t) || /%|½/.test(t) || has("save|half price|buy").test(t)) && wordsOf(t).length >= 2 ? t : null;
}
const NOTHING: ReadonlySet<string> = new Set();

/** Stars and how many people gave them, shortest last. In a language we do not write, the numbers alone. */
export function ratingSaid(value: number, of: number, count: number, language: string): string[] {
  const number = (n: number): string => new Intl.NumberFormat(language, { maximumFractionDigits: 2 }).format(n);
  return sayingOf(language)?.rating(number(value), of, number(count)) ?? [`${number(value)} / ${of} (${number(count)})`];
}
