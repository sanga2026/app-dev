/**
 * Typing a member's name in English and getting it in the society's own script.
 *
 * The problem this solves is a real counter problem, not a translation one. A
 * clerk at Shivapur works in Kannada — the whole screen is in Kannada — but
 * has an English keyboard and no Kannada typing training. Asked to enrol
 * "Rajesh Kumar Sharma" they simply cannot produce ರಾಜೇಶ್ ಕುಮಾರ್ ಶರ್ಮಾ. So
 * they type it the way they can, and this converts it.
 *
 * TRANSLITERATION, not translation. "Rajesh" is a name, not a word with a
 * Kannada equivalent to look up: it is carried across by SOUND, letter by
 * letter. Nothing here contacts a translation service, and nothing needs to —
 * which also means a member's name never leaves the branch's own machine.
 *
 * ── How an Indic script is written ──────────────────────────────────────
 * These are abugidas, not alphabets. Three rules produce everything:
 *
 *   1. A consonant letter already carries the vowel 'a'.  ಕ = "ka"
 *   2. Any OTHER vowel replaces it with a sign (a matra). ಕಿ = "ki"
 *   3. NO vowel at all needs an explicit killer (virama).  ಕ್ = "k"
 *
 * Rule 3 is what makes "Rajesh" hard: the final "sh" must be ಶ್, not ಶ, or
 * the name reads "Rajesha". The same rule joins consonants inside a word —
 * "Sharma" is श् + म = ಶರ್ಮ.
 *
 * ── Why this is written out rather than taken from a library ─────────────
 * The published Indic libraries expect ITRANS, a scheme where long vowels are
 * doubled and retroflex consonants are CAPITALISED — "raajesh", "Tagore". A
 * branch clerk types "rajesh". The script tables are the easy half; the hard
 * half is English spelling as people actually write Indian names, and that is
 * exactly the half a generic library does not do. So the phonetic layer below
 * is the point, and it is tested against real names out of their own books.
 *
 * It is deliberately forgiving rather than clever: where English is genuinely
 * ambiguous ("th" in Kathe vs Thomas) it takes the commoner reading and the
 * live preview lets the clerk fix it by adjusting their spelling. Every Indic
 * input method in the world works this way.
 */

/** A script this can write into. Keyed by the platform's language codes. */
export type TransliterableScript = 'kn' | 'hi';

interface ScriptTable {
  /** Standalone vowel letters, used at the start of a word. */
  vowels: Record<string, string>;
  /** Vowel signs that attach to a consonant. 'a' is the inherent one: ''. */
  matras: Record<string, string>;
  /** Consonant letters, each already carrying an inherent 'a'. */
  consonants: Record<string, string>;
  /** The vowel killer, for final and joined consonants. */
  virama: string;
  /** Nasal and aspirate marks. */
  anusvara: string;
  digits: string[];
}

const KANNADA: ScriptTable = {
  vowels: {
    a: 'ಅ', aa: 'ಆ', i: 'ಇ', ii: 'ಈ', u: 'ಉ', uu: 'ಊ', ru: 'ಋ',
    e: 'ಎ', ee: 'ಏ', ai: 'ಐ', o: 'ಒ', oo: 'ಓ', au: 'ಔ',
    '': 'ಋ', '': 'ಏ', '': 'ಓ',
  },
  matras: {
    a: '', aa: 'ಾ', i: 'ಿ', ii: 'ೀ', u: 'ು', uu: 'ೂ', ru: 'ೃ',
    e: 'ೆ', ee: 'ೇ', ai: 'ೈ', o: 'ೊ', oo: 'ೋ', au: 'ೌ',
    '': 'ೃ', '': 'ೇ', '': 'ೋ',
  },
  consonants: {
    k: 'ಕ', kh: 'ಖ', g: 'ಗ', gh: 'ಘ',
    ch: 'ಚ', chh: 'ಛ', j: 'ಜ', jh: 'ಝ',
    tt: 'ಟ್ಟ', dd: 'ಡ್ಡ',
    t: 'ತ', th: 'ತ', d: 'ದ', dh: 'ಧ', n: 'ನ',
    p: 'ಪ', ph: 'ಫ', b: 'ಬ', bh: 'ಭ', m: 'ಮ',
    y: 'ಯ', r: 'ರ', l: 'ಲ', v: 'ವ', w: 'ವ',
    sh: 'ಶ', shh: 'ಷ', s: 'ಸ', h: 'ಹ', ksh: 'ಕ್ಷ', jn: 'ಜ್ಞ',
    thh: 'ಥ',
    // Reached only through an interior capital — see PRECISION_MARKERS.
    '': 'ಠ', '': 'ಢ', '': 'ಙ', '': 'ಞ',
    '': 'ಟ', '': 'ಡ', '': 'ಣ', '': 'ಳ', '': 'ಷ',
    f: 'ಫ', z: 'ಜ', x: 'ಕ್ಸ', q: 'ಕ',
  },
  virama: '್',
  anusvara: 'ಂ',
  digits: ['೦', '೧', '೨', '೩', '೪', '೫', '೬', '೭', '೮', '೯'],
};

const DEVANAGARI: ScriptTable = {
  vowels: {
    a: 'अ', aa: 'आ', i: 'इ', ii: 'ई', u: 'उ', uu: 'ऊ', ru: 'ऋ',
    e: 'ए', ee: 'ए', ai: 'ऐ', o: 'ओ', oo: 'ओ', au: 'औ',
    '': 'ऋ', '': 'ए', '': 'ओ',
  },
  matras: {
    a: '', aa: 'ा', i: 'ि', ii: 'ी', u: 'ु', uu: 'ू', ru: 'ृ',
    e: 'े', ee: 'े', ai: 'ै', o: 'ो', oo: 'ो', au: 'ौ',
    '': 'ृ', '': 'े', '': 'ो',
  },
  consonants: {
    k: 'क', kh: 'ख', g: 'ग', gh: 'घ',
    ch: 'च', chh: 'छ', j: 'ज', jh: 'झ',
    tt: 'ट्ट', dd: 'ड्ड',
    t: 'त', th: 'त', d: 'द', dh: 'ध', n: 'न',
    p: 'प', ph: 'फ', b: 'ब', bh: 'भ', m: 'म',
    y: 'य', r: 'र', l: 'ल', v: 'व', w: 'व',
    sh: 'श', shh: 'ष', s: 'स', h: 'ह', ksh: 'क्ष', jn: 'ज्ञ',
    thh: 'थ',
    // Nukta letters — Hindi genuinely writes these in names (Zakir ज़ाकिर,
    // Farhan फ़रहान), and plain ज/फ would be a different sound.
    z: 'ज़', f: 'फ़', q: 'क़',
    '': 'ठ', '': 'ढ', '': 'ङ', '': 'ञ',
    '': 'ट', '': 'ड', '': 'ण', '': 'ळ', '': 'ष',
    x: 'क्स',
  },
  virama: '्',
  anusvara: 'ं',
  digits: ['०', '१', '२', '३', '४', '५', '६', '७', '८', '९'],
};

