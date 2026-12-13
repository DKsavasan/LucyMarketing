import { broken, DATED, DATE, FAULTS, FREE, GOOD, has, letters, monthDay, NORM, PAST, pricesIn, REPORTED, RIVAL, SMALL_PRINT, tidy, wordsOf } from "./selling.ts";

/**
 * Whether a free text may stand in a sample ad. A list of forbidden words always misses some, so a text has to prove itself: it must say what a thing
 * does, holds or is made of, in a few plain words, and every small word in it that could turn the meaning around (not, if, only, until, than) rules it
 * out. There are only so many of those in a language. The lists below them are a second net, not the first one.
 */

/** Health, body and mind. Platforms ask for proof of these, and made-up ads have none. */
const HEALTH = has([
  "pains?|painful|painless|aches?|aching|achy|sore|stiff|stiffness|hurts?|injur\\w+|back ?ache|joints?|spine|spinal|posture|hips?|shoulders?|knees?|muscles?|skin|acne|eczema|psoriasis|wrinkles?|anti-?age?ing|ageing|aging|hair ?loss|insomnia|anxi\\w+|stress\\w*|depress\\w*|mood|immun\\w+|detox\\w*|toxi\\w+|digest\\w*|gut health|bloat\\w*|metabol\\w+|cholesterol|blood|sugar levels?|diabet\\w*|heart (?:rate|health|disease|attack)|cancers?|tumou?rs?|infect\\w*|virus\\w*|bacteria\\w*|germs?|inflam\\w*|arthrit\\w*|allerg\\w*|asthma\\w*|breathing|migraines?|headaches?|fatigue|tiredness|vitamins?|hormon\\w*|testosterone|menopaus\\w*|pregnan\\w*|fertil\\w*|weight|slimming|slimmer|fat|calories?|diets?|dieting",
  "cur(?:e|es|ed|ing)|heal(?:s|ed|ing|er)?|health\\w*|unhealthy|treat(?:ed|ing|ments?)|treats? (?:your|the|any|it|\\p{L}+(?:itis|osis))|therap\\w*|remed\\w+|medic\\w*|clinic\\w*|doctors?|dermatolog\\w*|patients?|symptoms?|diseases?|illness\\w*|sick\\w*|disorders?|relie[fv]\\w*|sooth\\w*|recover\\w*|prevent\\w*|boost\\w*|well-?being|wellness|calm\\w*|relax\\w*|nerves?|fall(?:s|ing)? asleep|lose (?:\\S+ )?\\d\\S*|your (?:back|neck|body|face|mind|gut|brain)|dentists?|vets?|sleep(?:s|ing)? better|sexual\\w*|erecti\\w*|libido|nicotine|quit smoking",
  "schmerz\\w*|r[üu]ckenschmerz\\w*|gesund\\w*|heil(?:t|en|ung|end|sam)\\w*|haut|abnehm\\w*|gewicht\\w*|krank\\w*|schlafst[öo]r\\w*|[äa]rzt\\w*|arzt",
  "douleurs?|mal de|sant[ée]|gu[ée]ri\\w*|soign\\w*|soulag\\w*|peau|maigri\\w*|minc\\w*|poids|malad\\w*|m[ée]dec\\w*|dolor\\w*|salud\\w*|cura[nr]?|sana[nr]?|alivia\\w*|piel|adelgaz\\w*|peso|enferm\\w*|m[ée]dic\\w*|dolore|salute|guari\\w*|pelle|dimagr\\w*|malatt\\w*",
  "pijn\\w*|gezond\\w*|genees\\w*|genez\\w*|huid|afvall\\w*|ziek\\w*|dor|dores|sa[úu]de|emagrec\\w*|doen[çc]a\\w*|a[ğg]r[ıi]\\w*|sa[ğg]l[ıi]k\\w*|tedavi\\w*|iyile[şs]\\w*|cilt\\w*|zay[ıi]fla\\w*|hasta\\w*|sm[äa]rt\\w*|h[äa]lsa\\w*|botar|hud|b[óo]l\\w*|zdrow\\w*|lecz\\w*|sk[óo]r\\w*",
].join("|"));
/** What somebody will earn, win or become. */
const RESULTS = has("earn\\w*|incomes?|profits?|get rich|wealth\\w*|millionaires?|salary|make money|results?|succe\\w+|proven|transform\\w*|life-?changing|change your life|guaranteed|exams?|grades?|followers|rankings?|grow your|double your|triple your|promotion|get hired|dream job|verdien\\w*|erfolg\\w*|ergebnis\\w*|gagne[rz]?|r[ée]sultats?|ganar?|resultados?|guadagn\\w*|risultat\\w*|resultat\\w*|kazan\\w*|sonu[çc]\\w*");
/** Danger, and things somebody can be allergic to. Small children and animals are fine in a shop's own line, and nowhere else. */
const HAZARD = has("hazard\\w*|danger\\w*|cautions?|warnings?|risk\\w*|chok\\w+|suffocat\\w*|poison\\w*|swallow\\w*|sharp|flammab\\w*|inflammab\\w*|fires?|flames?|electrocut\\w*|shock|supervis\\w*|unattended|keep (?:away|out)|out of reach|unsuitable|suitable|intended|allergens?|gluten|lactose|dairy|nuts?|peanuts?|traces? of|sulphites?|sulfites?|sesame|mustard|celery|shellfish|lupin|bpa|handles|factory|facility|chemicals?|achtung|vorsicht|gefahr\\w*|n[üu]sse|fruits? [àa] coque|frutos secos|frutta a guscio|alerjen\\w*|f[ıi]nd[ıi]k");
const SMALL_PEOPLE = has("child|children|kids?|infants?|bab(?:y|ies)|toddlers?|under \\d+|aged? \\d+|adults?|minors?|pets?|kinder\\w*|enfants?|ni[ñn]os?|bambini|kinderen|crian[çc]as?|[çc]ocuk\\w*");
/** Something for a short time, or something that may be gone. */
const TIMED = has("sales?|ends?|ending|hurry|now|today|tonight|tomorrow|soon|(?:the|at|our) last|last (?:chance|call|few|orders?|days?|hours?|pieces?|ones?|places?|seats?|units?|week|month|year)|final|left|remaining|stocks?|in-stock|sold out|limited|deadline|clos(?:es|ing)|closed|expir\\w*|pre-?orders?|seasons?|seasonal|christmas|easter|valentine\\w*|halloween|black friday|(?:for|within) \\d+ days?|wait\\w*|queues?|temporar\\w*|currently|at the moment|ausverkauf\\w*|jetzt|heute|bald|nur noch|auf lager|maintenant|aujourd['’]hui|soldes|stock|rebajas|hoy|ahora|agora|hoje|adesso|oggi|saldi|nu|vandaag|uitverkoop|voorraad|[şs]imdi|bug[üu]n|stok\\w*|indirim\\w*|son");
/** Days of the week in the languages brands write in: opening hours and the last day of a sale, never a reason to buy. */
const WEEKDAYS = new RegExp(`(?<![\\p{L}])(?:${[...new Set(["en", "de", "fr", "es", "it", "nl", "pt", "tr", "sv", "pl"].flatMap((l) => Array.from({ length: 7 }, (_, d) => new Intl.DateTimeFormat(l, { weekday: "long", timeZone: "UTC" }).format(Date.UTC(2026, 0, 4 + d)))))].join("|")})s?(?![\\p{L}])`, "iu");
/** Better than others, or the best of all. */
const COMPARED = has("than|as \\p{L}+ as|any other|every other|no other|twice|selling|same|similar|equal|identical|half the price|beats?|beating|outperform\\w*|unbeatable|unrivall?ed|unmatched|unlike|versus|vs|compared|competitors?|competition|(?:other|big|leading|ordinary|regular|cheap|fancy|famous) (?:brands?|names?|makers?|shops?|stores?|bottles?)|rivals?|brands|leading|number one|no\\. ?1|top-rated|ultimate|greatest|finest|superior|premier|world['’]?s|world-class|better|best|worse|worst|more|most|less|least|fewer|fewest|(?:cheap|light|strong|fast|long|soft|big|small|large|easi|quiet|warm|thick|thin|safe|green|high|low|fine|pure|tasti|fresh|new|old|quick|slow|great|simpl|smart|nice|happi|short|deep|wide|tough|hard|bright|smooth)(?:er|est|r|st)|besser|beste[nrs]?|g[üu]nstiger|meilleure?s?|mejor(?:es)?|migliore?|beter|melhor(?:es)?|en iyi|daha");
/** Says what a shop asks for or where it was mentioned. */
const ABOUT_SHOP = has("members?|loyalty|codes?|vouchers?|coupons?|gift cards?|insurance|deposits?|fees?|surcharges?|costs?|prices?|priced|payments?|pay|paid|charges? (?:a|an|extra)|orders?|parcels?|packages?|returns?|refunds?|replies|reply|answers?|staff|support|calls?|emails?|newsletters?|app store|stars?|ratings?|reviews?|zero|guarant\\w*|warrant\\w*|garant\\w*|deliver\\w*|shipping|ships|shipped|postage|versand\\w*|liefer\\w*|livr\\w*|env[íi]os?|spedizion\\w*|verzend\\w*|kargo\\w*|bundle|discounts?|offers?|rabatt\\w*");
const MORE_FAULTS = has("dies?|dead|died|stops?|stopped|stopping|quit|peels?|fades?|faded|shrinks?|shrunk|shrank|tears?|wobbl\\w*|squeak\\w*|rattl\\w*|itch\\w*|sticky|stains?|noisy|loud|heavy|weak|thin|slow|boring|ugly|dirty|dust\\w*|mou?ld\\w*|rot(?:s|ten|ting)?|void|lapses?|ruin\\w*|spill\\w*|spoil\\w*|regret\\w*|annoy\\w*|nightmare|useless|junk|rubbish|trash|avoid|beware|banned|recall\\w*|discontinued|used|second-?hand|fake|replica");

