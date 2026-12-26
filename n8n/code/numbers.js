// Shared number helpers. assemble.mjs puts this file in front of finalize.js and chat-finalize.js,
// because an n8n Code node cannot import a module.
// A printed number is only a match when both its value and its kind (dollars, percent, multiple, count) fit.
const PER = '(unit|townhome|apartment|home|door|key|bed|sf|psf|rsf|nrsf|sq\\.?\\s*ft|square foot|month|mo|year)\\b';
const kindless = m => !m[3] && !m[8] && !m[6] && !m[7] && !m[5].includes(',');
const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
/** "sixty-four apartments" -> "64 apartments". Only 13 and up, so "one of the" stays as it is. */
function digitsForWords(text) {
  const ones = 'one|two|three|four|five|six|seven|eight|nine', teens = 'ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen', tens = 'twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety';
  const small = `(?:(?:${tens})(?:[- ](?:${ones}))?|${teens}|${ones})`;
  return text.replace(new RegExp(`\\b(?:(${ones}) hundred(?: and)?(?: (${small}))?|(${small}))\\b`, 'gi'), (all, h, rest, plain) => {
    const add = t => String(t || '').toLowerCase().split(/[- ]/).reduce((n, w) => n + (WORDS[w] || 0), 0);
    const n = h ? add(h) * 100 + add(rest) : add(plain);
    return n >= 13 ? String(n) : all;
  });
}
/** Every number printed in a line: { value, base, kind: 'usd'|'pct'|'x'|'plain', per, scaled, index, end, step } (positions are in digitsForWords(text)) */
function numberTokens(text) {
  const s = digitsForWords(String(text == null ? '' : text));
  const re = /(\()?([-−–])?\s?(\$)?\s?([-−])?(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?|\.\d+)(?:\s?(million|billion|thousand)\b|(mm|bn|[mbk])\b)?(\s?%|\s?percent\b|\s?[x×](?![a-z0-9])|\s?times\b)?/gi;
  const out = [];
  let m;
  while ((m = re.exec(s))) {
    const start = m.index + m[0].search(/[\d.$(−–-]/);
    const before = s.slice(0, m.index + m[0].indexOf(m[5]));
    // Part of a word or code such as "T12", "B2" or "Q3": not a quantity.
    if (!m[3] && /[a-z]$/i.test(before)) continue;
    // Part of a date such as "October 2025" or "November 30, 2025".
    if (kindless(m) && /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+(\d{1,2},?\s+)?$/i.test(before)) continue;
    const base = Number(m[5].replace(/,/g, ''));
    const suffix = (m[6] || m[7] || '').toLowerCase();
    const mult = /^(million|mm|m)$/.test(suffix) ? 1e6 : /^(billion|bn|b)$/.test(suffix) ? 1e9 : /^(thousand|k)$/.test(suffix) ? 1e3 : 1;
    const tail = (m[8] || '').trim().toLowerCase();
    let kind = m[3] ? 'usd' : /%|percent/.test(tail) ? 'pct' : /[x×]|times/.test(tail) ? 'x' : 'plain';
    const end = m.index + m[0].length;
    const after = s.slice(end);
    // "94-96%": the first number of a range takes the unit of the second.
    if (kind === 'plain' && /^\s?[-–]\s?\d+(\.\d+)?\s?%/.test(after)) kind = 'pct';
    // A dash directly after a digit is a range, not a minus sign.
    const dash = m[2] && !/\d\s?$/.test(s.slice(0, m.index)) && (m[2] !== '–' || m[3]);
    const negative = !!(m[4] || dash || (m[1] && kind !== 'pct' && /^\s?\)/.test(after)));
    const decimals = (m[5].split('.')[1] || '').length;
    out.push({ value: (negative ? -1 : 1) * base * mult, base, kind, scaled: mult !== 1, per: (new RegExp('^\\)?\\s*(?:\\/|per\\s+|an?\\s+)\\s*' + PER, 'i').exec(after) || /^\s*for each (?:of the \d+ )?(unit|apartment|home|townhome|door)/i.exec(after) || [])[1]?.toLowerCase() || null, index: start, end, step: mult / Math.pow(10, decimals), text: m[0].trim() });
  }
  return out;
}
const sameNumber = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
/** Numbers in prose, without labels such as "Year 1", "T-12", "12-month" or "page 4". */
function proseNumbers(text) {
  const cleaned = String(text || '')
    .replace(/\b\d{1,2}[- ]?(month|months|mo|year|yr|day|days|week|weeks)s?\b/gi, ' ')
    .replace(/\b(years?|yr|t-?|page|p\.|pages|phase|building|floor|level|class|line|section|type)\s*-?\d{1,4}\b/gi, ' ')
    .replace(/\b\d+(st|nd|rd|th)\b/gi, ' ');
  return numberTokens(cleaned);
}
/**
 * Is a number in prose backed by a source number? Rounding is allowed only to the precision the prose
 * itself prints ("$1.17 million" matches 1,170,000; "2010" never matches 2018).
 */
function supportedBy(token, sources) {
  return sources.some(s => {
    const kinds = token.kind === s.kind || token.kind === 'plain' || s.kind === 'plain';
    const d = Math.abs(Math.abs(token.value) - Math.abs(s.value));
    return kinds && (d <= 1e-9 * Math.max(1, Math.abs(s.value)) || ((token.scaled || token.step < 1 || s.exact === false) && d <= token.step / 2 + 1e-9));
  });
}