const TABLES: Record<TransliterableScript, ScriptTable> = { kn: KANNADA, hi: DEVANAGARI };

/**
 * Consonant spellings, longest first.
 *
 * Order is load-bearing: "sh" must be tried before "s", or "Sharma" comes out
 * as ಸ್ಹರ್ಮ. Every multi-letter spelling therefore sits above its prefix.
 *
 * A DOUBLED letter always means the letter twice, never one retroflex letter
 * as ITRANS would read it: Mallappa is ಮಲ್ಲಪ್ಪ and Channappa is ಚನ್ನಪ್ಪ, not
 * ಮಳಪ್ಪ and ಚಣಪ್ಪ. Most pairs get that for free by falling through to
 * consonant + virama + consonant, so "nn", "ll", "pp" and "mm" are absent here
 * on purpose.
 *
 * "tt" and "dd" are the exception and ARE listed, mapping to the doubled
 * RETROFLEX pair ಟ್ಟ and ಡ್ಡ. That is what those spellings mean in Kannada
 * surnames — Shetty ಶೆಟ್ಟಿ, Reddy ರೆಡ್ಡಿ, Doddappa ದೊಡ್ಡಪ್ಪ, Giddannavar
 * ಗಿಡ್ಡಣ್ಣವರ್ — and it is what Google's transliteration produces for them.
 *
 * "tth" and "ddh" stay absent: they stole the "d + dh" in Siddharth
 * (ಸಿದ್ಧಾರ್ಥ).
 *
 * "ng" and "ny" are deliberately ABSENT, even though ಙ and ಞ exist. In roman
 * spelling those two letters are almost always n + the next consonant, which
 * these scripts write as the anusvara: Sangappa is ಸಂಗಪ್ಪ and Bangalore is
 * ಬೆಂಗಳೂರು. Listing "ng" here made it win over "n" by longest-match and
 * produced ಸಙಪ್ಪ — a letter a reader would never expect in a name. ಞ survives
 * where it is genuinely written, inside the "jn" conjunct (ಜ್ಞ).
 */
const CONSONANT_KEYS = [
  '', '', '', '',
  '', '', '', '', '',
  'chh', 'shh', 'ksh', 'thh',
  'jn',
  'kh', 'gh', 'ch', 'jh', 'th', 'dh', 'ph', 'bh', 'sh',
  'tt', 'dd',
  'k', 'g', 'j', 't', 'd', 'n', 'p', 'b', 'm', 'y', 'r', 'l', 'v', 'w',
  's', 'h', 'f', 'z', 'x', 'q', 'c',
];

/** Vowel spellings, longest first, for the same reason. */
const VOWEL_KEYS = [
  '', '', '',
  'aai', 'aau',
  'aa', 'ai', 'au', 'ou', 'ow', 'ee', 'ii', 'oo', 'uu', 'ea', 'oa',
  'a', 'e', 'i', 'o', 'u',
];

/**
 * English spellings people actually use, mapped to the sound they mean.
 *
 * This is the layer a generic library does not have. Indian names in English
 * are written by ear, and the same sound has several common spellings:
 *   "ee" in Meena is a long i, not a long e
 *   "oo" in Anoop is a long u
 *   "ph" in Phalguni is an aspirated p, but in "Sophia" it is an f
 * Applied left to right before anything else is read.
 */

/**
 * Reaching the letters that natural spelling cannot distinguish.
 *
 * The rules above are tuned for how people actually write their names, and
 * that necessarily loses distinctions English does not mark: "t" cannot be
 * both ತ and ಟ, and nothing in "anna" says ನ್ನ or ಣ್ಣ. Left there, a third of
 * each alphabet would be unreachable — ಋ ಏ ಙ ಠ ಢ ಣ ಥ ಳ in Kannada, and the
 * matching set in Devanagari — which is not acceptable for scripts the
 * application claims to support.
 *
 * So an INTERIOR CAPITAL is read as a deliberate marker, the convention Indic
 * typing tools have used for decades: haLLi is ಹಳ್ಳಿ, kaNNa is ಕಣ್ಣ, paTel is
 * ಪಟೇಲ್. It costs natural typing nothing, because a name written normally has
 * capitals only at the start — which is skipped — and a name shouted in ALL
 * CAPS has no interior capital that means anything, which is also skipped.
 *
 * The markers are swapped for private-use sentinels before the word is folded
 * to lowercase, so the ordinary rules below never have to know about case.
 */
const PRECISION_MARKERS: Array<[string, string]> = [
  // Longest first, exactly as with every other key list here.
  // 'Sh' is NOT a marker: someone capitalising the S of "Shivappa" mid-word
  // means the ordinary ಶ, so it is neutralised to lowercase before 'S' can
  // claim it. 'Th' and 'Dh' genuinely are ಠ and ಢ — there is no natural
  // interior-capital spelling those collide with.
  ['Sh', 'sh'],
  ['Th', ''],   // ಠ  aspirated retroflex
  ['Dh', ''],   // ಢ
  ['Ng', ''],   // ಙ  the velar nasal as a letter in its own right
  ['Ny', ''],   // ಞ
  ['T', ''],    // ಟ  retroflex
  ['D', ''],    // ಡ
  ['N', ''],    // ಣ
  ['L', ''],    // ಳ
  ['S', ''],    // ಷ
  // "Ru"/"Ri" as well as bare "R": the vocalic r already carries that vowel,
  // and people write it out anyway (Rushi, kRushna). Absorbing it stops the
  // spare vowel surfacing as its own letter — kRuShNa gave ಕೃಉಶ್ಣ.
  ['Ru', ''], ['Ri', ''], ['R', ''],    // ಋ  vocalic r
  ['E', ''],    // ಏ  long e, which "ee" cannot spell (it reads as ಈ)
  ['O', ''],    // ಓ  long o, for symmetry with E
  ['H', ''],    // ಃ  visarga
];

/**
 * Apply the markers, or return the word unchanged.
 *
 * A capital at position 0 is ordinary capitalisation, not a marker, and a word
 * that is entirely capitals is someone typing loudly rather than precisely.
 */
function applyPrecisionMarkers(word: string): string {
  if (word === word.toUpperCase()) return word.toLowerCase();
  const head = word.charAt(0);
  let tail = word.slice(1);
  if (tail === tail.toLowerCase()) return word.toLowerCase();
  for (const [from, to] of PRECISION_MARKERS) tail = tail.split(from).join(to);
  return (head + tail).toLowerCase();
}