/** Nothing in it about health, money to be made, danger, time running out or other brands. Every text has to pass this, also the brand's own line. */
export function clean(text: string): boolean {
  const t = tidy(text);
  return !broken(t) && ![HEALTH, RESULTS, HAZARD, TIMED, WEEKDAYS, COMPARED, SMALL_PRINT, FAULTS, MORE_FAULTS, DATED, DATE, PAST, NORM, RIVAL].some((r) => r.test(t)) && !monthDay(t);
}

/** Per language: the small words that turn a sentence around, and what a sentence about a product sounds like. Other languages go without free texts. */
const LANGUAGES: Record<string, { turns: RegExp; does: RegExp }> = {
  en: {
    turns: has("no|not|non|never|none|nor|nothing|nobody|no-one|nowhere|neither|cannot|without|\\p{L}+n['’]?t|if|unless|when|whenever|once|while|whilst|although|though|but|however|yet|then|before|after|until|till|during|only|just|merely|hardly|barely|too|except|excluding|apart|besides|instead|may|might|could|would|should|must|shall|ought|can|needs?|requires?|usually|normally|sometimes|often|about to|almost|nearly|rather|even|still|otherwise|separately|some|certain|selected|yourself|by you|depend\\w*|approx\\w*|please|wish|hope"),
    does: new RegExp([
      "\\bkeeps? (?:\\S+ ){1,4}(?:hot|warm|cold|cool|fresh|dry|crisp|tidy|in place|together|out of sight)", "\\b(?:holds?|fits?|folds?|rolls? up|rolled up|stacks?|burns? for|runs? (?:for|on)|charges? (?:in|by|with|from)|weighs?|seats?|serves?|stands?|opens?|slides?|clips?|hangs?|packs? (?:flat|down)|works? with|comes? (?:in|with|as)|arrives? (?:in|with|rolled|ready|assembled)|includes?) ", "\\blasts? (?:for |over )?\\d+ (?:hours?|days?|weeks?|months?|years?)",
      "\\b(?:made|handmade|built|rebuilt|baked|roasted|sewn|woven|brewed|printed|designed|carved|knitted|stitched|grown|cut|milled|poured|painted|finished|packed|blended|bound|dyed|forged|thrown|fired|cooked|picked) (?:and \\p{L}+ )?(?:by|in|from|of|with|to order|fresh|every|here|locally)\\b", "\\b(?:hand-?(?:made|sewn|woven|painted|poured|finished|stitched|cut|built|thrown|picked)|machine[- ]washable|dishwasher[- ]safe|oven[- ]safe|waterproof|water-?resistant|rechargeable|refillable|recyclable|recycled|reusable|wireless|cordless|adjustable|removable|organic|vegan|foldable|stackable)\\b",
      "\\b(?:has|have|with) (?:an? |its own |over |up to )?(?:\\p{L}+ )?(?:\\d|two|three|four|five|six|seven|eight|nine|ten|twelve|pockets?|drawers?|shel(?:f|ves)|handles?|lids?|settings?|seams?|pockets?|zips?|sleeves?|linings?)", "\\btakes? (?:only |about |up )?(?:\\S+ ){1,2}(?:seconds?|minutes?)\\b", "\\d(?:[\\d.,]*)\\s?(?:mm|cm|m|kg|g|ml|cl|l|litres?|liters?|inch(?:es)?|oz|gsm)\\b", "\\d[\\d.,]* (?:\\p{L}+ )?(?:settings|colou?rs|sizes|lessons|pieces|pockets|shelves|drawers|springs|pages|recipes|exercises|songs|rooms|seats|flavou?rs|blends|designs|customers|people|students|guests|homes|families|buyers)\\b",
      "\\b(?:sold|available) (?:on its own|in \\p{L}+ (?:sizes|colou?rs))", "\\bin (?:two|three|four|five|six|\\d+) (?:sizes|colou?rs|flavou?rs|finishes)\\b",
    ].join("|"), "iu"),
  },
  de: {
    turns: has("nicht|nichts|kein\\w*|ohne|nie|niemals|nur|wenn|falls|sofern|solange|bis|bevor|nachdem|als|aber|jedoch|sondern|au[sß]er|obwohl|muss|m[üu]ssen|darf|d[üu]rfen|soll\\w*|kann|k[öo]nn\\w*|mehr|weniger|statt|anstatt|leider|bitte|etwa|meist\\w*"),
    does: /(?<!\p{L})(?:hand(?:ge)?(?:macht|fertigt|arbeit)\p{L}*|hergestellt|gefertigt|gemacht|gebacken|geröstet|genäht|gestrickt|gewebt|gebaut|gedruckt|hält|halten|passt|passen|fasst|läuft|besteht aus|waschbar|spülmaschinenfest|wasserdicht|wiederverwendbar|nachfüllbar|backen|rösten|nähen|fertigen|prüfen|mit (?:\d|zwei|drei|vier|fünf|sechs))(?!\p{L})|(?<!\p{L})aus (?:\p{L}+ )?(?:holz|eiche|stahl|leder|wolle|baumwolle|leinen|glas|ton|keramik)(?!\p{L})/iu,
  },
  fr: {
    turns: has("ne|n['’]\\p{L}*|pas|non|sans|jamais|rien|aucun\\w*|si|sauf|seulement|uniquement|avant|apr[èe]s|mais|plus|moins|lorsque|quand|doit|doivent|peut|peuvent|faut|presque|s['’]il"),
    does: /(?<!\p{L})(?:fabriqué|faite?s? (?:à la )?main|fait maison|faits maison|cousue?s?|tissée?s?|cuite?s?|torréfiée?s?|imprimée?s?|garde|gardent|tient|tiennent|contient \d|pèse|dure|se plie|lavables?|étanches?|réutilisables?|rechargeables?|avec (?:\d|deux|trois|quatre|cinq|six))(?!\p{L})/iu,
  },
  es: {
    turns: has("no|sin|nunca|jam[áa]s|nada|ning\\w+|si|salvo|excepto|solo|s[óo]lo|solamente|antes|despu[ée]s|pero|m[áa]s|menos|cuando|debe\\w*|puede\\w*|hay que|casi"),
    does: /(?<!\p{L})(?:hech[oa]s? (?:a mano|en|de|con)|cosid[oa]s?|tejid[oa]s?|hornead[oa]s?|tostad[oa]s?|impres[oa]s?|mantiene|cabe|pesa|dura|se pliega|lavables?|impermeables?|reutilizables?|recargables?|con (?:\d|dos|tres|cuatro|cinco|seis))(?!\p{L})/iu,
  },
  it: {
    turns: has("non|senza|mai|niente|nessun\\w*|se|salvo|solo|soltanto|prima|dopo|ma|per[òo]|pi[ùu]|meno|quando|deve|devono|pu[òo]|possono|quasi"),
    does: /(?<!\p{L})(?:fatt[oaie] (?:a mano|in|di|con)|cucit[oaie]|tessut[oaie]|tostat[oaie]|sfornat[oaie]|stampat[oaie]|mantiene|pesa|dura|si piega|lavabil[ei]|impermeabil[ei]|riutilizzabil[ei]|ricaricabil[ei]|con (?:\d|due|tre|quattro|cinque|sei))(?!\p{L})/iu,
  },
  nl: {
    turns: has("niet|niets|geen|zonder|nooit|als|alleen|slechts|tenzij|voordat|nadat|tot|maar|echter|meer|minder|moet\\w*|kan|kunnen|mag|bijna|helaas"),
    does: /(?<!\p{L})(?:gemaakt|handgemaakt|gebakken|gebrand|genaaid|geweven|gebreid|gedrukt|gebouwd|houdt|past|weegt|opvouwbaar|wasbaar|waterdicht|herbruikbaar|navulbaar|oplaadbaar|met (?:\d|twee|drie|vier|vijf|zes))(?!\p{L})/iu,
  },
  pt: {
    turns: has("n[ãa]o|sem|nunca|jamais|nada|nenhum\\w*|se|salvo|exceto|s[óo]|somente|apenas|antes|depois|mas|por[ée]m|mais|menos|quando|deve\\w*|pode\\w*|quase"),
    does: /(?<!\p{L})(?:feit[oa]s? (?:à mão|em|de|com)|costurad[oa]s?|tecid[oa]s?|assad[oa]s?|torrad[oa]s?|impress[oa]s?|mantém|cabe|pesa|dura|dobrável|laváve(?:l|is)|reutilizáve(?:l|is)|recarregáve(?:l|is)|com (?:\d|dois|duas|três|quatro|cinco|seis))(?!\p{L})/iu,
  },
  tr: {
    turns: has("de[ğg]il\\w*|yok|hi[çc]|asla|olmadan|e[ğg]er|ama|fakat|ancak|sadece|yaln[ıi]z\\w*|kadar|[öo]nce|sonra|en|[şs]art\\w*|gerek\\w*|\\p{L}+(?:maz|mez|m[ıiuü]yor\\p{L}*|mad[ıi]\\p{L}*|medi\\p{L}*|s[ıiuü]z|l[ıi]yken|[ıiuü]rsa|arsa|erse)"),
    does: /(?<!\p{L})(?:el yapımı|elde|ev yapımı|kavur\p{L}*|pişir\p{L}*|üretil\p{L}*|üretiyoruz|dikil\p{L}*|dokun\p{L}*|basıl\p{L}*|yapıyoruz|yapılır|yapıldı|tutar|dayanır|katlan\p{L}*|yıkanabilir|doldurulabilir|(?:\d+|iki|üç|dört|beş|altı) (?:parça|renk|beden|boy|cep|raf|çekmece)\p{L}*)(?!\p{L})/iu,
  },
};
/** "Over 1,400 homes since 2009": how many people somebody has worked for is a fact about the business in any language. */
const SERVED = /\d[\d.,]* (?:\p{L}+ )?(?:kunden|g[äa]ste|familien|wohnungen|h[äa]user|paare|clients|clientes|familles|familias|famiglie|clienti|klanten|gezinnen|fam[íi]lias|m[üu][şs]teri\p{L}*|misafir\p{L}*|aile\p{L}*)(?!\p{L})/iu;
const ruleFor = (language: string) => LANGUAGES[language.slice(0, 2).toLowerCase()];
/** "More than 8,000 students" and "up to 13 kg" compare nothing. */
const counted = (t: string): string => t.replace(/(?<!\p{L})(?:more than|over|up to|as many as|über|mehr als|bis zu|plus de|jusqu['’]à|más de|hasta|più di|fino a|meer dan|mais de|até) (?=\d)/giu, "");

const LONGEST = 14;
/** One short, positive sentence about what a product does, holds or is made of. Anything we cannot be sure of is left out. */
export function feature(text: string, language = "en"): boolean {
  const rule = ruleFor(language), t = counted(tidy(text)), n = wordsOf(t).length;
  return !!rule && n >= 3 && n <= LONGEST && letters(t) <= 110 && (t.match(/[,;:]/g)?.length ?? 0) < 2 && !/[;?]|["“”]/.test(t) && (rule.does.test(t) || SERVED.test(t)) && !rule.turns.test(t) && !ABOUT_SHOP.test(t) && !FREE.test(t) && pricesIn(t).length === 0 && !SMALL_PEOPLE.test(t) && !REPORTED.test(t) && !ANSWER.test(t) && clean(t);
}
/** The start of a sentence whose beginning stood somewhere else. */
const ANSWER = /^(?:yes|ja|oui|s[ií]|evet|also|and|or|because|plus|i|we also|those|they|it|this|that|these|und|oder|et|ou|y|o|e|en|of|ve|veya)(?![\p{L}\p{N}])/iu;

/** One line about the business as its owner put it. It may say "without tools", but it promises nothing. */
export const ownLine = (text: string): boolean => { const n = wordsOf(text).length; return n >= 3 && n <= 24 && clean(text) && !REPORTED.test(text) && !has("if|unless|until|only|void|zero|recommended|approved|requires?|separately|available").test(text); };

/** One sentence from somebody who gave at least four stars: it has to say something good, without a doubt in it. */
export const warm = (text: string, language = "en"): boolean => { const rule = ruleFor(language) ?? LANGUAGES.en!, n = wordsOf(text).length; return n >= 3 && n <= LONGEST && GOOD.test(text) && !rule.turns.test(text) && !ABOUT_SHOP.test(text) && clean(text); };

const THEIRS = has("their|theirs|them|themselves|he|she|his|her|you|your|they");
const FIRST = has("i|i['’]m|i['’]ve|my|me|we|our|us|ich|mein\\w*|wir|uns\\w*|je|j['’]\\p{L}+|mon|ma|mes|notre|nos|yo|mis?|nuestr\\w*|io|mio|mia|noi|ik|mijn|wij|ons|eu|meu|minha|n[óo]s|ben|benim|biz\\w*");
/** The shape of a statement about a thing instead of about somebody's day. */
const STATES = has("is|are|was|were|be|does|do|did|has|have|contains?|comes?|includes?|not|void|suitable|recommended|approved|available|sold|requires?|made|works?|fits?|lasts?|money|store|wash|serve|use");
/** "Hand wash recommended?" is a statement with a question mark behind it. */
const ASKING = /^(?:and |so |but |ok |hi,? )?(?:what|how|where|when|who|which|is|are|am|can|could|do|does|did|will|would|should|has|have|any|anyone|anybody)(?![\p{L}])/iu;
/** What a buyer asks, word for word. A question promises nothing, as long as it is not about health, a sale or a quarrel. */
export const asks = (text: string, language = "en"): boolean => /\?$/.test(text) && (!language.startsWith("en") || ASKING.test(text)) && wordsOf(text).length >= 3 && clean(text) && !has("if|unless|until|before|after|only|cheap\\w*|sale|still|why|zero|safe\\w*").test(text) && !has("parcels?|packages?|refunds?|stars?|ratings?|reviews?|deliver\\w*|support|orders?").test(text) && !THEIRS.test(text);
/** A moment or a nuisance in a buyer's own life, not a remark about the product. */
export const lived = (text: string): boolean => { const n = wordsOf(text).length; return n >= 3 && n <= LONGEST && !/\d/.test(text) && clean(text) && !THEIRS.test(text) && !ABOUT_SHOP.test(text) && !REPORTED.test(text) && !has("if|unless|until|only|would|zero|safe").test(text) && !has("money|recommended|approved").test(text) && (FIRST.test(text) || !STATES.test(text)) && !/^(?:the|this|that|not|no|das|der|die|le|la|les|el|il|de|het)(?!\p{L})/iu.test(text); };
/** What a buyer hopes for. Never a number or a date, because that would be a promise. */
export const hoped = (text: string): boolean => lived(text) && !has("days?|weeks?|months?|years?|hours?|minutes?|nights?|mornings?|weekends?|in no time|forever|finally|every|always|one|two|three|twice").test(text);