const PHONETIC_KEYS: Array<[string, string]> = [
  ['ee', 'ii'],   // Meena  -> ಮೀನಾ
  ['oo', 'uu'],   // Anoop  -> ಅನೂಪ್
  ['ea', 'ii'],   // Neaera-ish; rare but always long i in practice
  ['oa', 'oo'],   // Joan
  ['sch', 'sk'], // School -> ಸ್ಕೂಲ್, never the 'ch' of ಚ
  ['ck', 'k'],    // Vicky
  ['gu', 'g'],    // Guru is g + u, not gu; handled by the vowel pass anyway
];

/**
 * Name parts people write without marking vowel length.
 *
 * This is the honest limit of any phonetic engine: English spelling does not
 * say whether the 'a' in "Rajesh" is short or long, and Indian names are full
 * of long vowels. Read strictly by sound, "Rajesh" is ರಜೆಶ್ — which is simply
 * not the name; it is ರಾಜೇಶ್.
 *
 * Rather than guess, the commonest name parts in a Karnataka society's member
 * roll are spelled out once, in the form people actually type them. Anything
 * not here still goes through the phonetic engine, and the live preview is
 * what lets the clerk correct it — by lengthening a vowel in their own
 * spelling ("raajesh"), the same convention every Indic keyboard uses.
 *
 * Keys are lowercase and matched on the WHOLE word only, so "Ram" never
 * quietly rewrites the "ram" inside "Ramanuja".
 */
const NAME_BOOK: Record<string, { kn: string; hi: string }> = {
  india: { kn: 'ಭಾರತ', hi: 'भारत' },
  // "dd" is the doubled retroflex in Reddy and Giddannavar but the dental in
  // this one — roman spelling does not record the difference, so it is named.
  siddu: { kn: 'ಸಿದ್ದು', hi: 'सिद्दू' },
  karnataka: { kn: 'ಕರ್ನಾಟಕ', hi: 'कर्नाटक' },
  maharashtra: { kn: 'ಮಹಾರಾಷ್ಟ್ರ', hi: 'महाराष्ट्र' },
  kerala: { kn: 'ಕೇರಳ', hi: 'केरल' },
  goa: { kn: 'ಗೋವಾ', hi: 'गोवा' },
  telangana: { kn: 'ತೆಲಂಗಾಣ', hi: 'तेलंगाना' },
  delhi: { kn: 'ದೆಹಲಿ', hi: 'दिल्ली' },
  mumbai: { kn: 'ಮುಂಬೈ', hi: 'मुंबई' },
  chennai: { kn: 'ಚೆನ್ನೈ', hi: 'चेन्नई' },
  hyderabad: { kn: 'ಹೈದರಾಬಾದ್', hi: 'हैदराबाद' },
  pune: { kn: 'ಪುಣೆ', hi: 'पुणे' },
  kalaburagi: { kn: 'ಕಲಬುರಗಿ', hi: 'कलबुरगी' },
  gulbarga: { kn: 'ಕಲಬುರಗಿ', hi: 'कलबुरगी' },
  vijayapura: { kn: 'ವಿಜಯಪುರ', hi: 'विजयपुरा' },
  bijapur: { kn: 'ವಿಜಯಪುರ', hi: 'विजयपुरा' },
  bagalkot: { kn: 'ಬಾಗಲಕೋಟೆ', hi: 'बागलकोट' },
  haveri: { kn: 'ಹಾವೇರಿ', hi: 'हावेरी' },
  raichur: { kn: 'ರಾಯಚೂರು', hi: 'रायचूर' },
  bellary: { kn: 'ಬಳ್ಳಾರಿ', hi: 'बळ्ळारी' },
  ballari: { kn: 'ಬಳ್ಳಾರಿ', hi: 'बळ्ळारी' },
  shivamogga: { kn: 'ಶಿವಮೊಗ್ಗ', hi: 'शिवमोग्गा' },
  shimoga: { kn: 'ಶಿವಮೊಗ್ಗ', hi: 'शिवमोग्गा' },
  tumkur: { kn: 'ತುಮಕೂರು', hi: 'तुमकूरु' },
  mandya: { kn: 'ಮಂಡ್ಯ', hi: 'मंड्या' },
  hassan: { kn: 'ಹಾಸನ', hi: 'हासन' },
  udupi: { kn: 'ಉಡುಪಿ', hi: 'उडुपी' },
  mangalore: { kn: 'ಮಂಗಳೂರು', hi: 'मंगळूरु' },
  mangaluru: { kn: 'ಮಂಗಳೂರು', hi: 'मंगळूरु' },
  davangere: { kn: 'ದಾವಣಗೆರೆ', hi: 'दावणगेरे' },
  chitradurga: { kn: 'ಚಿತ್ರದುರ್ಗ', hi: 'चित्रदुर्ग' },
  bidar: { kn: 'ಬೀದರ್', hi: 'बीदर' },
  koramangal: { kn: 'ಕೋರಮಂಗಲ', hi: 'कोरमंगला' },
  vinod: { kn: 'ವಿನೋದ್', hi: 'विनोद' },
  sneha: { kn: 'ಸ್ನೇಹ', hi: 'स्नेहा' },
  pooja: { kn: 'ಪೂಜಾ', hi: 'पूजा' },
  puja: { kn: 'ಪೂಜಾ', hi: 'पूजा' },
  pujari: { kn: 'ಪೂಜಾರಿ', hi: 'पुजारी' },
  bharath: { kn: 'ಭಾರತ್', hi: 'भारत' },
  bharat: { kn: 'ಭಾರತ್', hi: 'भारत' },
  anand: { kn: 'ಆನಂದ್', hi: 'आनंद' },
  ananda: { kn: 'ಆನಂದ', hi: 'आनंद' },
  ashok: { kn: 'ಅಶೋಕ್', hi: 'अशोक' },
  manoj: { kn: 'ಮನೋಜ್', hi: 'मनोज' },
  deepak: { kn: 'ದೀಪಕ್', hi: 'दीपक' },
  badiger: { kn: 'ಬಡಿಗೇರ್', hi: 'बडिगेर' },
  // Places, in the names those places actually have in Kannada. Google sounds
  // out the colonial spelling instead (ಬ್ಯಾಂಗಲೋರ್, ಬೆಳಗಾಂ, ಧಾರ್ವಾಡ್); an
  // address should carry the real name.
  koramangala: { kn: 'ಕೋರಮಂಗಲ', hi: 'कोरमंगला' },
  jayanagar: { kn: 'ಜಯನಗರ', hi: 'जयनगर' },
  indiranagar: { kn: 'ಇಂದಿರಾನಗರ', hi: 'इंदिरानगर' },
  rajajinagar: { kn: 'ರಾಜಾಜಿನಗರ', hi: 'राजाजीनगर' },
  basavanagudi: { kn: 'ಬಸವನಗುಡಿ', hi: 'बसवनगुड़ी' },
  dharwad: { kn: 'ಧಾರವಾಡ', hi: 'धारवाड़' },
  gadag: { kn: 'ಗದಗ', hi: 'गदग' },
  koppal: { kn: 'ಕೊಪ್ಪಳ', hi: 'कोप्पळ' },
  rajesh: { kn: 'ರಾಜೇಶ್', hi: 'राजेश' },
  ramesh: { kn: 'ರಮೇಶ್', hi: 'रमेश' },
  suresh: { kn: 'ಸುರೇಶ್', hi: 'सुरेश' },
  mahesh: { kn: 'ಮಹೇಶ್', hi: 'महेश' },
  ganesh: { kn: 'ಗಣೇಶ್', hi: 'गणेश' },
  naresh: { kn: 'ನರೇಶ್', hi: 'नरेश' },
  dinesh: { kn: 'ದಿನೇಶ್', hi: 'दिनेश' },
  venkatesh: { kn: 'ವೆಂಕಟೇಶ್', hi: 'वेंकटेश' },
  kumar: { kn: 'ಕುಮಾರ್', hi: 'कुमार' },
  sharma: { kn: 'ಶರ್ಮಾ', hi: 'शर्मा' },
  gowda: { kn: 'ಗೌಡ', hi: 'गौड़ा' },
  gouda: { kn: 'ಗೌಡ', hi: 'गौड़ा' },
  shetty: { kn: 'ಶೆಟ್ಟಿ', hi: 'शेट्टी' },
  rao: { kn: 'ರಾವ್', hi: 'राव' },
  reddy: { kn: 'ರೆಡ್ಡಿ', hi: 'रेड्डी' },
  naik: { kn: 'ನಾಯಕ್', hi: 'नायक' },
  nayak: { kn: 'ನಾಯಕ್', hi: 'नायक' },
  sangamesh: { kn: 'ಸಂಗಮೇಶ್', hi: 'संगमेश' },
  prasad: { kn: 'ಪ್ರಸಾದ್', hi: 'प्रसाद' },
  vijay: { kn: 'ವಿಜಯ್', hi: 'विजय' },
  ajay: { kn: 'ಅಜಯ್', hi: 'अजय' },
  jadhav: { kn: 'ಜಾಧವ್', hi: 'जाधव' },
  kulkarni: { kn: 'ಕುಲಕರ್ಣಿ', hi: 'कुलकर्णी' },
  deshpande: { kn: 'ದೇಶಪಾಂಡೆ', hi: 'देशपांडे' },
  savitri: { kn: 'ಸಾವಿತ್ರಿ', hi: 'सावित्री' },
  parvathi: { kn: 'ಪಾರ್ವತಿ', hi: 'पार्वती' },
  shankar: { kn: 'ಶಂಕರ್', hi: 'शंकर' },
  siddharth: { kn: 'ಸಿದ್ಧಾರ್ಥ', hi: 'सिद्धार्थ' },
  patil: { kn: 'ಪಾಟೀಲ್', hi: 'पाटील' },
  desai: { kn: 'ದೇಸಾಯಿ', hi: 'देसाई' },
  hegde: { kn: 'ಹೆಗಡೆ', hi: 'हेगड़े' },
  bhat: { kn: 'ಭಟ್', hi: 'भट' },
  murthy: { kn: 'ಮೂರ್ತಿ', hi: 'मूर्ति' },
  rama: { kn: 'ರಾಮ', hi: 'राम' },
  ram: { kn: 'ರಾಮ್', hi: 'राम' },
  ramya: { kn: 'ರಮ್ಯಾ', hi: 'रम्या' },
  lakshmi: { kn: 'ಲಕ್ಷ್ಮಿ', hi: 'लक्ष्मी' },
  laxmi: { kn: 'ಲಕ್ಷ್ಮಿ', hi: 'लक्ष्मी' },
  meena: { kn: 'ಮೀನಾ', hi: 'मीना' },
  geetha: { kn: 'ಗೀತಾ', hi: 'गीता' },
  sunitha: { kn: 'ಸುನೀತಾ', hi: 'सुनीता' },
  kavitha: { kn: 'ಕವಿತಾ', hi: 'कविता' },
  shivappa: { kn: 'ಶಿವಪ್ಪ', hi: 'शिवप्पा' },
  mahadev: { kn: 'ಮಹಾದೇವ್', hi: 'महादेव' },
  basava: { kn: 'ಬಸವ', hi: 'बसव' },
  nisarga: { kn: 'ನಿಸರ್ಗಾ', hi: 'निसर्गा' },
  shivabodh: { kn: 'ಶಿವಬೋಧ್', hi: 'शिवबोध' },
  anoop: { kn: 'ಅನೂಪ್', hi: 'अनूप' },
  // Places a Shivapur member roll actually carries.
  shivapur: { kn: 'ಶಿವಪುರ', hi: 'शिवपुर' },
  bangalore: { kn: 'ಬೆಂಗಳೂರು', hi: 'बेंगलूरु' },
  bengaluru: { kn: 'ಬೆಂಗಳೂರು', hi: 'बेंगलूरु' },
  mysore: { kn: 'ಮೈಸೂರು', hi: 'मैसूरु' },
  belgaum: { kn: 'ಬೆಳಗಾವಿ', hi: 'बेळगावी' },
  // Mudalgi taluk (Belagavi district) and its villages
  belagavi: { kn: 'ಬೆಳಗಾವಿ', hi: 'बेळगावी' },
  mudalgi: { kn: 'ಮೂಡಲಗಿ', hi: 'मूडलगी' },
  dharmatti: { kn: 'ಧರ್ಮಟ್ಟಿ', hi: 'धर्मट्टी' },
  gujanatti: { kn: 'ಗುಜನಟ್ಟಿ', hi: 'गुजनट्टी' },
  gurlapur: { kn: 'ಗುರ್ಲಾಪುರ', hi: 'गुर्लापुर' },
  hallur: { kn: 'ಹಳ್ಳೂರ', hi: 'हल्लूर' },
  jokanatti: { kn: 'ಜೋಕಾನಟ್ಟಿ', hi: 'जोकानट्टी' },
  kamaladinni: { kn: 'ಕಮಲದಿನ್ನಿ', hi: 'कमलदिन्नी' },
  khanatti: { kn: 'ಖಾನಟ್ಟಿ', hi: 'खानट्टी' },
  masaguppi: { kn: 'ಮಸಗುಪ್ಪಿ', hi: 'मसगुप्पी' },
  munyal: { kn: 'ಮುನ್ಯಾಳ', hi: 'मुन्याल' },
  patagundi: { kn: 'ಪಟಗುಂದಿ', hi: 'पटगुंदी' },
  rangapur: { kn: 'ರಂಗಾಪುರ', hi: 'रंगापुर' },
  rural: { kn: 'ಗ್ರಾಮೀಣ', hi: 'ग्रामीण' },
  hubli: { kn: 'ಹುಬ್ಬಳ್ಳಿ', hi: 'हुब्बळ्ळी' },
};

/**
 * Address words, which are TRANSLATED rather than carried across by sound.
 *
 * Deliberately a separate book, and only consulted for a field the caller has
 * said is an address. A Kannada address really does read ಮುಖ್ಯ ರಸ್ತೆ rather
 * than a phonetic "Main Road" — but a member surnamed Main must never become
 * ಮುಖ್ಯ, which is exactly what one shared dictionary would have done.
 */
/**
 * The parts Kannada names are actually built from.
 *
 * This is the structural answer to the one thing a phonetic engine can never
 * do: English spelling does not write vowel length, and Indian names are full
 * of long vowels. Read purely by sound, "Basavaraj" is ಬಸವರಜ್ and "Manjunath"
 * is ಮಂಜುನತ್ — neither is the name.
 *
 * Listing every name would be hopeless, but names here are COMPOSITIONAL: a
 * few dozen parts recombine endlessly (Basava+raj, Naga+raj, Manju+nath,
 * Chandra+shekhar, Shiva+kumar, Ganga+mma, Malla+ppa). Spelling the PARTS once,
 * with their true vowel lengths, gets a large share of a member roll exactly
 * right and keeps growing in value as parts are added.
 *
 * Values are combining forms — a part that ends a name carries its virama
 * (raj -> ರಾಜ್), a part that continues does not (naga -> ನಾಗ).
 *
 * A word is only rebuilt this way when the WHOLE word is covered by known
 * parts. A partial match is discarded and the word goes to the phonetic engine
 * instead, so an unknown name can never come out half-composed.
 */
const MORPHEMES: Record<string, { kn: string; hi: string }> = {
  // ── opening elements ──
  shiva: { kn: 'ಶಿವ', hi: 'शिव' },
  basava: { kn: 'ಬಸವ', hi: 'बसव' },
  basa: { kn: 'ಬಸ', hi: 'बस' },
  naga: { kn: 'ನಾಗ', hi: 'नाग' },
  rama: { kn: 'ರಾಮ', hi: 'राम' },
  soma: { kn: 'ಸೋಮ', hi: 'सोम' },
  deva: { kn: 'ದೇವ', hi: 'देव' },
  devendra: { kn: 'ದೇವೇಂದ್ರ', hi: 'देवेंद्र' },
  hanumantha: { kn: 'ಹನುಮಂತ', hi: 'हनुमंत' },
  hanuma: { kn: 'ಹನುಮ', hi: 'हनुम' },
  manju: { kn: 'ಮಂಜು', hi: 'मंजु' },
  chandra: { kn: 'ಚಂದ್ರ', hi: 'चंद्र' },
  ravi: { kn: 'ರವಿ', hi: 'रवि' },
  hari: { kn: 'ಹರಿ', hi: 'हरि' },
  malla: { kn: 'ಮಲ್ಲ', hi: 'मल्ल' },
  channa: { kn: 'ಚನ್ನ', hi: 'चन्न' },
  ninga: { kn: 'ನಿಂಗ', hi: 'निंग' },
  linga: { kn: 'ಲಿಂಗ', hi: 'लिंग' },
  sanga: { kn: 'ಸಂಗ', hi: 'संग' },
  ganga: { kn: 'ಗಂಗ', hi: 'गंग' },
  yalla: { kn: 'ಯಲ್ಲ', hi: 'यल्ल' },
  kalla: { kn: 'ಕಲ್ಲ', hi: 'कल्ल' },
  sharana: { kn: 'ಶರಣ', hi: 'शरण' },
  veera: { kn: 'ವೀರ', hi: 'वीर' },
  bheema: { kn: 'ಭೀಮ', hi: 'भीम' },
  sidda: { kn: 'ಸಿದ್ದ', hi: 'सिद्द' },
  siddha: { kn: 'ಸಿದ್ಧ', hi: 'सिद्ध' },
  guru: { kn: 'ಗುರು', hi: 'गुरु' },
  srini: { kn: 'ಶ್ರೀನಿ', hi: 'श्रीनि' },
  sri: { kn: 'ಶ್ರೀ', hi: 'श्री' },
  pra: { kn: 'ಪ್ರ', hi: 'प्र' },
  hire: { kn: 'ಹಿರೇ', hi: 'हिरे' },
  // ── closing elements ──
  raj: { kn: 'ರಾಜ್', hi: 'राज' },
  raja: { kn: 'ರಾಜ', hi: 'राज' },
  nath: { kn: 'ನಾಥ್', hi: 'नाथ' },
  natha: { kn: 'ನಾಥ', hi: 'नाथ' },
  shekhar: { kn: 'ಶೇಖರ್', hi: 'शेखर' },
  sekhar: { kn: 'ಶೇಖರ್', hi: 'शेखर' },
  kumar: { kn: 'ಕುಮಾರ್', hi: 'कुमार' },
  kumara: { kn: 'ಕುಮಾರ', hi: 'कुमार' },
  kash: { kn: 'ಕಾಶ್', hi: 'काश' },
  vas: { kn: 'ವಾಸ್', hi: 'वास' },
  math: { kn: 'ಮಠ', hi: 'मठ' },
  swamy: { kn: 'ಸ್ವಾಮಿ', hi: 'स्वामी' },
  swami: { kn: 'ಸ್ವಾಮಿ', hi: 'स्वामी' },
  // gendered honorific endings: -appa (m), -amma (f), -avva (f)
  ppa: { kn: 'ಪ್ಪ', hi: 'प्प' },
  mma: { kn: 'ಮ್ಮ', hi: 'म्म' },
  vva: { kn: 'ವ್ವ', hi: 'व्व' },
};

/** Longest first, so "basava" is tried before "basa". */
const MORPHEME_KEYS = Object.keys(MORPHEMES).sort((a, b) => b.length - a.length);

/**
 * Rebuild a word from known parts, or return null if it cannot be covered.
 *
 * All-or-nothing on purpose: a half-known word is worse than an unknown one,
 * because the known half looks authoritative. A single part covering the whole
 * word is fine — that is simply a dictionary hit.
 */
function composeFromMorphemes(word: string, script: TransliterableScript): string | null {
  let out = '';
  let i = 0;
  while (i < word.length) {
    const key = MORPHEME_KEYS.find((k) => word.startsWith(k, i));
    if (!key) return null;
    // A part beginning with a vowel cannot simply be appended: the vowel
    // belongs on the preceding consonant as a matra, not as its own letter.
    // "raj" + "esh" would read ರಾಜ್ಏಶ್ where the name is ರಾಜೇಶ್.
    if (i > 0 && 'aeiou'.includes(key[0])) return null;
    out += MORPHEMES[key][script];
    i += key.length;
  }
  return out || null;
}

/**
 * Surname endings whose spelling is fixed, whatever precedes them.
 *
 * North Karnataka surnames are overwhelmingly stem + ending — Giddannavar,
 * Hallannavar, Mallannavar all end ಣ್ಣವರ್ with the retroflex nasal, which
 * no roman spelling records. Unlike MORPHEMES these do NOT need the whole word
 * to be known: the stem is sounded out and the ending is spelled, which is
 * exactly how these names are actually built.
 *
 * Only applied when the stem ends in a vowel, so the ending never lands on a
 * consonant that has already taken a virama.
 */
const SUFFIXES: Record<string, { kn: string; hi: string }> = {
  // ನ್ನವರ, with the DENTAL ನ್ನ and no closing virama — confirmed against the
  // family that carries the name. Google reads it ಣ್ಣವರ್ with the retroflex,
  // and this rule followed Google until a member of the society said
  // otherwise; a transliteration model is a good guide to how a word sounds
  // and a poor authority on how a local surname is actually written.
  nnavar: { kn: 'ನ್ನವರ', hi: 'न्नवर' },
  ppanavar: { kn: 'ಪ್ಪನವರ', hi: 'प्पनवर' },
  navar: { kn: 'ನವರ', hi: 'नवर' },
  kar: { kn: 'ಕರ್', hi: 'कर' },
  gol: { kn: 'ಗೋಳ', hi: 'गोळ' },
  // Community and honorific endings. A whole-word entry never fires inside a
  // compound, and a member roll is full of Annegowda and Shivagowda —
  // "gowda" sounded out from scratch gave the dental ಗೌದ.
  gowda: { kn: 'ಗೌಡ', hi: 'गौड़ा' },
  gouda: { kn: 'ಗೌಡ', hi: 'गौड़ा' },
  shetty: { kn: 'ಶೆಟ್ಟಿ', hi: 'शेट्टी' },
  shetti: { kn: 'ಶೆಟ್ಟಿ', hi: 'शेट्टी' },
  reddy: { kn: 'ರೆಡ್ಡಿ', hi: 'रेड्डी' },
  patil: { kn: 'ಪಾಟೀಲ್', hi: 'पाटील' },
  murthy: { kn: 'ಮೂರ್ತಿ', hi: 'मूर्ति' },
  murthi: { kn: 'ಮೂರ್ತಿ', hi: 'मूर्ति' },
  achar: { kn: 'ಆಚಾರ್', hi: 'आचार' },
  shastri: { kn: 'ಶಾಸ್ತ್ರಿ', hi: 'शास्त्री' },
};

const SUFFIX_KEYS = Object.keys(SUFFIXES).sort((a, b) => b.length - a.length);

/** Sound out the stem, then spell the known ending. Null if none applies. */
function composeFromSuffix(
  word: string, script: TransliterableScript, table: ScriptTable,
): string | null {
  for (const key of SUFFIX_KEYS) {
    if (!word.endsWith(key) || word.length <= key.length) continue;
    const stem = word.slice(0, word.length - key.length);
    if (!'aeiou'.includes(stem[stem.length - 1])) continue;

    let head = transliterateWord(stem, table);
    // A stem-final 'e' carried into a compound is the LONG vowel: Annegowda is
    // ಅನ್ನೇಗೌಡ and Hiremath is ಹಿರೇಮಠ. (A name that simply ENDS in
    // 'e' is the opposite — Hegde is ಹೆಗಡೆ — so this applies only where an
    // ending follows.) Corrected on the MATRA rather than by respelling the
    // stem "annee", because the phonetic pre-pass reads a doubled e as the
    // long i and would give ಅನ್ನೀ.
    const shortE = table.matras['e'];
    const longE = table.matras['ee'];
    if (shortE && longE && shortE !== longE && head.endsWith(shortE)) {
      head = head.slice(0, -shortE.length) + longE;
    }
    return head + SUFFIXES[key][script];
  }
  return null;
}

/**
 * The English words that turn up inside Indian addresses and names.
 *
 * These are the engine's worst cases, and for a structural reason: the
 * phonetic rules are tuned for Indian names, where "t" is the dental ತ and "d"
 * the dental ದ. English works the other way round — Street, Sector, Market,
 * Post, District, Road and Block all take the RETROFLEX ಟ and ಡ — so every
 * rule that makes Hanumanthappa right makes Street wrong. Scored against
 * Google, this one clash accounted for most of the disagreements.
 *
 * No heuristic can separate the two sets reliably ("Anand" and "Old" give the
 * rules nothing to go on), but the English vocabulary that appears in an
 * address is small, closed and highly repetitive, so it is simply spelled out.
 * Anything not here still goes through the rules.
 *
 * Spellings were taken from Google's transliteration, checked one by one —
 * which is also why a few deliberately DIFFER from it. Google reads Bangalore
 * as ಬ್ಯಾಂಗಲೋರ್ and Belgaum as ಬೆಳಗಾಂ, sounding out the colonial spelling;
 * the Kannada names of those cities are ಬೆಂಗಳೂರು and ಬೆಳಗಾವಿ, and a member's
 * address should carry the name the city actually has. Those live in
 * NAME_BOOK and win, because a real name beats a phonetic reading.
 */
const ENGLISH_WORDS: Record<string, { kn: string; hi: string }> = {
  // ── document types, as the KYC screens name them ──
  aadhaar: { kn: 'ಆಧಾರ್', hi: 'आधार' },
  aadhar: { kn: 'ಆಧಾರ್', hi: 'आधार' },
  card: { kn: 'ಕಾರ್ಡ್', hi: 'कार्ड' },
  permanent: { kn: 'ಪರ್ಮನೆಂಟ್', hi: 'परमानेंट' },
  account: { kn: 'ಅಕೌಂಟ್', hi: 'अकाउंट' },
  number: { kn: 'ನಂಬರ್', hi: 'नंबर' },
  voter: { kn: 'ವೋಟರ್', hi: 'वोटर' },
  id: { kn: 'ಐಡಿ', hi: 'आईडी' },
  driving: { kn: 'ಡ್ರೈವಿಂಗ್', hi: 'ड्राइविंग' },
  licence: { kn: 'ಲೈಸೆನ್ಸ್', hi: 'लाइसेंस' },
  license: { kn: 'ಲೈಸೆನ್ಸ್', hi: 'लाइसेंस' },
  passport: { kn: 'ಪಾಸ್‌ಪೋರ್ಟ್', hi: 'पासपोर्ट' },
  ration: { kn: 'ರೇಷನ್', hi: 'राशन' },
  pan: { kn: 'ಪ್ಯಾನ್', hi: 'पैन' },
  // ── address vocabulary ──
  layout: { kn: 'ಲೇಔಟ್', hi: 'लेआउट' },
  road: { kn: 'ರೋಡ್', hi: 'रोड' },
  cross: { kn: 'ಕ್ರಾಸ್', hi: 'क्रॉस' },
  main: { kn: 'ಮೇನ್', hi: 'मेन' },
  street: { kn: 'ಸ್ಟ್ರೀಟ್', hi: 'स्ट्रीट' },
  colony: { kn: 'ಕಾಲೋನಿ', hi: 'कॉलोनी' },
  circle: { kn: 'ಸರ್ಕಲ್', hi: 'सर्कल' },
  extension: { kn: 'ಎಕ್ಸಟೆನ್ಶನ್', hi: 'एक्सटेंशन' },
  block: { kn: 'ಬ್ಲಾಕ್', hi: 'ब्लॉक' },
  phase: { kn: 'ಫೇಸ್', hi: 'फेज़' },
  sector: { kn: 'ಸೆಕ್ಟರ್', hi: 'सेक्टर' },
  near: { kn: 'ನಿಯರ್', hi: 'नियर' },
  opposite: { kn: 'ಆಪೋಸಿಟ್', hi: 'ऑपोजिट' },
  temple: { kn: 'ಟೆಂಪಲ್', hi: 'टेंपल' },
  school: { kn: 'ಸ್ಕೂಲ್', hi: 'स्कूल' },
  college: { kn: 'ಕಾಲೇಜ್', hi: 'कॉलेज' },
  hospital: { kn: 'ಆಸ್ಪತ್ರೆ', hi: 'हॉस्पिटल' },
  market: { kn: 'ಮಾರ್ಕೆಟ್', hi: 'मार्केट' },
  post: { kn: 'ಪೋಸ್ಟ್', hi: 'पोस्ट' },
  village: { kn: 'ವಿಲೇಜ್', hi: 'विलेज' },
  district: { kn: 'ಡಿಸ್ಟ್ರಿಕ್ಟ್', hi: 'डिस्ट्रिक्ट' },
  taluk: { kn: 'ತಾಲೂಕ', hi: 'तालुक' },
  taluka: { kn: 'ತಾಲೂಕ', hi: 'तालुक' },
  house: { kn: 'ಹೌಸ್', hi: 'हाउस' },
  building: { kn: 'ಬಿಲ್ಡಿಂಗ್', hi: 'बिल्डिंग' },
  apartment: { kn: 'ಅಪಾರ್ಟ್‌ಮೆಂಟ್', hi: 'अपार्टमेंट' },
  floor: { kn: 'ಫ್ಲೋರ್', hi: 'फ्लोर' },
  stage: { kn: 'ಸ್ಟೇಜ್', hi: 'स्टेज' },
  town: { kn: 'ಟೌನ್', hi: 'टाउन' },
  city: { kn: 'ಸಿಟಿ', hi: 'सिटी' },
  park: { kn: 'ಪಾರ್ಕ್', hi: 'पार्क' },
  garden: { kn: 'ಗಾರ್ಡನ್', hi: 'गार्डन' },
  bazaar: { kn: 'ಬಜಾರ್', hi: 'बाज़ार' },
  bank: { kn: 'ಬ್ಯಾಂಕ್', hi: 'बैंक' },
  office: { kn: 'ಆಫೀಸ್', hi: 'ऑफिस' },
  // ── direction and qualifier words ──
  new: { kn: 'ನ್ಯೂ', hi: 'न्यू' },
  old: { kn: 'ಓಲ್ಡ್', hi: 'ओल्ड' },
  east: { kn: 'ಈಸ್ಟ್', hi: 'ईस्ट' },
  west: { kn: 'ವೆಸ್ಟ್', hi: 'वेस्ट' },
  north: { kn: 'ನಾರ್ತ್', hi: 'नॉर्थ' },
  south: { kn: 'ಸೌತ್', hi: 'साउथ' },
  // ── honorific spellings people use in addresses ──
  sree: { kn: 'ಶ್ರೀ', hi: 'श्री' },
  shree: { kn: 'ಶ್ರೀ', hi: 'श्री' },
  shri: { kn: 'ಶ್ರೀ', hi: 'श्री' },
  sai: { kn: 'ಸಾಯಿ', hi: 'साई' },
  nagar: { kn: 'ನಗರ', hi: 'नगर' },
};

/**
 * This converts SCRIPT, never meaning.
 *
 * An earlier version translated a handful of address words — Road became ರಸ್ತೆ,
 * Layout became ಬಡಾವಣೆ. That is the wrong job: the clerk is writing down what a
 * member said their address is, and "Sree Sai Layout" is the layout's NAME, not
 * a description of it. Rewriting it to ಬಡಾವಣೆ changes the address; sounding it
 * out as ಲೇಔಟ್ is the address, in a script the clerk can read. It is also what
 * Google's transliteration does, which is the behaviour people expect.
 */

/** Has this string any character outside the Latin range worth converting? */
export function isLatin(text: string): boolean {
  return /[A-Za-z]/.test(text ?? '');
}

/** Is this text already in the target script? Then leave it entirely alone. */
export function isAlreadyInScript(text: string, script: TransliterableScript): boolean {
  if (!text) return false;
  const range = script === 'kn' ? /[ಀ-೿]/ : /[ऀ-ॿ]/;
  return range.test(text);
}

/**
 * Carry a word across into the target script, by sound.
 *
 * Walks the input left to right, always taking the LONGEST spelling that
 * matches at the cursor — that is what keeps "sh" from being read as "s"+"h".
 * A consonant is written, then whatever vowel follows decides whether it
 * keeps its inherent 'a', takes a matra, or is killed with a virama.
 */
function transliterateWord(word: string, table: ScriptTable): string {
  let src = applyPrecisionMarkers(word);
  for (const [from, to] of PHONETIC_KEYS) {
    if (from === 'gu') continue; // handled naturally; kept in the list as documentation
    src = src.split(from).join(to);
  }

  let out = '';
  let i = 0;
  let atWordStart = true;

  while (i < src.length) {
    const ch = src[i];

    // Digits and anything we do not recognise pass straight through, so a
    // house number or a hyphen in a name survives untouched.
    if (ch >= '0' && ch <= '9') {
      // Unreachable in practice — a token with a digit is returned whole,
      // above — but kept so a stray digit can never fall through as nothing.
      out += ch;
      i += 1;
      atWordStart = false;
      continue;
    }
    // The precision sentinels are letters as far as this loop is concerned;
    // without them here they fall through as punctuation, are emitted raw and
    // reset the word-start flag — which turned "haLLi" into ಹಇ.
    if (!/[a-z-]/.test(ch)) {
      out += ch;
      i += 1;
      atWordStart = true;
      continue;
    }

    // A vowel at the start of a word is a letter in its own right; anywhere
    // else it has already been consumed as a consonant's matra.
    if (atWordStart) {
      const v = VOWEL_KEYS.find((k) => src.startsWith(k, i));
      if (v && !CONSONANT_KEYS.some((k) => src.startsWith(k, i))) {
        out += table.vowels[normaliseVowel(v)] ?? '';
        i += v.length;
        atWordStart = false;
        continue;
      }
    }

    const cons = CONSONANT_KEYS.find((k) => src.startsWith(k, i));
    if (!cons) {
      // A vowel standing where a consonant was expected is a second vowel in a
      // row, and these scripts write that as the vowel's own letter — the same
      // form used at the start of a word. Without this the letter fell through
      // the bottom of the loop and was emitted as raw Latin: "Nayak" came out
      // as ನೈaâ€ಕ್, with an English 'a' sitting inside the Kannada.
      const hiatus = VOWEL_KEYS.find((k) => src.startsWith(k, i));
      if (hiatus) {
        out += table.vowels[normaliseVowel(hiatus)] ?? '';
        i += hiatus.length;
        atWordStart = false;
        continue;
      }
      out += ch; i += 1; atWordStart = false; continue;
    }

    // 'c' alone is not a sound in these scripts — it is 'k' before a/o/u and
    // 's' before e/i, exactly as in English.
    const key = cons === 'c'
      ? (/^[ei]/.test(src.slice(i + 1)) ? 's' : 'k')
      : cons;
    out += table.consonants[key] ?? '';
    i += cons.length;
    atWordStart = false;

    // A nasal becomes the anusvara mark only before a STOP — k/g, ch/j, t/d,
    // p/b — which is where these scripts actually use it (Venkatesh =
    // ವೆಂಕಟೇಶ್). Before a glide or a sibilant it stays a real consonant and
    // joins: firing on everything turned Ramya into ರಂಯ, when it is ರಮ್ಯ.
    if ((key === 'n' || key === 'm') && i < src.length && isStopAt(src, i)) {
      out = out.slice(0, -(table.consonants[key] ?? '').length) + table.anusvara;
      continue;
    }

    const v = VOWEL_KEYS.find((k) => src.startsWith(k, i));
    if (v) {
      out += table.matras[normaliseVowel(v)] ?? '';
      i += v.length;
    } else {
      // No vowel follows: kill the inherent 'a'. This is the rule that makes
      // "Rajesh" end in ಶ್ rather than reading as "Rajesha".
      out += table.virama;
    }
  }
  return out;
}

/** The stops an anusvara may stand in front of. */
const STOPS = ['kh', 'gh', 'ch', 'jh', 'th', 'dh', 'ph', 'bh',
  'tt', 'dd', 'k', 'g', 'j', 't', 'd', 'p', 'b'];

function isStopAt(src: string, i: number): boolean {
  const c = CONSONANT_KEYS.find((k) => src.startsWith(k, i));
  return !!c && STOPS.includes(c);
}

/** Fold a spelling onto one of the vowels the tables actually hold. */
function normaliseVowel(v: string): string {
  if (v === 'ea') return 'ii';
  if (v === 'oa') return 'oo';
  // Gowda, Gouda, Chowdhury — English writes the au diphthong both ways, and
  // reading it as o + w produced ಗೊವ್ದ where the name is ಗೌಡ.
  if (v === 'ou' || v === 'ow') return 'au';
  if (v === 'aai') return 'ai';
  if (v === 'aau') return 'au';
  return v;
}

/**
 * The whole of a name or address, word by word.
 *
 * Text already in the target script is returned untouched, so a clerk who CAN
 * type Kannada is never fought with — and neither is a re-render of a value
 * that has already been converted once.
 */
/**
 * Is this word one we already know how to spell?
 *
 * True when a whole-word entry, a part-by-part rebuild or a known ending
 * covers it — all of which are deliberate, checked spellings — and false only
 * when the word falls through to the phonetic rules and is therefore a guess.
 *
 * Used to decide what is worth asking an outside service about. A society that
 * has opted into Google should still keep ರಸ್ತೆ for "Road" rather than Google's
 * ರೋಡ್, and ಶರ್ಮಾ rather than ಶರ್ಮ: a remote guess must not overrule a
 * spelling that was chosen. It also means only the genuinely unknown names
 * ever leave the co-operative, which is the smaller and better-defined set.
 */
export function hasKnownSpelling(
  word: string,
  script: TransliterableScript,
): boolean {
  const table = TABLES[script];
  if (!table) return false;
  const bare = (word ?? '').replace(/[^A-Za-z]/g, '').toLowerCase();
  if (!bare) return false;
  if (NAME_BOOK[bare] || ENGLISH_WORDS[bare]) return true;
  if (composeFromMorphemes(bare, script)) return true;
  if (composeFromSuffix(bare, script, table)) return true;
  return false;
}

export function transliterate(
  text: string,
  script: TransliterableScript,
): string {
  const table = TABLES[script];
  if (!table || !text) return text ?? '';
  if (isAlreadyInScript(text, script)) return text;
  if (!isLatin(text)) return text;
  return text
    .split(/(\s+)/)
    .map((part) => {
      if (/\s/.test(part)) return part;
      // Anything containing a digit is an identifier, not a word: a house
      // number, a PIN code, a door number like 12/A, an ordinal like 2nd.
      // These are read by couriers and the post office and must stay Latin —
      // converting them gave ೧೨ for a house number and ೨ಂದ್ for "2nd".
      if (/[0-9]/.test(part)) return part;
      // A known name part is written the way it is actually spelled, before
      // the phonetic engine gets a chance to guess its vowel lengths wrong.
      // Punctuation is kept so "Kumar," still matches "kumar".
      const bare = part.replace(/[^A-Za-z]/g, '').toLowerCase();
      // NAME_BOOK first: where a place has a real Kannada name, that beats a
      // phonetic reading of its English spelling.
      const known = NAME_BOOK[bare] ?? ENGLISH_WORDS[bare];
      if (known) return part.replace(/[A-Za-z]+/, known[script]);
      // Then try to rebuild it from known name PARTS, which is what carries the
      // vowel lengths English leaves out. Only a complete cover is accepted.
      const composed = composeFromMorphemes(bare, script);
      if (composed) return part.replace(/[A-Za-z]+/, composed);
      // Failing that, a known surname ENDING still fixes the half of the name
      // that roman spelling cannot record, with the stem sounded out.
      const suffixed = composeFromSuffix(bare, script, table);
      if (suffixed) return part.replace(/[A-Za-z]+/, suffixed);
      return transliterateWord(part, table);
    })
    .join('');
}

/** Which of the platform's languages this can write into. */
export function canTransliterateTo(lang: string | null | undefined): lang is TransliterableScript {
  return lang === 'kn' || lang === 'hi';
}
