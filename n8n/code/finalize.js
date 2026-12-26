// n8n Code node: "Validate and build report"
const prep = $('Prepare excerpts').first().json;
const res = $input.first().json;
const lines = new Map(prep.lines.map(l => [l.id, l]));
let out;
try {
  const text = res.output_text || (res.output || []).flatMap(o => o.content || []).find(c => c.type === 'output_text')?.text;
  out = JSON.parse(text);
  if (!out || typeof out !== 'object' || Array.isArray(out)) throw new Error('not a report');
  for (const k of ['fields', 'equityCashFlows', 'risks', 'opportunities', 'diligenceQuestions']) out[k] = (Array.isArray(out[k]) ? out[k] : []).filter(Boolean).slice(0, 60);
} catch (e) {
  const cut = res.status === 'incomplete' || res.incomplete_details;
  return [{ json: { ok: false, status: 502, error: cut ? 'The AI answer was cut off before it finished. Please try again.' : 'The AI response could not be read. Please try again.' } }];
}

// Some OMs print headings letter-spaced ("U N P R I C E D"); also check those lines with the spaces removed.
const spaced = s => { const t = String(s).trim().split(/\s+/); return t.length >= 6 && t.filter(x => x.length === 1).length / t.length >= 0.7; };
const flat = s => spaced(s) ? String(s).replace(/\s+/g, '') : String(s);
const both = s => String(s) + ' \n ' + flat(s);
const toNum = (v) => typeof v === 'number' ? v : (() => { const s = String(v).replace(/[$,%x×\s]/gi, ''); return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null; })();

// ---------- What each field must look like on its cited line ----------
// own: words that label the value. not: words that make it a different value, even next to the right label.
// kinds: how the number may be printed. 'plain' covers tables that leave out $ or %.
const UNIT_WORDS = 'units?|apartments?|residences|homes|doors|keys?|sites?|townhomes|suites';
const OTHER_MARKET = 'submarket|sub-market|market|metro|competing|competitive|comparable|comps?|peers?|nearby|neighboring|similar|county|citywide|region|regional|radius|trade area|competitors?';
const RULES = {
  noi: { name: 'NOI', own: /\bn\.?o\.?i\b|net operating income/i, not: /retail|commercial|per (unit|bed|key|site|sf)\b|prior|previous|preceding/i, kinds: ['usd', 'plain'], money: true, period: 'hist' },
  projectedNoi: { name: 'pro forma NOI', own: /\bn\.?o\.?i\b|net operating income/i, not: /retail|commercial|per (unit|bed|key|site|sf)\b/i, kinds: ['usd', 'plain'], money: true, period: 'proj' },
  askingPrice: { name: 'asking price', own: /\bask|price|pricing|offered (at|for)|guidance|seeking/i, not: /assessed|loan|mortgage|per unit|per sf|replacement|last (sale|sold)|purchased|sold for|traded/i, kinds: ['usd', 'plain'], money: true, per: [] },
  pricePerUnit: { name: 'price per unit', own: /per (unit|door|key|site|apartment|home)|\/\s?(unit|door|key|site)|price/i, not: /rent|noi|expense|reserve|per bed|tax|sold|traded|comparable/i, kinds: ['usd', 'plain'], per: ['unit', 'door', 'key', 'site', 'apartment', 'home', 'townhome'] },
  annualDebtService: { name: 'annual debt service', own: /debt service|payments?\b|principal (and|&) interest|\bp\s?&\s?i\b/i, not: /month|quarter|semi-?annual|coverage|dscr|after debt|cash flow|once |amortization (begins|starts)|after (the )?(interest|io)\b/i, kinds: ['usd', 'plain'], money: true, per: ['year'] },
  averageRent: { name: 'average rent', own: /rents?\b|residents pay|average (monthly )?rate/i, not: /growth|newest|per (sf|square)|psf|concession|gross|retail|market|bed|(park|community|resident|tenant|company)[- ]owned|\bpoh\b|rental homes?|home[- ]only/i, kinds: ['usd', 'plain'], per: ['month', 'mo', 'unit', 'bed', 'site', 'apartment', 'home', 'townhome'] },
  occupancy: { name: 'occupancy', own: /occup|\bleased/i, not: new RegExp(`parking|garage|vacan|economic|pre-?leas|break-?even|\\b(${OTHER_MARKET})\\b`, 'i'), kinds: ['pct'] },
  vacancy: { name: 'vacancy', own: /vacan/i, not: new RegExp(`\\b(${OTHER_MARKET})\\b`, 'i'), kinds: ['pct'] },
  parkingUtilization: { name: 'parking utilization', own: /parking|garage|stalls|spaces|utiliz/i, not: /ratio|residential/i, kinds: ['pct'] },
  rentGrowth: { name: 'rent growth', own: /(rent|revenue|income)s?\b.*(growth|increase|escalat|grow|rise|bump)|(growth|increase|escalat|grow|rise|bump).*\brents?|rent growth/i, not: /expense/i, kinds: ['pct'] },
  capRate: { name: 'cap rate', own: /cap(italization)?\.?[- ]rate|\bcap\b/i, not: new RegExp(`exit|terminal|reversion|residual|stabilized|pro[- ]?forma|y(ea)?r\\.? (\\d+|one)\\b|\\b(${OTHER_MARKET})\\b`, 'i'), kinds: ['pct'] },
  irr: { name: 'IRR', own: /\birr\b|internal rate of return/i, not: /typically|\b(sector|market)\b/i, kinds: ['pct'] },
  dscr: { name: 'DSCR', own: /dscr|\bdcr\b|debt[- ](service[- ])?cover|cover(s|age|ing)?\b/i, not: /minimum|required|covenant|break-?even|no less than|at least|lender|ebitda|covers? rent|rent cover/i, kinds: ['x', 'plain'] },
  equityMultiple: { name: 'equity multiple', own: /multiple|moic/i, not: /unlevered/i, kinds: ['x', 'plain'] },
  units: { name: 'units', own: new RegExp(`\\b(${UNIT_WORDS})\\b`, 'i'), not: new RegExp(`\\b(${OTHER_MARKET}|proposed|planned|pipeline|under construction|parking|garage|spaces|stalls|size|affordable|occupied|vacant|leased|rented|available|renovated|remaining|phase|additional)\\b`, 'i'), kinds: ['plain'], integer: true, noun: true, per: [] },
  yearBuilt: { name: 'year built', own: /built|year completed|completed|construct|vintage|delivered|opened|developed/i, not: /renovat|remodel|refurbish|updated|upgrad|moderni[sz]|expan|acquired|purchased/i, kinds: ['plain', 'date'], integer: true, year: true },
  retailArea: { name: 'retail area', own: /retail|commercial|\bgla\b|leasable|rentable|\b[nr]*sf\b|square feet/i, not: /acre|parking|per (sf|square)/i, kinds: ['plain'] },
};
const RANK = { High: 2, Medium: 1, Low: 0 };
const MARKET = new RegExp(`\\b(${OTHER_MARKET})\\b`, 'i');
// Changes and targets are not the metric itself: "NOI upside of $300,000", "occupancy has increased 4%", "an 8% preferred return".
const DELTA_BEFORE = /\b(upside|savings|premium|hurdle|grew|grown|rose|risen|increas\w*|reduc\w*|decreas\w*|declin\w*|improv\w*|fell|up|down)\s*(of|by|another|nearly|about|roughly|approximately|an?|an additional)?\s*$|\b(reduced|lowered|increased|decreased|up|down|grew|rose|fell)\b[^.]*\bfrom\s*$/i;
const DELTA_AFTER = /^\s*(of\s+)?(upside|increase|premium|reduction|hurdle|preferred|pref\b|savings|discount|higher|lower)/i;
const LATER_YEAR = /\by(ea)?r\.?\s?([2-9]|1\d|two|three|four|five|seven|ten)\b/i;
/** Blanks out side notes such as "(10-year hold)" or "(as of 9/30/2025)", keeping every position. */
const hideNotes = s => s.replace(/\([^()$%]*\)/g, m => (/[a-z]|\d\/\d/i.test(m) ? ' '.repeat(m.length) : m));
const NOUNS = /^\s*(?:[a-z-]+\s+){0,1}(beds?|bedrooms?|baths?|stalls?|spaces?|buildings?|stories|floors?|acres?|sf|square|years?|months?|miles?|tenants?|leases?)\b/i;
const EDGE = /[|;•·]|,(?!\d)|\band\b|\bwith\b|\bplus\b|\bversus\b|\bvs\b|\bbut\b|\bwhile\b|\. /i;
const letters = s => (String(s).match(/[a-z]/gi) || []).length;
const isProse = s => { const w = String(s).split(' '); return w.length >= 7 && w.filter(x => /^[a-z]{2,}/.test(x)).length >= w.length / 2; };
const indexOf = new Map(prep.lines.map((l, i) => [l.id, i]));
// Long OMs are trimmed, so the next line in the list is only a neighbour if it was also the next line in the PDF.
const adjacent = (a, b, step) => a && b && a.page === b.page && (a.n === undefined || b.n === undefined || b.n - a.n === step);
const neighbour = (src, step) => { const n = prep.lines[indexOf.get(src.id) + step]; return adjacent(src, n, step) ? n.text : ''; };

// Is a line the continuation of the sentence above? A bullet always starts a new one.
const wraps = (up, text) => (isProse(up) || (/[a-z].*,$/i.test(up) && /^(or|and|with|to|of|plus)\b/.test(text))) && !/[.:!?]$/.test(up) && !/^\s*[•·▪*–-]\s/.test(text);
/** The words before and after a number that describe it, not the number next to it. */
function around(src, text, tokens, k) {
  const t = tokens[k], prev = tokens[k - 1], next = tokens[k + 1];
  const cutFirst = s => { const m = EDGE.exec(s); return m ? [s.slice(0, m.index), s.slice(m.index + m[0].length)] : null; };
  let before = text.slice(prev ? prev.end : 0, t.index), after = text.slice(t.end, next ? next.index : undefined);
  if (prev) { const c = cutFirst(before); if (c) before = c[1]; }
  else {
    // A sentence wrapped over two lines: its start is on the line above.
    const up = neighbour(src, -1);
    if (wraps(up, text)) { const u = digitsForWords(up); const ut = numberTokens(u); let tail = u.slice(ut.length ? ut[ut.length - 1].end : 0).split(/\. /).pop(); const c = ut.length ? cutFirst(tail) : null; if (c) tail = c[1]; before = tail + ' ' + before; }
  }
  if (before.includes('. ')) before = before.split('. ').pop();
  const c = cutFirst(after); if (c) after = c[0];
  else if (!next && isProse(text) && !/[.:!?]$/.test(text)) after += ' ' + neighbour(src, 1).split(/[.,;]/)[0].slice(0, 60);
  const up = neighbour(src, -1);
  const sentence = (wraps(up, text) ? up.split(/\. /).pop() + ' ' : '') + text;
  return { before, after, sentence };
}
// Words that connect a second number to a label earlier in the sentence ("NOI of $1.0M, growing to $1.2M in Year 1").
const LINKING = /\b(an?|the|of|to|from|at|in|on|is|was|were|are|be|or|and|for|by|up|down|with|growing|grows?|grew|rising|rises?|rose|increasing|increases?|reaching|versus|vs|total|totals|totaling|annual|annually|yearly|per|year|years?|one|approximately|about|approx|roughly|currently|now|then|expected|sf|mm|million|thousand|percent|times|chg)\b/gi;
const unexplained = s => letters(String(s).replace(new RegExp(HIST.source, 'gi'), ' ').replace(new RegExp(PROJ.source, 'gi'), ' ').replace(LINKING, ' ')) > 2;
/**
 * Numbers and labels often sit on alternating lines. Whether the label is above or below is read from
 * the whole run: a run that starts with a number has its labels below.
 */
function stackedLabel(src) {
  const isNum = s => numberTokens(s).length > 0 && letters(s.replace(LINKING, '')) <= 2;
  const isLabel = s => s && !numberTokens(hideNotes(s)).length && s.split(' ').length <= 6 && !/[.!?]$/.test(s);
  const i0 = indexOf.get(src.id), i = i0;
  const at = k => (adjacent(src, prep.lines[k], k - i0) ? prep.lines[k].text : '');
  const alternates = (k, step) => { let c = k; for (;;) { if (Math.abs(c - k) > 40) return c; const n = at(c + step); if (!n || !(isNum(at(c)) ? isLabel(n) : isNum(n))) return c; c += step; } };
  const first = alternates(i, -1), last = alternates(i, 1);
  const above = at(i - 1), below = at(i + 1);
  if (isNum(at(first))) return [below];
  if (isNum(at(last))) return [above];
  return [above, below];
}
// ---------- Period columns ("T12 Actual | Year 1 Pro Forma") ----------
const HIST = /\b(12|twelve) months end|\bt-?\s?12\b|\bttm\b|\btrailing\b|\bactuals?\b|\bhistorical\b|\bin-?place\b|\bcurrent\b|\b20\d\d\s?a\b/i;
const PROJ = /pro[- ]?forma|\by(ea)?r\.?\s?(1|one)\b|\bforecast\w*|\bproject(ed|ion)\b|\bstabilized\b|\bunderwr\w+|\bbudget\w*|\b20\d\d\s?[ef]\b|\bfirst[- ]year\b/i;
/**
 * Reads the column names in a header line. A year can follow its label ("Actual 2025 Budget 2026") or come first
 * ("2025 Actual 2026 Budget"). Two or more labels followed by a year settle it. With one, both readings are returned,
 * and the number of amounts in the row decides.
 */
function headerCells(text) {
  // Each part between pipes is one column.
  const parts = text.split('|').filter(p => p.trim());
  if (parts.length > 1) {
    const read = parts.map(headerCells), cells = read.flatMap(h => h.layouts.find(l => l.length === 1) || h.cells);
    return { cells, layouts: [cells], rest: read.reduce((n, h) => n + h.rest, 0) };
  }
  const re = /(t-?\s?3(?:\s*annualized)?\b)|(t-?\s?12\b|ttm\b|trailing(?:\s*(?:12|twelve)[- ]?months?)?)|(20\d\d)(?:[-–/]\d\d)?\s?(a|e|f)?\b|(y(?:ea)?r\.?\s?(?:\d{1,2}|one)\b)|(%\s*(?:of\s+\w+|chg|change|var\w*|egi)?|\bvariance\b|\bchange\b)|((?:\$\s?\/|\$\s?per\s|per\s|\/)\s*(?:unit|sf|rsf|bed|door|key)\b|\bpsf\b)|(pro[- ]?forma|stabilized|projected|forecast|budget|underwriting|underwritten)|(actuals?|historical|in-?place|current|annualized)/gi;
  const found = [...text.matchAll(re)];
  const isYear = m => m && m[3] && !m[4], isLabel = m => m && (m[2] || m[8] || m[9]), isWord = m => m[8] || m[9];
  const gap = i => (i ? text.slice(found[i - 1].index + found[i - 1][0].length, found[i].index) : '|');
  const joined = i => !gap(i).replace(/[()\s]/g, '');
  const dated = i => !gap(i).replace(new RegExp(`\\b(${MONTH}|fy|fiscal|year|ending|ended)\\b|\\bfy$|[()\\s,.'’-]`, 'gi'), '');
  const read = labelFirst => {
    const cells = [];
    found.forEach((m, i) => {
      const cell = m[1] ? { cls: 'hist', rank: 1 } : m[2] ? { cls: 'hist', rank: 9999, open: true } : m[3] ? { cls: /[ef]/i.test(m[4] || '') ? 'proj' : 'hist', rank: Number(m[3]), bare: !m[4] }
        : m[5] ? { cls: /[^\d]1$|one$/i.test(m[5]) ? 'proj' : 'later' } : m[6] ? { cls: 'pct' } : m[7] ? { cls: 'per' } : m[8] ? { cls: 'proj', word: true, lead: true, open: true } : { cls: 'hist', rank: 9998, word: true, open: true };
      const last = cells[cells.length - 1];
      // "Actual 2025" and "T-12 Sep 2025": the year belongs to the label before it. In "Actual 2024 2025", so does the next year.
      if (isYear(m) && last?.open && dated(i) && (labelFirst || !joined(i))) { if (last.word && last.cls === 'hist') last.rank = cell.rank; last.open = false; last.dated = true; return; }
      if (labelFirst && isYear(m) && last?.dated && joined(i)) { cells.push({ cls: last.cls, rank: cell.rank, dated: true }); return; }
      const join = last && joined(i) && !last.dated && !(labelFirst && last.bare && isYear(found[i + 1]) && dated(i + 1));
      // "Pro Forma/Unit" is a per-unit column.
      if (join && cell.cls === 'per' && m[0].startsWith('/') && last.word) last.cls = 'per';
      // "T12 Actual", "2025 Budget" and "Year 1 Pro Forma" are one column each.
      else if (join && cell.word && !last.word && !['pct', 'per'].includes(last.cls)) { if (last.bare) last.cls = cell.cls; last.word = true; last.open = last.rank === 9999; }
      // "Pro Forma Yr 1"
      else if (join && last.lead && m[5]) { last.cls = cell.cls; last.lead = false; last.open = false; }
      else cells.push(cell);
    });
    return cells;
  };
  const periods = found.filter(m => !m[6] && !m[7]);
  const pairs = found.filter((m, i) => isLabel(m) && isYear(found[i + 1]) && dated(i + 1)).length;
  // "2025 Actual 2026 Budget" ends with a label, so its years come first. "2024 2025 Budget 2026" ends with a year.
  const starts = isYear(periods[0]), last = periods[periods.length - 1];
  const labelFirst = pairs > 0 && !isWord(last) && (!starts || isYear(last));
  const layouts = !labelFirst ? [read(false)] : pairs > 1 || starts ? [read(true)] : [read(false), read(true)];
  return { cells: layouts[0], layouts, rest: letters(text) - letters(found.map(m => m[0]).join('')) };
}
const memo = fn => { const seen = new Map(); return key => { if (!seen.has(key)) seen.set(key, fn(key)); return seen.get(key); }; };
const cellsOf = memo(headerCells);
/** A line that is the header of one column, such as "Trailing 12 (Aug 2025)" or "$ / Bed". */
const singleHeader = memo(text => {
  if (text.length > 34 || numberTokens(text).some(t => t.kind !== 'plain' || t.scaled)) return null;
  const h = cellsOf(text);
  const named = h.cells.filter(c => !c.bare);
  const cells = named.length ? named : h.cells;
  return cells.length && h.rest <= 6 && cells.every(c => c.cls === cells[0].cls) ? cells[0] : null;
});
/** "2024 2025 2026" with "Actual Actual Budget" on the line above or below it. */
function twoLineHeader(i) {
  const years = cells => cells.every(c => c.bare), words = cells => cells.every(c => c.word && !c.dated && c.rank !== 9999);
  const here = cellsOf(prep.lines[i].text);
  if (here.cells.length < 2 || here.rest > 24) return null;
  for (const step of [-1, 1]) {
    const other = prep.lines[i + step];
    if (!other || other.page !== prep.lines[i].page) continue;
    const there = cellsOf(other.text);
    if (there.cells.length !== here.cells.length || there.rest > 24) continue;
    const [y, w] = years(here.cells) && words(there.cells) ? [here, there] : words(here.cells) && years(there.cells) ? [there, here] : [];
    if (y) return w.cells.map((c, k) => (c.cls === 'hist' ? { ...c, rank: y.cells[k].rank } : c));
  }
  return null;
}
/** Which column a number in a table row belongs to, or null when the layout does not say. */
function columnOf(src, tokens, k) {
  if (src.inTable || tokens.length > 30) return null; // checkInTable already knows the column
  // The 12 in "T-12 NOI $970,000" is not a column.
  const it = tokens[k], real = tokens.filter(t => t === it || Math.abs(t.value) !== 12 || !/\bt-?\s?$/i.test(src.text.slice(0, t.index)));
  if (real.length < tokens.length) return columnOf(src, real, real.indexOf(it));
  const at = indexOf.get(src.id);
  const fit = cells => {
    if (!cells.some(c => ['hist', 'proj', 'later'].includes(c.cls))) return null;
    if (cells.length === tokens.length) return { cell: cells[k], cells };
    const c2 = cells.filter(c => c.cls !== 'pct'), t2 = tokens.filter(t => t.kind !== 'pct');
    return c2.length === t2.length && t2.includes(tokens[k]) ? { cell: c2[t2.indexOf(tokens[k])], cells } : null;
  };
  for (let i = at - 1; i >= Math.max(0, at - 40); i--) {
    const l = prep.lines[i];
    if (l.page !== src.page) break;
    if (isProse(l.text)) continue;
    // "Actual 2025 NOI $720,000" is a row of data, not a header.
    if (numberTokens(l.text).some(t => t.kind === 'usd' || t.scaled || Math.abs(t.value) > 2100)) continue;
    const h = cellsOf(l.text);
    if (h.rest <= 24) for (const cells of [twoLineHeader(i) || [], ...h.layouts]) { const r = cells.length >= 2 && fit(cells); if (r) return r; }
    // One header per line, stacked.
    if (!singleHeader(l.text)) continue;
    const stack = [];
    for (let j = i; j >= 0 && i - j < 14 && prep.lines[j].page === src.page; j--) { const c = singleHeader(prep.lines[j].text); if (!c) break; stack.unshift(c); }
    const r = stack.length >= 2 && fit(stack); if (r) return r;
  }
  return null;
}
const periodClass = s => { const h = HIST.test(s), p = PROJ.test(s); return h === p ? null : h ? 'hist' : 'proj'; };
/** The period named by the closest heading above, for statements with a single column. */
function headingPeriod(src) {
  const at = indexOf.get(src.id);
  for (let i = at - 1; i >= Math.max(0, at - 40); i--) {
    const l = prep.lines[i];
    if (l.page !== src.page) break;
    if (l.text.length > 60 || isProse(l.text) || numberTokens(l.text).some(t => t.kind === 'usd' || Math.abs(t.value) > 9999)) continue;
    const cls = LATER_YEAR.test(l.text) ? 'later' : periodClass(l.text);
    if (cls) return cls;
  }
  return null;
}
const thousandsFrom = new Map();
const IN_THOUSANDS = /\(\s*(in\s+)?\$?\s?(000['’]?s?|thousands)\s*\)|\$\s?in thousands\b|\bin (us )?(\$|dollars? )?thousands\b(?! of)|(^|\s)\$\s?000['’]?s?(\s|\)|$)|(^|\s)\$?000['’]s\b/i;
prep.lines.forEach((l, i) => { if (!thousandsFrom.has(l.page) && !isProse(l.text) && IN_THOUSANDS.test(l.text)) thousandsFrom.set(l.page, i); });
const inThousands = src => { const from = thousandsFrom.get(src.page), at = indexOf.get(src.id); return from !== undefined && at >= from && at - from <= 60; };
// "In thousands" is about the table. A sentence below it ("or $656,880 per year.") prints whole dollars.
const inSentence = src => /[a-z][.,;]$/.test(src.text) || wraps(neighbour(src, -1), src.text);
const moneyValue = (t, src) => (inThousands(src) && !inSentence(src) && !t.scaled && Math.abs(t.value) < 1e6 ? t.value * 1000 : t.value);
const wholeDoc = prep.lines.map(l => l.text).join('\n');
const hasHomes = /apartment|multifamily|residential/i.test(wholeDoc);
const hasLevered = /(^|[^n])levered (irr|cash flow)/im.test(wholeDoc);

// ---------- Portfolios: whose number is it? ----------
// An OM can sell several properties at once. A figure for one of them must not be shown as the figure for the deal.
const COUNT = 'two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|[2-9]|[1-9]\\d';
// Plural, or "a two-property portfolio". "Two community pools" is one property.
const PLACES = '(?:properties|assets|communities|facilities|hotels|shopping centers)|(?:property|asset|community|facility|hotel)(?=[- ](?:portfolio|package|offering|sale))';
const MANY = new RegExp(`\\b(${COUNT})[- ](?:[a-z-]+ ){0,3}?(?:${PLACES})\\b`, 'i');
const DEAL = /\b(offering|offered|transaction|sale|portfolio|package|acquisition|acquire|comprised|comprises|consists?|covers)\b/i;
// "The sponsor manages twelve communities" and "three comparable properties sold" are about someone else's properties.
const OTHERS = /\b(sponsor|seller|owner|manager|management|buyer|tenant|lender|broker|developer|landlord)('s)?\b|\b(owns?|owned|operates?|manages?|managed|sold(?! together| as)|traded|comparables?|comps|competing|competitive|nearby|near|among|amongst|surrounded|adjacent|miles?|minutes?|surveyed|neighboring)\b/i;
const TITLE = /\bportfolio\b(?=\s*$|\s*[|–—-]|\s+(offering|investment|sale|memorandum)\b)/i;
// "The seller will convey both communities together in one transaction": a joint sale that never says "portfolio".
const TOGETHER = /\b(together|jointly|as (a|one) (single )?(package|portfolio|unit)|(in|as|through) (one|a single) (transaction|sale|closing|offering)|under (one|a single) (purchase )?(and sale )?(agreement|contract))\b|\bnot (be )?(sold|offered|available|conveyed|sell|offer) (separately|individually)\b/i;
const SELLING = /\b(will|shall|must|may|can|to|be|being|are|is)\s+(only |also |both |all )?(be )?(being )?(convey(ed|ing)?|sell(ing)?|sold|offer(ed|ing)?|transfer(red|ring)?|purchased?|acquired?|market(ed|ing)?|available)\b|\boffer(s|ed|ing)\b|\bfor sale\b/i;
// "The seller acquired both properties together in 2019" and "the comparables sold together" are not this sale.
const NOT_THIS_SALE = /\b(was|were|been|had|seller|sponsor|owner)\s+(\w+ly\s+)?(sold|acquired|purchased|bought|conveyed|transferred)\b|\b(comparables?|comps|competing|competitive|nearby|adjacent|neighboring|traded|not included|excluded)\b|\bnot (be )?(sold|offered|conveyed) (together|jointly)\b/i;
const SEVERAL = /\b(properties|assets|communities|facilities|hotels|complexes|(shopping )?centers)\b/i;
// "Juniper East and Juniper West", but not "Building A and Building B" or "the Land and Improvements".
const TWO_NAMES = /\b([A-Z][\w'’.-]*(?: [A-Z][\w'’.-]*)*),? (?:and|&) ([A-Z][\w'’.-]*(?: [A-Z][\w'’.-]*)*)/;
const PART = /\b(buildings?|phases?|parcels?|lots?|towers?|land|improvements|furniture|fixtures|equipment|seller|buyer|purchaser|broker|retail|residential|office|commercial|parking)\b/i;
const jointSale = x => {
  if (!TOGETHER.test(x) || !SELLING.test(x) || NOT_THIS_SALE.test(x)) return false;
  const names = TWO_NAMES.exec(x);
  return SEVERAL.test(x) || (!!names && !PART.test(names[0]));
};
let portfolioLine = prep.lines.find((l, i) => {
  const next = prep.lines[i + 1], third = prep.lines[i + 2];
  let text = l.text;
  if (next && wraps(l.text, next.text)) { text += ' ' + next.text; if (third && wraps(next.text, third.text)) text += ' ' + third.text; }
  if (l.page <= 2 && !isProse(l.text) && TITLE.test(l.text) && !OTHERS.test(l.text) && !/\bbuildings?\b/i.test(l.text)) return true;
  return text.split(/[.!?]\s/).some(x => (MANY.test(x) && DEAL.test(x) && !OTHERS.test(x)) || jointSale(x));
});
const WHOLE = new RegExp(`\\b(portfolio|combined|consolidated|aggregate|(?:both|all|${COUNT}) (?:[a-z-]+ ){0,2}?(?:${PLACES}))\\b`, 'i');
const NOT_WHOLE = /\b(each|every|per property|by property|one of|no|not|without)\b/i;
const ADDRESS = /\b\d{1,5}(?:-\d+)? (?:(?:[NSEW]\.?|[A-Z][\w'’.]*|\d+(?:st|nd|rd|th)) ){1,4}?(?:Street|St|Avenue|Ave|Road|Rd|Drive|Dr|Boulevard|Blvd|Way|Lane|Ln|Court|Ct|Place|Pl|Highway|Hwy|Parkway|Pkwy|Circle|Cir|Terrace|Trail|Pike|Loop)\b/;
const GENERIC = /\b(property|asset|financial|operating|investment|executive|offering|income|expenses?|cash flow|debt|loan|rent roll|unit mix|statements?|summary|highlights?|overview|details?|snapshot|information|schedule|results?|analysis|performance|metrics|terms|pricing|returns?|memorandum|annual|historical|key|facts|and|the|of|page|confidential|continued)\b/gi;
/** The name in a heading: "North Court Operating Statement" -> "North Court". Empty for "Operating Statement". */
const nameIn = text => { const t = text.replace(/:\s*$/, ''); return /^(property|asset)\s+(#?\d+|[a-z]|one|two|three)\b/i.test(t) ? t : letters(t.replace(GENERIC, ' ').replace(new RegExp(MONTH, 'gi'), ' ')) >= 3 ? t.replace(/\s+(financial|operating|investment|property|rent|income|cash|offering)\b.*$/i, '').trim() : ''; };
const QUALIFIER = /\b(allocated|allocation|actual|trailing|t-?\d+|ttm|twelve|months?|in-?place|current|currently|existing|pro ?-?forma|projected|budget(ed)?|forecast|stabilized|underwritten|year|net|gross|total|asking|purchase|list|offering|price|physical|economic|average|avg|number|no|going-?in|market|blended|weighted|by|per|at|as|for|in|with|a|an|is|was)\b/gi;
/** Whose row it is: "Maple Court T-12 NOI $420,000" -> { name }, "Total 216 $935,000" -> { whole }. */
function rowOwner(text) {
  const ends = [text.search(/[\d$]/), ...Object.values(RULES).map(x => text.search(x.own))].filter(i => i >= 0);
  const before = text.slice(0, Math.min(...ends, text.length)).trim();
  if (/^(grand |portfolio |combined )?totals?\W*$/i.test(before) && !isLabelled(text)) return { whole: true };
  const name = before.replace(GENERIC, ' ').replace(QUALIFIER, ' ').replace(new RegExp(MONTH, 'gi'), ' ');
  return /^[A-Z]/.test(before) && !WHOLE.test(before) && !isProse(text) && letters(name) >= 3 ? { name: before.replace(/\s+(t-?|trailing|actual|in-place|current|total)$/i, '') } : null;
}
const isLabelled = text => Object.values(RULES).some(x => x.own.test(text));
/** "Fernwood Apartments" is a name, although "apartments" is also a word for units. "Studio Apartments" is not. */
const isLabel = text => { const x = text.replace(/\s+(apartments?|apartment homes|residences|homes|townhomes|suites)$/i, ''); return isLabelled(x === text || /\b(studio|bed(room)?s?|renovated|available|vacant|model|total|number|affordable|market)\b/i.test(x) || !nameIn(x) ? text : x); };
/** The year in "Actual 2025 NOI" and the 12 in "T-12 NOI". */
const notAmount = t => t.kind === 'plain' && !t.scaled && !/,/.test(t.text) && Math.abs(t.value) < 2101;
/** { whole: true } for a figure of the whole deal, { name } for one property, {} when the layout does not say. */
function scopeOf(src, tokens = numberTokens(src.text), k = 0) {
  const at = indexOf.get(src.id), up = neighbour(src, -1);
  const sentence = (wraps(up, src.text) ? up.split(/\. /).pop() + ' ' : '') + src.text;
  const amounts = tokens.filter(t => !notAmount(t) || tokens.every(notAmount)).filter((t, i, tokens) => t.kind !== 'pct' || tokens.every(x => x.kind === 'pct'));
  const owner = rowOwner(src.text);
  if (owner) return owner;
  let whole = null, name = null;
  for (let i = at - 1; i >= Math.max(0, at - 60) && whole === null && !name; i--) {
    const l = prep.lines[i];
    if (l.page !== src.page) break;
    // The title of the memo, often repeated on every page, says nothing about the figures under it.
    if ((l === portfolioLine && !unstated.length) || (l.text.includes('|') && ADDRESS.test(l.text)) || unstated.filter(n => l.text.includes(n)).length > 1 || (TITLE.test(l.text) && !/\b(total|combined|consolidated|entire)\b/i.test(l.text))) continue;
    // "North Court is a 120-unit community" starts a section as well as a heading does.
    const subject = /^((?:[A-Z][\w'&.-]*\s+){1,5})(?:is|was|has|offers|features|contains|includes|consists|comprises|generated|produced|sits)\b/.exec(l.text)?.[1].trim();
    if (subject && nameIn(subject) && !isLabel(subject) && !WHOLE.test(subject) && !/^(the|this|these|it)(\s+(offering|transaction|sale|portfolio|package))?$/i.test(subject)) { name = subject; continue; }
    if (isProse(l.text) || subject) continue;
    if (numberTokens(l.text).some(t => t.kind !== 'plain' || t.scaled || /,/.test(t.text)) || /:\s*\S/.test(l.text)) continue;
    // "North Court | South Court | Portfolio Total": one column per property.
    if (amounts.length > 1 && /\s/.test(l.text.trim()) && !cellsOf(l.text).cells.length) {
      const end = /\b(total|portfolio|combined|consolidated)(\s+total)?\s*$/i.test(l.text), start = /^\W*(total|portfolio|combined|consolidated)\b(?!\s+\w+\s*$)/i.test(l.text);
      if (end !== start && !isLabelled(l.text) && nameIn(l.text.replace(/\b(total|portfolio|combined|consolidated)\b/gi, ' '))) return amounts[end ? amounts.length - 1 : 0] === tokens[k] ? { whole: true } : {};
    }
    if (/^(grand )?totals?\W*$/i.test(l.text)) { whole = true; continue; }
    const parts = l.text.split(/\s*[|–—]\s*|\s+-\s+/).filter(Boolean);
    const own = parts.filter(x => !WHOLE.test(x)).map(nameIn).find(Boolean);
    // The address under a property's name is not another name.
    const up = own && ADDRESS.test(own) ? neighbour(l, -1) : '';
    if (up && !isProse(up) && !numberTokens(up).length && nameIn(up) && !isLabel(up) && !WHOLE.test(up)) continue;
    if (own && !isLabel(own) && !cellsOf(own).cells.length) name = own;
    else if (parts.some(x => WHOLE.test(x) && !NOT_WHOLE.test(x))) whole = true;
  }
  const named = [...sectionNames].filter(n => sentence.toLowerCase().includes(n.toLowerCase()));
  if (WHOLE.test(sentence) && !NOT_WHOLE.test(sentence) && named.length !== 1) return { whole: true };
  if (named.length === 1) return { name: named[0] };
  return name ? { name } : whole ? { whole: true } : {};
}
const sectionNames = new Set();
/** Properties of a memo that sells several without saying so; filled in below. */
const unstated = [];
const ONE_PROPERTY = 'The OM covers several properties, and this figure is not given for the whole portfolio';

const NOT_PRINTED = 'Value not found on the cited line';
/** Checks one extracted number against its cited line: same value, same kind, right label, right period. */
function checkNumber(id, value, src) {
  const rule = RULES[id];
  const variants = [...(spaced(src.text) ? [flat(src.text)] : []), hideNotes(src.text), src.text];
  let reason = NOT_PRINTED, best = null;
  let seen = false;
  for (const raw of variants) {
    // Only read inside the side notes when the number is nowhere else on the line.
    if (seen) break;
    const masked = digitsForWords(raw), tokens = numberTokens(raw, id === 'yearBuilt');
    // Labels are read with the notes back in place, so "Cap Rate (Year 3)" still says year 3.
    const full = digitsForWords(src.text), text = full.length === masked.length ? full : masked;
    tokens.forEach((t, k) => {
      const v = rule.money ? moneyValue(t, src) : t.value;
      if (!sameNumber(Math.abs(v), Math.abs(value))) return;
      seen = true;
      const no = r => { reason = r; };
      const { before, after, sentence } = around(src, text, tokens, k);
      // "market-rate units" and "in the Denver metro" say nothing about whose number this is.
      const strip = s => s.replace(/market[- ]rate/gi, '');
      const near = strip(`${before} ${id === 'units' ? after.replace(/\b(in|near|located|on|at)\b.*$/i, '') : after}`);
      if (value < 0 && v >= 0) return no('The number is printed as a positive');
      if (id !== 'rentGrowth' && (DELTA_BEFORE.test(text.slice(0, t.index)) || DELTA_AFTER.test(text.slice(t.end)))) return no(`This is a change or a target, not ${rule.name}`);
      if (id === 'yearBuilt') {
        // "Built/Renovated 1974/2016", on one line or with the label above it
        const pair = /(built|completed|constructed)\s*(\/|&|and|\|)\s*(renov|remodel|updated)/i;
        if (pair.test(text) || (!letters(text) && stackedLabel(src).some(l => pair.test(l)))) {
          const years = tokens.filter(x => Number.isInteger(x.value) && x.value >= 1700 && x.value <= 2100);
          if (years[0] !== t) return no('This is a renovation year, not the year built');
          best = { value: t.value, level: letters(text) ? 'High' : 'Medium' };
          return;
        }
      }
      const inBefore = rule.own.test(before), inAfter = rule.own.test(after);
      const ownLine = inBefore || inAfter || rule.own.test(text) || (isProse(text) && rule.own.test(sentence));
      // ---- kind
      if (!rule.kinds.includes(t.kind) && !(rule.kinds.includes('pct') && t.kind === 'plain' && ownLine && Math.abs(v) <= 100 && !t.per && !tokens.some(x => x.kind === 'pct') && /%|percent/i.test(before))) return no(`The number is printed as ${{ pct: 'a percentage', usd: 'a dollar amount', x: 'a multiple', plain: 'a plain number' }[t.kind]}, which does not fit ${rule.name}`);
      if (t.per && rule.per && !rule.per.includes(t.per)) return no(`The number is a per-${t.per} figure, not ${rule.name}`);
      if (rule.integer && !Number.isInteger(v)) return no(`Not a whole number, so not ${rule.name}`);
      if (rule.year && (v < 1700 || v > 2100)) return no('Not a year');
      if (id === 'pricePerUnit' && !t.per && !/per (unit|door|key|site|apartment|home)|\/\s?(unit|door|key|site)/i.test(near)) return no('The number is not labelled as a per-unit figure');
      // ---- label
      const noun = NOUNS.exec(after);
      if (rule.noun && noun && !rule.own.test(after.slice(0, noun.index + noun[0].length))) return no(`The number counts ${noun[1].toLowerCase()}, not units`);
      let level = 'High';
      // The words that describe this number: always what comes before it, and what follows when the label is there.
      const said = inAfter && !inBefore ? near : letters(before) > 2 ? strip(before) : near;
      if (rule.not && rule.not.test(said) && !(id === 'capRate' && /going[- ]?in/i.test(said))) return no(`The cited line labels this number as something other than ${rule.name}`);
      if (id === 'occupancy' && hasHomes && /retail|commercial|shops?|storefront|office|tenant/i.test(said) && !/apartment|residential|unit|home/i.test(said)) return no('This is a commercial occupancy figure, not residential');
      if (id === 'irr' && /unlevered|unleveraged/i.test(said) && hasLevered) return no('This is the unlevered IRR; the OM also gives levered returns');
      if (id === 'capRate' && !/going[- ]?in|in[- ]place|current|trailing/i.test(near) && (/stabilized/i.test(after) || LATER_YEAR.test(after))) return no('This is a later cap rate, not the current one');
      if (id === 'units' && /^\s*(out )?of\s+\d/i.test(text.slice(t.end))) return no('This is part of the total, not the total number of units');
      if (id === 'occupancy' && /leased/i.test(said) && !/occup/i.test(said) && /occup\w*\W{0,3}\d/i.test(text)) return no('This is the leased share; the line also prints the occupied share');
      // A row such as "Leased 85%" under "Garage Spaces 224" is about parking, not homes.
      const above = [1, 2, 3].map(n => neighbour(src, -n)).filter(l => l.length < 60 && !isProse(l)).join(' ');
      const parkingRow = /\b(leased|occupied|utiliz\w*|rented)\b/i.test(text) && !/occupancy|apartment|residential|parking|garage/i.test(text) && /parking|garage|stalls/i.test(above);
      if (id === 'occupancy' && parkingRow) return no('This row belongs to the parking figures, not residential occupancy');
      // The average row of a unit mix: the rent label is in the table header.
      const rentRow = id === 'averageRent' && /\b(avg|average)\b/i.test(text) && !rule.own.test(text) && t.kind === 'usd' && !t.per
        && prep.lines.slice(Math.max(0, indexOf.get(src.id) - 25), indexOf.get(src.id)).some(l => l.page === src.page && /\brent\b/i.test(l.text) && /unit type|bed|avg|average|\bsf\b/i.test(l.text) && !numberTokens(l.text).length);
      if (rentRow) {
        level = 'Low';
        // "Current Rent | Pro Forma Rent"
        const periods = prep.lines.slice(Math.max(0, indexOf.get(src.id) - 25), indexOf.get(src.id)).filter(l => l.page === src.page).map(l => cellsOf(l.text).cells).reverse().find(c => c.length > 1) || [];
        const dollars = tokens.filter(x => x.kind === 'usd');
        if (periods.length === dollars.length && periods[dollars.indexOf(t)].cls !== 'hist') return no('This is the pro forma rent column');
      }
      else if (id === 'parkingUtilization' && parkingRow) level = 'Medium';
      else if (!inBefore && !inAfter) {
        if (!unexplained(text) && !wraps(neighbour(src, -1), text)) {
          // A number on its own line: its label is the line above or below it.
          const label = stackedLabel(src).find(s => rule.own.test(s) && (id === 'yearBuilt' || !(rule.not && rule.not.test(s))));
          if (!label) return no(`Nothing next to the number labels it as ${rule.name}`);
          if (id === 'yearBuilt' && rule.not.test(label) && k !== 0) return no('This is a renovation year, not the year built');
          level = 'Medium';
        } else {
          // The label is earlier in the row or sentence. Any other words next to the number would be a different label.
          if (!(isProse(text) || wraps(neighbour(src, -1), text) ? rule.own.test(sentence) : rule.own.test(text))) return no(`The cited line does not label this number as ${rule.name}`);
          if (unexplained(letters(before) > 2 ? before : after) || (rule.not && rule.not.test(near)) || (rule.kinds.includes('pct') && MARKET.test(sentence))) return no(`The cited line labels this number as something other than ${rule.name}`);
        }
      }
      if (rule.period && /\bper (unit|bed|key|site|sf)\b/i.test(text.slice(0, tokens[0].index))) return no('This is a per-unit row');
      if (id === 'noi' && v < 0 && value > 0) return no('The number is printed as a negative');
      // ---- period (trailing or pro forma)
      if (rule.period) {
        const col = columnOf(src, tokens, k);
        if (col) {
          if (col.cell.cls === 'per') return no('This is the per-unit column');
          if (col.cell.cls === 'later') return no('This column is a later year');
          if (col.cell.cls !== rule.period) return no(rule.period === 'hist' ? 'This is the pro forma column, not trailing NOI' : 'This is the trailing column, not pro forma NOI');
          if (rule.period === 'hist' && col.cells.some(c => c.cls === 'hist' && c.rank > col.cell.rank)) return no('The OM prints a more recent trailing period');
          // "Actual | Actual | Budget" with no years: either column could be the latest.
          if (rule.period === 'hist' && col.cells.filter(c => c.cls === 'hist' && c.rank === col.cell.rank).length > 1) level = 'Low';
        } else {
          const several = tokens.filter(x => x.kind !== 'pct' && !x.per).length > 1;
          if (LATER_YEAR.test(near)) return no('This is a later year');
          let cls = periodClass(before) || periodClass(after) || periodClass(text);
          if (!cls && !several && !isProse(text)) {
            const heading = headingPeriod(src);
            if (heading === 'later') return no('This is a later year');
            if (heading) { cls = heading; level = RANK[level] > 1 ? 'Medium' : level; }
          }
          if (cls && cls !== rule.period) return no(rule.period === 'hist' ? 'The cited line labels this as pro forma, not trailing NOI' : 'The cited line labels this as trailing, not pro forma NOI');
          if (!cls && rule.period === 'proj' && !several) return no('Nothing on the cited line says this NOI is pro forma');
          // A real table whose headers cannot be matched to its columns: keep the number, but say so.
          if (!cls && several) level = 'Low';
        }
      }
      if (id === 'occupancy') {
        const col = columnOf(src, tokens, k);
        if (col && col.cells.some(c => c.cls === 'hist')) {
          if (col.cell.cls !== 'hist') return no('This column is a projection, not current occupancy');
          if (col.cells.some(c => c.cls === 'hist' && c.rank > col.cell.rank)) return no('The OM prints a more recent occupancy');
        }
      }
      if (!rule.period) {
        // "Occupancy 96% 98% 93%": a comparison table, where the subject property is only one of the columns.
        const twin = o => o && o.kind === t.kind && !!o.per === !!t.per && !sameNumber(o.value, t.value) && letters(text.slice(Math.min(o.end, t.end), Math.max(o.index, t.index))) === 0 && !/[|;•,(\/]/.test(text.slice(Math.min(o.end, t.end), Math.max(o.index, t.index)));
        if (twin(tokens[k - 1]) || twin(tokens[k + 1])) level = 'Low';
      }
      const found = { value: rule.money ? v : t.value, level, per: t.per, scaledFromThousands: rule.money && v !== t.value, step: t.step };
      if (!best || RANK[level] > RANK[best.level]) best = found;
    });
    if (best) break;
  }
  return best ? { ok: true, ...best, value: Math.abs(best.value) * (value < 0 ? -1 : 1) } : { ok: false, reason };
}

// ---------- Tables with one row per property ----------
// "Property | Units | Trailing NOI" above "Portfolio Total | 155 | $1,750,000": the label is only in the header.
const PROPERTY_COLUMN = /^\W*(property|properties|assets?|community|communities|facility|hotel|site|location|address)( name)?\b/i;
const COLUMN = /\s*((?:(?:t-?\s?12|ttm|trailing(?: (?:12|twelve)(?: months?)?)?|current|in-?place|pro[- ]?forma|year \d+|(?:fy ?)?20\d\d|actual|budget|projected|stabilized|annual|total|avg\.?|average|physical|economic|no\. of|number of|# of|asking|purchase|going-?in)\s+)*(?:net operating income|noi|units?|occupancy|occ\.?|(?:price|noi|rent) ?(?:per|\/) ?(?:unit|sf)|price|cap rate|year built|rent|square feet|r?sf|revenue|egi|expenses|debt service|dscr|irr|value|acres|beds|keys)(?:\s*\([^)]*\))?)(?=\s|$)/iy;
const columnsIn = memo(text => {
  const first = PROPERTY_COLUMN.exec(text);
  if (!first) return null;
  const columns = []; COLUMN.lastIndex = first[0].length;
  for (let m, end = COLUMN.lastIndex; ; end = COLUMN.lastIndex) {
    if (!text.slice(end).trim()) return columns.length ? columns : null;
    if (!(m = COLUMN.exec(text))) return null;
    columns.push(m[1]);
  }
});
const pipes = text => { const c = text.split('|').map(x => x.trim()); while (c.length && !c[c.length - 1]) c.pop(); return c; };
/** { label, first, columns, cells } for a row whose columns line up with a header above it, or null. */
function tableRow(src) {
  const at = indexOf.get(src.id), piped = src.text.includes('|'), cells = pipes(src.text), tokens = numberTokens(src.text);
  if (!tokens.length) return null;
  for (let i = at - 1; i >= Math.max(0, at - 60); i--) {
    const l = prep.lines[i];
    if (l.page !== src.page || isProse(l.text) || l.text.includes('|') !== piped) return null;
    if (numberTokens(l.text).some(t => t.kind !== 'plain' || t.scaled || /,/.test(t.text)) || (!isLabelled(l.text) && numberTokens(l.text).length)) continue;
    // Comparables and rent surveys look the same, but list other people's properties.
    if (prep.lines.slice(Math.max(0, i - 4), i + 1).some(x => x.page === src.page && !isProse(x.text) && /\b(comparables?|comps|survey|compet\w+|market)\b/i.test(x.text))) return null;
    if (piped) { const h = pipes(l.text); return h.length === cells.length && h.length > 1 ? { label: cells.find(Boolean), first: h[0], columns: h.slice(1), cells: cells.slice(1) } : null; }
    const columns = columnsIn(l.text);
    return columns && columns.length === tokens.length ? { label: src.text.slice(0, tokens[0].index), first: l.text, columns, cells: tokens.map((t, k) => src.text.slice(t.index, tokens[k + 1]?.index)) } : null;
  }
  return null;
}
/** Is this row the whole portfolio? A plain "Total" also ends a unit mix, so its table has to list properties. */
function rowScope({ label, first }) {
  const s = label.replace(/[\s|:$(]+$/, '').trim();
  if (/\b(exclud\w*|excl|less|without|only|average)\b/i.test(s.replace(/\/.*$/, ''))) return {};
  if (/^((grand|combined|overall) )?totals?(\s*[/(&].*)?$/i.test(s)) return PROPERTY_COLUMN.test(first) ? { whole: true } : {};
  if (/^((entire|combined|consolidated|total|overall) )?(portfolio|combined|consolidated)( totals?)?(\s*[/(&].*)?$/i.test(s)) return { whole: true };
  return letters(s) >= 3 ? { name: s } : {};
}
/** checkNumber, and for a portfolio also the label in the table header. */
function checkInTable(id, value, src) {
  const r = checkNumber(id, value, src);
  if (r.ok || !portfolioLine) return r;
  const row = tableRow(src), rule = RULES[id];
  if (!row) return r;
  const mine = row.columns.map((c, k) => ({ c, k, cell: cellsOf(c).cells[0] })).filter(x => rule.own.test(x.c) && !(rule.not && rule.not.test(x.c)));
  let reason = r.reason;
  for (const { c, k, cell } of mine) {
    const one = checkNumber(id, value, { ...src, inTable: true, text: `${c}: ${row.cells[k]}` });
    if (!one.ok) { if (one.reason !== NOT_PRINTED) reason = one.reason; continue; }
    // "2024 NOI | 2025 NOI", or two columns that only a second header row tells apart.
    const rank = x => (x?.cls === 'hist' ? x.rank : x ? -1 : 0);
    if (rule.period !== 'proj' && cell && cell.cls !== 'hist') { reason = 'This column is a projection'; continue; }
    if (mine.some(x => x.k !== k && (rule.period === 'proj' ? x.cell?.cls === 'proj' : rank(x.cell) >= rank(cell)))) { reason = 'Another column has the same label or a more recent period'; continue; }
    return { ...one, level: one.level === 'High' ? 'Medium' : one.level, scope: rowScope(row) };
  }
  return { ok: false, reason };
}

// ---------- Several properties that the memo never announces ----------
// Two names, each with its own figures or listed as conveyed, and tied to this sale by their addresses or by the title.
// This is a weaker sign than a sentence that says so, so only figures under one of these names are held back.
const NOT_SUBJECT = /\b(comparab\w*|comps|survey|compet\w*|track record|sponsor|case stud\w*|experience|recent (sales|transactions|acquisitions)|other (properties|holdings|assets)|nearby|neighbou?r\w*|contacts?|brokers?|advisors?|market)\b/i;
const NOT_A_NAME = /\b(case|scenario|underwriting|lender|mortgage|loan|year|month|assum\w*|market|tenants?|leasing|management|component|wing|garage|pro ?forma)\b/i;
const ONE_ASSET = /\b(one|single|sole|integrated) (?!tenant|family|story|purchase)(?:[a-z-]+ ){0,2}?(property|asset|community)\b(?! (portfolio|package))/i;
/** Is this line in a section about someone else's properties, or a contact list? */
const aboutOthers = i => {
  for (let j = i; j >= Math.max(0, i - 40) && prep.lines[j].page === prep.lines[i].page; j--) {
    const x = prep.lines[j].text;
    if (isProse(x)) continue;
    if (NOT_SUBJECT.test(x)) return true;
    if (j < i && /\b(operating statement|financial|income|conveyed|schedule [a-z\d]|properties|offering)\b/i.test(x)) return false;
  }
  return false;
};
const plainName = n => { const x = nameIn(String(n || '').replace(/[|:,;(–—-]+\s*$/, '').replace(/^\W*\d+[.)]\s*/, '').replace(/['’]s?\s*$/, '').trim()); return x && /^[A-Z]/.test(x) && letters(x) > 3 && !PART.test(x) && !NOT_A_NAME.test(x) && !cellsOf(x).cells.length ? x : ''; };
const sameName = (a, b) => { const [x, y] = [a, b].map(n => n.toLowerCase().replace(/['’]s?$/, '')); return x === y || x.startsWith(y + ' ') || y.startsWith(x + ' '); };
/** The label is on the line itself or on one next to it. */
const nearLabel = (id, i) => [i - 1, i, i + 1].some(j => prep.lines[j] && RULES[id].own.test(prep.lines[j].text));
if (!portfolioLine && !prep.lines.some(l => ONE_ASSET.test(l.text) && !OTHERS.test(l.text))) {
  // Who has figures of their own, per metric.
  const owners = ['noi', 'projectedNoi', 'units', 'occupancy', 'capRate'].map(id => {
    const names = [];
    prep.lines.forEach((l, i) => nearLabel(id, i) && numberTokens(l.text).forEach((t, k, all) => {
      if (!RULES[id].kinds.includes(t.kind) || (RULES[id].money && notAmount(t))) return;
      if (aboutOthers(i) || !checkNumber(id, RULES[id].money ? moneyValue(t, l) : t.value, l).ok) return;
      const name = plainName(scopeOf(l, all, k).name);
      if (name && !names.some(n => sameName(n, name))) names.push(name);
    }));
    return names;
  });
  const withFigures = owners.flat();
  // Names with an address: "Ridgeview | 014-221 | 45 Aspen Drive", or a heading with the address under it.
  const places = [];
  prep.lines.forEach((l, i) => {
    const a = ADDRESS.exec(l.text);
    if (!a || isProse(l.text) || aboutOthers(i)) return;
    const before = l.text.includes('|') ? pipes(l.text).find(c => letters(c) > 3 && !ADDRESS.test(c)) : l.text.slice(0, a.index).replace(/\s+[\d-]+\s*$/, '');
    const above = [1, 2].map(n => neighbour(l, -n)).find(x => x && !isProse(x) && !numberTokens(x).length);
    const name = plainName(before.replace(/\s+(is|was|has|offers|features|contains|includes|sits)\b.*$/, '')) || (letters(before) < 3 ? plainName(above) : '');
    if (!name || places.some(p => sameName(p.name, name))) return;
    const conveyed = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].some(n => /\bconvey\w*|\bpurchase agreement\b|\b(schedule|list|summary) of (the )?(properties|real estate|sites)|\bproperties (included|offered)|\bincluded in the (sale|offering)|\breal property\b/i.test(neighbour(l, -n)));
    places.push({ name, address: a[0].toLowerCase(), conveyed, line: l });
  });
  const listed = places.filter(p => places.every(q => q === p || q.address !== p.address));
  const has = (names, n) => names.some(x => sameName(x, n));
  // In a list of what is conveyed, one property with figures is enough. Otherwise two have to print the same metric.
  const conveyed = listed.filter(p => p.conveyed);
  let found = conveyed.length > 1 && conveyed.some(p => has(withFigures, p.name)) ? conveyed : [];
  for (const names of owners) if (!found.length) { const both = listed.filter(p => has(names, p.name)); if (both.length > 1) found = both; }
  // "Ridgeview and Brookline" in the opening pages, both with figures.
  // One of them is enough when the other is at least a heading: its figures may start on the next page.
  // That heading needs two words, because "Gable House and Garden" can be one property.
  const headings = prep.lines.filter((l, i) => !isProse(l.text) && !numberTokens(l.text).length && !isLabel(l.text) && /\w \w/.test(l.text) && plainName(l.text) === l.text.trim() && !aboutOthers(i)).map(l => l.text.trim());
  const candidates = headings.reduce((all, n) => (has(all, n) ? all : [...all, n]), [...withFigures.filter((n, i) => withFigures.findIndex(x => sameName(x, n)) === i)]);
  if (!found.length && withFigures.length) for (const l of prep.lines) {
    const names = l.page <= 2 && /\band\b|&/i.test(l.text) ? candidates.filter(n => l.text.toLowerCase().includes(n.toLowerCase())) : [];
    if (names.length < 2) continue;
    // "Investment Offering: Summit Row and Valley Row. Asking price $17,400,000."
    const title = l.text.split(/[.!?]\s/).filter(x => !NOT_SUBJECT.test(x) && !numberTokens(x).some(t => !notAmount(t))).join('. ');
    const esc = n => n.replace(/[^\w\s]/g, '\\$&');
    const pair = (a, b, joint) => new RegExp(`\\b${esc(a)}(?: [A-Z][\\w'’]*){0,2}${joint}${esc(b)}\\b`, 'i').test(title);
    let tied = names.filter(a => names.some(b => a !== b && (pair(a, b, ',? (?:and|&) ') || pair(b, a, ',? (?:and|&) '))));
    if (tied.length > 1 && tied.some(n => has(withFigures, n))) { for (let n = names.length; n; n--) tied = names.filter(a => tied.includes(a) || tied.some(b => pair(a, b, ', '))); found = tied.map(name => ({ name, line: l })); break; }
  }
  if (found.length) { portfolioLine = found[0].line; for (const p of found) unstated.push(p.name); }
}
if (portfolioLine) {
  for (const l of prep.lines) if (numberTokens(l.text).length) { const { name } = scopeOf(l); if (name && name.length > 3 && (!unstated.length || unstated.some(n => sameName(n, name)))) sectionNames.add(name); }
  for (const n of unstated) sectionNames.add(n);
}
/** The one unannounced property a figure belongs to, or null. Its heading can be on an earlier page. */
function unstatedOwner(src, scope) {
  if (scope.whole) return null;
  if (scope.name) return unstated.find(n => sameName(n, scope.name)) || null;
  for (let i = indexOf.get(src.id) - 1; i >= 0; i--) {
    const x = prep.lines[i].text;
    if (isProse(x) || ADDRESS.test(x) || numberTokens(x).some(t => !notAmount(t))) continue;
    if (WHOLE.test(x) || aboutOthers(i)) return null;
    const names = unstated.filter(n => x.toLowerCase().includes(n.toLowerCase()));
    if (names.length === 1 && sameName(plainName(x) || x, names[0])) return names[0];
    if (names.length > 1) return null;
  }
  return null;
}
/** May this figure be shown as the figure of the whole deal? */
function forWholeDeal(id, src, scope) {
  if (id === 'askingPrice' && /\ballocat/i.test(src.text)) return false;
  if (scope.whole) return true;
  // "Purchase price for the offering", next to a price for each property.
  if (id === 'askingPrice' && !scope.name && /\b(for|of) the (entire |whole )?(offering|transaction|sale|package)\b|\btotal (asking|purchase) price\b/i.test(src.text)) return true;
  if (unstated.length) return !unstatedOwner(src, scope);
  // A deal has one asking price, so a price that is printed only once is the deal's price.
  return id === 'askingPrice' && !scope.name && figuresOf('askingPrice').length === 1;
}

/** The whole text must be printed on the line, and very short text must be a word of its own. */
const printsText = (line, value) => {
  const norm = s => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
  const v = String(value).trim();
  return norm(v).length > 3 ? norm(line).includes(norm(v)) : norm(v).length > 1 && new RegExp(`(^|[^a-z0-9])${v.replace(/[^\w\s]/g, '\\$&')}([^a-z0-9]|$)`, 'i').test(line);
};
/** Every printed figure of this kind that passes the checks, with the property it belongs to. */
const figuresOf = id => prep.lines.flatMap(l => numberTokens(l.text).flatMap((t, k, all) => {
  if (RULES[id].money && notAmount(t)) return [];
  const v = RULES[id].money ? moneyValue(t, l) : t.value, c = checkInTable(id, v, l);
  let scope = c.ok && (c.scope || scopeOf(l, all, k));
  if (c.ok && unstated.length && !scope.whole) { const name = unstatedOwner(l, scope); if (!name) return []; scope = { name }; }
  return c.ok ? [{ ...scope, value: c.value, page: l.page, quote: l.text }] : [];
}));
const TEXT_FIELDS = ['propertyName', 'location', 'assetType'];
const ocr = new Set(prep.ocrPages || []);
const accepted = {}; const rejected = [];
for (const f of out.fields || []) {
  if (accepted[f.id]) continue;
  let src = lines.get(f.line);
  let ok = false, value = f.value, level = 'High', reason = src ? NOT_PRINTED : 'Cited line does not exist', scaledFromThousands = false, step = 0, per = null;
  if (src) {
    if (f.id === 'askingPrice' && typeof value === 'string' && /unpriced|not priced|market|tbd|to be determined/i.test(value)) {
      ok = /unpriced|not priced|no (asking|list|stated|set) price|without (an? )?(asking|stated|set|list)|market[- ]driven|call for offers|tbd|to be determined|determined by (the )?market/i.test(both(src.text)); value = 'Unpriced';
    } else if (TEXT_FIELDS.includes(f.id)) {
      ok = printsText(src.text, value);
    } else {
      const n = toNum(value);
      if (n !== null && RULES[f.id]) {
        let r = checkInTable(f.id, n, src);
        // The sentence goes on, and the number is on its next line. That line has to pass every check itself.
        const next = r.reason === NOT_PRINTED ? prep.lines[indexOf.get(src.id) + 1] : null;
        if (next && wraps(src.text, neighbour(src, 1))) { const r2 = checkNumber(f.id, n, next); if (r2.ok) { r = r2; src = next; } }
        ok = r.ok; if (ok) { value = r.value; level = r.level; scaledFromThousands = r.scaledFromThousands; step = r.step || 0; per = r.per; } else reason = r.reason;
        if (ok && portfolioLine) {
          const tokens = numberTokens(src.text), scope = r.scope || scopeOf(src, tokens, tokens.findIndex(t => sameNumber(Math.abs(RULES[f.id].money ? moneyValue(t, src) : t.value), Math.abs(value))));
          if (!forWholeDeal(f.id, src, scope)) { ok = false; reason = ONE_PROPERTY; } else if (level === 'High') level = 'Medium';
        }
      }
    }
  }
  // Text fields cited on the wrong line: re-anchor to the first line that actually contains the value
  if (!ok && TEXT_FIELDS.includes(f.id)) {
    const hit = String(value).trim().length > 3 && prep.lines.find(l => printsText(l.text, value));
    if (hit) { ok = true; src = hit; }
  }
  if (ok && ocr.has(src.page) && level === 'High') level = 'Medium';
  if (ok && !accepted[f.id]) accepted[f.id] = { value, page: src.page, quote: src.text, period: f.period, level, ocr: ocr.has(src.page), scaledFromThousands, step, per };
  else if (!ok) rejected.push({ field: f.id, value: f.value, line: f.line, reason });
}
const confidenceOf = (...ids) => {
  const used = ids.map(i => accepted[i]).filter(Boolean);
  const level = used.reduce((l, a) => (RANK[a.level] < RANK[l] ? a.level : l), 'High');
  const why = used.some(a => a.ocr) ? 'Read from a scanned page with OCR; check the number against the page.'
    : level === 'High' ? 'Number, unit and label all match the cited line.' : level === 'Medium' ? 'The number matches. Its label or period is on a nearby line, not the cited line.' : 'The number matches, but the row has several columns and the layout does not show which one this number belongs to.';
  return { confidence: level, confidenceReason: ids.length > 1 ? why.replace('cited line.', 'cited lines of every input.') : why };
};

const fmtUSD = n => '$' + Math.round(n).toLocaleString('en-US');
const fmtPct = n => (Math.round(n * 100) / 100) + '%';
const ev = id => accepted[id] ? [{ page: accepted[id].page, quote: accepted[id].quote }] : [];
const explicit = (id, label, fmt, missingReason, period) => accepted[id]
  ? { id, label, value: fmt(accepted[id].value), raw: accepted[id].value, sourceType: 'Explicit', status: 'Verified', period: accepted[id].period || period, evidence: ev(id), ...confidenceOf(id), ...(accepted[id].scaledFromThousands ? { note: 'Printed in thousands in the OM.' } : {}) }
  : { id, label, value: 'Not Found', raw: null, sourceType: 'Missing', status: 'Not Found', period, evidence: [], note: missingReason };

const price = accepted.askingPrice?.value;
const unpriced = price === 'Unpriced';
const priceNum = typeof price === 'number' ? price : null;
const noi = typeof accepted.noi?.value === 'number' ? accepted.noi.value : null;
const units = typeof accepted.units?.value === 'number' ? accepted.units.value : null;
const debt = typeof accepted.annualDebtService?.value === 'number' ? accepted.annualDebtService.value : null;
const blocked = (id, label, reason) => ({ id, label, value: unpriced ? 'Unpriced' : 'Not Found', raw: null, sourceType: 'Missing', status: unpriced ? 'Unpriced' : 'Not Found', period: 'Underwriting', evidence: unpriced ? ev('askingPrice') : [], note: reason });

const metrics = [];
metrics.push(explicit('noi', 'NOI (trailing)', fmtUSD, 'No trailing / T-12 NOI is printed in the OM.', 'Trailing / historical'));
// Cap rate
if (accepted.capRate) metrics.push(explicit('capRate', 'Cap rate', fmtPct, '', 'Underwriting'));
else if (noi !== null && priceNum) metrics.push({ id: 'capRate', label: 'Cap rate', value: fmtPct(noi / priceNum * 100), raw: noi / priceNum * 100, sourceType: 'Calculated', status: 'Verified', period: 'Underwriting', evidence: [...ev('noi'), ...ev('askingPrice')], note: 'Trailing NOI ÷ asking price', ...confidenceOf('noi', 'askingPrice') });
else metrics.push(blocked('capRate', 'Cap rate', unpriced ? 'The offering is unpriced, so cap rate cannot be calculated.' : 'Requires trailing NOI and an asking price.'));
// IRR: explicit, else calculated from verified equity cash flows
const flows = [];
const series = out.equityCashFlows || [];
const oneRow = series.length > 1 && new Set(series.map(c => c.line)).size === 1;
// Several years read from one row, but not all of them: for example operating cash flow without the sale.
const mixedRows = !oneRow && new Set(series.map(c => c.line)).size < series.length;
for (const cf of series) {
  const src = lines.get(cf.line);
  const bad = reason => rejected.push({ field: 'equityCashFlow', value: cf.value, line: cf.line, reason });
  if (!src) { bad('Cited line does not exist'); continue; }
  if (portfolioLine && !forWholeDeal('cashFlows', src, scopeOf(src))) { bad(ONE_PROPERTY); continue; }
  if (mixedRows) { bad('The yearly amounts come from different rows of a table'); continue; }
  const text = digitsForWords(src.text);
  // "Year 3 Cash Flow: $6,660,000": drop the year label, then compare the amounts.
  const labels = [...text.matchAll(/\b(?:year|yr)\.?\s*(\d{1,2})\b/gi)].map(m => Number(m[1]));
  const amounts = numberTokens(text.replace(/\b(?:year|yr)\.?\s*\d{1,2}\b/gi, m => ' '.repeat(m.length))).filter(t => t.kind === 'usd' || t.kind === 'plain');
  // The sign must be the printed one, except that the year 0 investment is often printed without a minus.
  const fits = t => t && sameNumber(Math.abs(moneyValue(t, src)), Math.abs(cf.value)) && (Math.sign(t.value) === Math.sign(cf.value) || (cf.year === 0 && t.value > 0));
  if (oneRow && amounts.length !== series.length) { bad('The cited row has a different number of cash flows'); continue; }
  if (oneRow ? !fits(amounts[cf.year]) : !amounts.some(fits)) { bad('Cash flow not found on the cited line for that year'); continue; }
  // "5 $412,900 $6,915,000 $7,327,900": the total is the last column.
  const paid = amounts.filter(t => t.kind === 'usd');
  if (!oneRow && paid.length > 1 && !fits(paid[paid.length - 1])) { bad('The cited line prints several amounts and this is not the total'); continue; }
  if (!oneRow && labels.length === 1 && labels[0] !== cf.year) { bad(`The cited line is for year ${labels[0]}, not year ${cf.year}`); continue; }
  flows.push({ ...cf, page: src.page, quote: src.text });
}
flows.sort((a, b) => a.year - b.year);
/** IRR of a yearly series that starts with an outflow and changes sign once; otherwise null. */
function solveIrr(values) {
  const signs = values.filter(v => v !== 0).map(Math.sign);
  if (!(values[0] < 0) || signs.filter((x, i) => i && x !== signs[i - 1]).length !== 1) return null;
  const npv = r => values.reduce((s, v, i) => s + v / Math.pow(1 + r, i), 0);
  let lo = -0.99, hi = 10;
  if (npv(lo) * npv(hi) > 0) return null;
  for (let i = 0; i < 200; i++) { const mid = (lo + hi) / 2; if (npv(lo) * npv(mid) <= 0) hi = mid; else lo = mid; }
  return (lo + hi) / 2 * 100;
}
const years = flows.map(f => f.year);
// Every year must be there: a gap or an unverified year would give a wrong IRR.
let flowProblem = '';
if (series.length) {
  const lastYear = years[years.length - 1];
  if (flows.length !== series.length) flowProblem = 'one or more yearly cash flows could not be verified';
  else if (!years.every((y, i) => y === i)) flowProblem = 'the yearly cash flows have a gap';
  else if (prep.lines.some(l => new RegExp(`\\b(year|yr)\\.?\\s*${lastYear + 1}\\b.*cash flow|cash flow.*\\b(year|yr)\\.?\\s*${lastYear + 1}\\b`, 'i').test(l.text))) flowProblem = `the OM also prints a year ${lastYear + 1} cash flow`;
}
const irrCalc = series.length >= 2 && !flowProblem ? solveIrr(flows.map(f => f.value)) : null;
const flowEv = [...new Map(flows.map(f => [f.line, { page: f.page, quote: f.quote }])).values()];
if (!accepted.irr && irrCalc !== null) metrics.push({ id: 'irr', label: 'IRR', value: fmtPct(irrCalc), raw: irrCalc, sourceType: 'Calculated', status: 'Verified', period: 'Projected / pro forma', evidence: flowEv, note: `Calculated from ${flows.length} verified annual equity cash flows (year 0 to ${years[years.length-1]})`, confidence: flows.some(f => ocr.has(f.page)) ? 'Medium' : 'High', confidenceReason: flows.some(f => ocr.has(f.page)) ? 'Read from a scanned page with OCR; check the numbers against the page.' : 'Every year of the series was matched to its cited line.' });
else metrics.push(accepted.irr ? explicit('irr', 'IRR', fmtPct, '', 'Projected / pro forma') : { id: 'irr', label: 'IRR', value: 'Not Found', raw: null, sourceType: 'Missing', status: 'Not Found', period: 'Underwriting', evidence: [], note: flowProblem ? `IRR was not calculated because ${flowProblem}.` : 'No IRR is printed. IRR needs a purchase price, hold period, cash flows and exit assumptions.' });
// DSCR
if (accepted.dscr) metrics.push(explicit('dscr', 'DSCR', n => (Math.round(n * 100) / 100) + 'x', '', 'Underwriting'));
else if (noi !== null && debt) metrics.push({ id: 'dscr', label: 'DSCR', value: (Math.round(noi / debt * 100) / 100) + 'x', raw: noi / debt, sourceType: 'Calculated', status: 'Verified', period: 'Underwriting', evidence: [...ev('noi'), ...ev('annualDebtService')], note: 'Trailing NOI ÷ annual debt service', ...confidenceOf('noi', 'annualDebtService') });
else {
  const freeLine = prep.lines.find(l => /free\s*and\s*clear/i.test(flat(l.text)));
  if (freeLine) metrics.push({ id: 'dscr', label: 'DSCR', value: 'Debt-free', raw: null, sourceType: 'Missing', status: 'Not Found', period: 'Underwriting', evidence: [{ page: freeLine.page, quote: freeLine.text }], note: 'The OM offers the property free and clear of existing debt and gives no loan terms, so DSCR depends on the buyer\'s own financing.' });
  else metrics.push({ id: 'dscr', label: 'DSCR', value: 'Not Found', raw: null, sourceType: 'Missing', status: 'Not Found', period: 'Underwriting', evidence: [], note: 'No financing assumptions (annual debt service) are provided in the OM.' });
}
metrics.push(explicit('occupancy', 'Occupancy', fmtPct, 'No residential occupancy figure is printed.', 'Current'));
// Price per unit
if (accepted.pricePerUnit) metrics.push(explicit('pricePerUnit', 'Price per unit', fmtUSD, '', 'Underwriting'));
else if (priceNum && units) metrics.push({ id: 'pricePerUnit', label: 'Price per unit', value: fmtUSD(priceNum / units), raw: priceNum / units, sourceType: 'Calculated', status: 'Verified', period: 'Underwriting', evidence: [...ev('askingPrice'), ...ev('units')], note: 'Asking price ÷ units', ...confidenceOf('askingPrice', 'units') });
else metrics.push(blocked('pricePerUnit', 'Price per unit', unpriced ? 'The offering is unpriced, so price per unit cannot be calculated.' : 'Requires an asking price and unit count.'));

// A portfolio without a combined figure: show what is printed for each property, and no headline number.
const byProperty = [];
if (portfolioLine) for (const m of metrics) {
  const printed = m.status === 'Not Found' && RULES[m.id] ? figuresOf(m.id) : [], total = printed.find(x => x.whole), parts = printed.filter(x => !x.whole).slice(0, 8);
  if (!printed.length) continue;
  const show = { noi: fmtUSD, pricePerUnit: fmtUSD, dscr: n => (Math.round(n * 100) / 100) + 'x' }[m.id] || fmtPct;
  if (total) {
    // The AI cited one property although the total is there. Point to the total, but don't verify what the AI did not extract.
    Object.assign(m, { evidence: [{ page: total.page, quote: total.quote }], byProperty: true, note: `Not verified, because the AI did not return the portfolio figure. The OM prints ${show(total.value)} for the whole portfolio (page ${total.page}).` });
    continue;
  }
  byProperty.push({ label: m.label, parts });
  Object.assign(m, { value: 'By property', evidence: parts.map(x => ({ page: x.page, quote: x.quote })), byProperty: true, note: `The OM ${unstated.length ? 'appears to cover' : 'covers'} several properties and prints no figure for the whole portfolio. By property: ${parts.map(x => `${x.name || 'property not named'} ${show(x.value)} (page ${x.page})`).join('; ')}.` });
}

// External references: a missing metric the OM says is provided elsewhere (data room, on request, etc.)
const pointerRe = /data room|upon request|on request|available (in|from|through|upon|via)|contact (the )?(broker|listing)|provided separately|separately|third[- ]party report|appraisal/i;
const topicRe = { noi: /\bnoi\b|operating (statement|results)|financials|t-?12/i, capRate: /cap(italization)? rate|pricing|price/i, irr: /\birr\b|returns?|cash flows?|underwriting model/i, dscr: /dscr|debt service|financing|loan|debt/i, occupancy: /occupan|rent roll/i, pricePerUnit: /pricing|price/i };
for (const m of metrics) {
  if (m.status !== 'Not Found' || m.byProperty || !topicRe[m.id]) continue;
  const hit = prep.lines.find(l => pointerRe.test(l.text) && topicRe[m.id].test(l.text));
  if (hit) Object.assign(m, { value: 'External Reference', evidence: [{ page: hit.page, quote: hit.text }], note: `Not printed in the OM. The OM says it is provided elsewhere (page ${hit.page}).`, externalReference: true });
}

// ---------- Cross-checks: does the OM agree with itself? ----------
// Pass: the numbers agree. Review: explainable, but the reader should know. Conflict: the OM contradicts itself.
const checks = [];
const addCheck = (id, label, status, detail, evidence) => checks.push({ id, label, status, detail, evidence: [...new Map(evidence.map(e => [`${e.page}|${e.quote}`, e])).values()] });
if (byProperty.length) addCheck('portfolio', 'Portfolio figures', 'Review', `The OM ${unstated.length ? 'appears to cover' : 'covers'} several properties. It prints ${byProperty.map(x => x.label).join(', ')} by property only, so no portfolio figure is shown. Ask for a consolidated statement.`, [{ page: portfolioLine.page, quote: portfolioLine.text }, ...byProperty.flatMap(x => x.parts.map(y => ({ page: y.page, quote: y.quote })))]);
const proj = typeof accepted.projectedNoi?.value === 'number' ? accepted.projectedNoi.value : null;
const num = id => (typeof accepted[id]?.value === 'number' ? accepted[id].value : null);
const mult = n => (Math.round(n * 100) / 100) + 'x';
/** A stated ratio against the same ratio worked out from trailing NOI, then from pro forma NOI. */
const ratioCheck = (id, label, stated, calc, tolerance, fmt, formula, inputs) => {
  if (stated === null) return;
  const trailing = noi ? calc(noi) : null, forward = proj ? calc(proj) : null;
  if (trailing === null && forward === null) return;
  // Allow for the rounding of the printed figure, for example 1.3x for 1.34.
  const near = x => x !== null && Math.abs(x - stated) <= Math.max(tolerance, (accepted[id].step || 0) / 2 + tolerance / 5);
  if (near(trailing)) addCheck(id, label, 'Pass', `Stated ${fmt(stated)} matches ${formula} using trailing NOI (${fmt(trailing)}).`, [...ev(id), ...ev('noi'), ...ev(inputs)]);
  else if (near(forward)) addCheck(id, label, 'Review', `Stated ${fmt(stated)} is based on pro forma NOI.${trailing === null ? '' : ` On trailing NOI it is ${fmt(trailing)}.`}`, [...ev(id), ...ev('projectedNoi'), ...(trailing === null ? [] : ev('noi')), ...ev(inputs)]);
  else addCheck(id, label, 'Conflict', `Stated ${fmt(stated)} does not match ${formula}: ${[trailing === null ? '' : `${fmt(trailing)} on trailing NOI`, forward === null ? '' : `${fmt(forward)} on pro forma NOI`].filter(Boolean).join(', ')}.`, [...ev(id), ...ev('noi'), ...ev('projectedNoi'), ...ev(inputs)]);
};
if (priceNum) ratioCheck('capRate', 'Stated cap rate', num('capRate'), n => n / priceNum * 100, 0.06, fmtPct, 'NOI ÷ asking price', 'askingPrice');
if (debt) ratioCheck('dscr', 'Stated DSCR', num('dscr'), n => n / debt, 0.011, mult, 'NOI ÷ annual debt service', 'annualDebtService');
if (num('pricePerUnit') && priceNum && units) {
  const calc = priceNum / units, ok = Math.abs(calc - num('pricePerUnit')) <= Math.max(500, calc * 0.005, (accepted.pricePerUnit.step || 0) / 2);
  addCheck('pricePerUnit', 'Stated price per unit', ok ? 'Pass' : 'Conflict', `Stated ${fmtUSD(num('pricePerUnit'))} ${ok ? 'matches' : 'does not match'} asking price ÷ units (${fmtUSD(calc)}).`, [...ev('pricePerUnit'), ...ev('askingPrice'), ...ev('units')]);
}
if (num('irr') !== null && irrCalc !== null) {
  const ok = Math.abs(irrCalc - num('irr')) <= 0.15;
  addCheck('irr', 'Stated IRR', ok ? 'Pass' : 'Conflict', `Stated ${fmtPct(num('irr'))} ${ok ? 'matches' : 'does not match'} the IRR of the printed cash flows (${fmtPct(irrCalc)}).`, [...ev('irr'), ...flowEv]);
}
if (noi && proj && accepted.noi.level !== 'Low' && accepted.projectedNoi.level !== 'Low') {
  const lift = (proj / noi - 1) * 100;
  if (Math.abs(lift) >= 10) addCheck('noiLift', 'Pro forma NOI', 'Review', `Pro forma NOI is ${fmtPct(Math.abs(lift))} ${lift > 0 ? 'above' : 'below'} trailing NOI (${fmtUSD(noi)} to ${fmtUSD(proj)}). Ask what has to happen to get there.`, [...ev('noi'), ...ev('projectedNoi')]);
}
// Income less expenses = NOI, for every column. The rows are read upwards from an NOI row, so they come from one statement.
const amountsIn = l => numberTokens(l.text).filter(t => t.kind !== 'pct' && !t.per);
for (let at = 0; at < prep.lines.length; at++) {
  const bottom = prep.lines[at];
  if (!/^\s*(total )?(net operating income|n\.?o\.?i\b)/i.test(bottom.text) || isProse(bottom.text)) continue;
  const above = []; for (let i = at - 1; i >= 0 && at - i <= 60 && prep.lines[i].page === bottom.page; i--) above.push(prep.lines[i]);
  const costs = above.findIndex(l => /^\s*(less:? )?(total )?(operating )?expenses\b/i.test(l.text) && amountsIn(l).length);
  if (costs < 0) continue;
  const rest = above.slice(costs + 1);
  const income = rest.find(l => /^\s*(effective gross (income|revenue)|egi)\b/i.test(l.text)) || (rest.some(l => /vacancy|credit loss/i.test(l.text)) ? undefined : rest.find(l => /^\s*total (operating )?(income|revenue)\b/i.test(l.text)));
  if (!income) continue;
  const rows = [income, above[costs], bottom], cols = rows.map(amountsIn);
  if (!cols[0].length || cols.some(c => c.length !== cols[0].length)) continue;
  const bad = cols[2].map((n, i) => ({ n: n.value, want: cols[0][i].value - Math.abs(cols[1][i].value), slack: Math.max(Math.abs(n.value) < 1000 ? 0.02 : 2, 1.5 * Math.max(...cols.map(c => c[i].step))) })).filter(x => Math.abs(x.n - x.want) > x.slack);
  const evidence = rows.map(l => ({ page: l.page, quote: l.text }));
  if (!bad.length) addCheck('operatingStatement', 'Income less expenses', 'Pass', `Income less expenses equals NOI in ${cols[0].length === 1 ? 'the' : 'every'} column of the operating statement.`, evidence);
  else addCheck('operatingStatement', 'Income less expenses', 'Conflict', `Income less expenses is ${bad[0].want.toLocaleString('en-US')}, but NOI is printed as ${bad[0].n.toLocaleString('en-US')}.`, evidence);
  break;
}
// The same fact printed twice with different values. Only simple "Label: value" lines are compared.
const repeated = { occupancy: [/^(?:current |physical |residential |physical residential )?occupancy(?: rate)?\s*:?\s*[\d.]+\s?%$/i, fmtPct], units: [/^(?:total |residential |apartment |number of )*units\s*:?\s*[\d,]+$/i, n => n.toLocaleString('en-US')], yearBuilt: [/^year (?:built|completed)\s*:?\s*\d{4}$/i, String], askingPrice: [/^(?:asking|offering|purchase|list) price\s*:?\s*\$[\d.,]+(?:\s?(?:m|mm|million))?$/i, fmtUSD] };
// Pages about other properties are left out.
const otherProperties = new Set(prep.lines.filter(l => l.text.length < 60 && !isProse(l.text) && /comparable|\bcomps\b|market survey|competitive set|competing/i.test(l.text)).map(l => l.page));
for (const [id, [re, fmt]] of Object.entries(repeated)) {
  // In a portfolio, a second unit count or year belongs to another property.
  const main = num(id); if (portfolioLine || main === null || accepted[id].page === null) continue;
  const hits = new Map(); for (const l of prep.lines) if (re.test(l.text.trim())) hits.set(l.page, (hits.get(l.page) || 0) + 1);
  const same = [], other = [];
  for (const l of prep.lines) {
    if (!re.test(l.text.trim()) || otherProperties.has(l.page) || hits.get(l.page) > 1 || (l.page === accepted[id].page && l.text === accepted[id].quote)) continue;
    const t = numberTokens(l.text)[0]; if (!t) continue;
    (Math.abs(t.value - main) <= (['units', 'yearBuilt'].includes(id) ? 0 : Math.max(t.step, accepted[id].step || 0) / 2 + 1e-6) ? same : other).push({ page: l.page, quote: l.text, value: t.value });
  }
  const at = l => ({ page: l.page, quote: l.quote });
  if (other.length) addCheck(`repeat-${id}`, `${RULES[id].name[0].toUpperCase()}${RULES[id].name.slice(1)} appears twice`, 'Conflict', `The OM prints ${fmt(main)} on page ${accepted[id].page} and ${fmt(other[0].value)} on page ${other[0].page}.`, [...ev(id), ...other.map(at)]);
  else if (same.length) addCheck(`repeat-${id}`, `${RULES[id].name[0].toUpperCase()}${RULES[id].name.slice(1)} appears twice`, 'Pass', `The same value is printed on pages ${[...new Set([accepted[id].page, ...same.map(l => l.page)])].join(' and ')}.`, [...ev(id), ...same.map(at)]);
}
const ORDER = { Conflict: 0, Review: 1, Pass: 2 };
checks.sort((a, b) => ORDER[a.status] - ORDER[b.status]);
// A metric in a conflict is still what the OM prints, but it is not something to rely on.
for (const m of metrics) {
  const hit = checks.find(c => c.status === 'Conflict' && (c.id === m.id || c.id === `repeat-${m.id}` || (m.id === 'noi' && c.id === 'operatingStatement' && c.evidence.some(e => e.quote === accepted.noi?.quote))));
  if (hit && m.status === 'Verified') { m.confidence = 'Low'; m.confidenceReason = `The OM contradicts itself. ${hit.detail}`; }
}

const labels = { propertyName: 'Property name', location: 'Location', assetType: 'Asset type', units: 'Units', yearBuilt: 'Year built', askingPrice: 'Asking price', projectedNoi: 'Year 1 pro forma NOI', annualDebtService: 'Annual debt service', equityMultiple: 'Equity multiple', averageRent: 'Average rent', parkingUtilization: 'Parking utilization', retailArea: 'Retail area (SF)', rentGrowth: 'Projected rent growth', vacancy: 'Vacancy' };
const fmtAny = (id, v) => typeof v !== 'number' ? String(v) : ['askingPrice','projectedNoi','annualDebtService','averageRent'].includes(id) ? fmtUSD(v) : ['parkingUtilization','rentGrowth','vacancy'].includes(id) ? fmtPct(v) : id === 'equityMultiple' ? v + 'x' : id === 'yearBuilt' ? String(v) : v.toLocaleString('en-US');
const otherFacts = Object.keys(labels).map(id => accepted[id]
  ? { id, label: id === 'averageRent' && accepted[id].per === 'bed' ? 'Average rent per bed' : labels[id], value: fmtAny(id, accepted[id].value), sourceType: 'Explicit', status: 'Verified', period: accepted[id].period, evidence: ev(id), ...confidenceOf(id) }
  : { id, label: labels[id], value: 'Not Found', sourceType: 'Missing', status: 'Not Found', evidence: [] });

/** The rest of a sentence that the PDF wraps onto the next lines, so a quote never stops at "has not been". */
const restOfSentence = src => {
  let rest = '', text = src.text;
  for (let step = 1; step <= 3; step++) {
    const next = neighbour(src, step);
    if (!next || !(isProse(src.text) && !/[.:!?]$/.test(text)) || !/^[a-z0-9$(]/.test(next)) break;
    const end = /[.!?](?=\s|$)/.exec(next);
    rest += (rest ? ' ' : '') + (end ? next.slice(0, end.index + 1) : next);
    if (end) return rest;
    text = next;
  }
  return '';
};
const quoteOf = src => { const continues = restOfSentence(src); return { page: src.page, quote: src.text, ...(continues ? { continues } : {}) }; };
const cite = arr => (arr || []).map(r => { const src = lines.get(r.line); return src ? { title: r.title, severity: r.severity, explanation: r.explanation, evidence: [quoteOf(src)] } : null; }).filter(Boolean);
const risks = cite(out.risks); const opportunities = cite(out.opportunities);
// What the model wrote is checked for numbers below. Findings from the cross-checks are worked out in code.
const written = [...risks.map(x => [`Risk: ${x.title}`, x.explanation]), ...opportunities.map(x => [`Opportunity: ${x.title}`, x.explanation])];
const TOPIC = { capRate: /cap(italization)? rate/i, dscr: /dscr|debt (service )?coverage/i, irr: /\birr\b/i, pricePerUnit: /price per unit/i, operatingStatement: /noi|expenses|operating statement/i, 'repeat-occupancy': /occupan/i, 'repeat-units': /unit count|number of units|total units/i, 'repeat-yearBuilt': /year built|vintage/i, 'repeat-askingPrice': /asking price|offering price/i };
for (const c of checks) {
  if (!TOPIC[c.id] || c.status === 'Pass') continue;
  const conflict = c.status === 'Conflict';
  // Left out when the model already raised it.
  const angle = conflict ? /conflict|contradict|inconsisten|discrepan|differ|mismatch|does not match|reconcil/i : /pro[- ]?forma|projected|forecast|year 1|trailing/i;
  if (risks.some(x => { const t = `${x.title} ${x.explanation}`; return TOPIC[c.id].test(t) && angle.test(t); })) continue;
  risks.push({ title: conflict ? `The OM contradicts itself: ${c.label.replace(/ appears twice$/, '').replace(/^Stated /, 'stated ')}` : `${c.label} relies on projected income`, severity: 'Medium', explanation: c.detail, evidence: c.evidence });
}
const sev = { High: 0, Medium: 1, Low: 2 }; risks.sort((a, b) => sev[a.severity] - sev[b.severity]);
if (unpriced && !risks.some(r => /unpriced|pricing|price/i.test(r.title))) risks.push({ title: 'Unpriced offering', severity: 'Medium', explanation: 'No asking price is given, so cap rate, price per unit and returns cannot be underwritten from the OM.', evidence: ev('askingPrice') });
if (!debt && !accepted.dscr && !metrics.some(m => m.id === 'dscr' && m.externalReference) && !risks.some(r => /financ|debt|loan/i.test(r.title))) risks.push({ title: 'No financing assumptions', severity: 'Low', explanation: 'The OM does not provide debt terms, so DSCR and levered returns cannot be evaluated.', evidence: [] });

// ---------- Numbers in the written parts ----------
// Every number in the summary, thesis and findings must be printed in the OM or be one of the verified metrics.
const printed = prep.lines.flatMap(l => proseNumbers(l.text).flatMap(t => { const v = moneyValue(t, l); return v === t.value ? [t] : [t, { ...t, value: v }]; }));
const KIND = { noi: 'usd', capRate: 'pct', irr: 'pct', dscr: 'x', occupancy: 'pct', pricePerUnit: 'usd' };
const known = [...printed, ...metrics.filter(m => typeof m.raw === 'number').map(m => ({ value: m.raw, kind: KIND[m.id], exact: false })), { value: prep.pageCount, kind: 'plain' }];
if (noi && proj) known.push({ value: (proj / noi - 1) * 100, kind: 'pct', exact: false }, { value: proj - noi, kind: 'usd', exact: false });
const narrative = { checked: 0, unsupported: [] };
for (const [section, text] of [['Executive summary', out.executiveSummary], ['Investment thesis', out.investmentThesis], ['Recommendation', out.recommendationRationale], ...written]) {
  for (const t of proseNumbers(text)) {
    if (t.kind === 'plain' && !t.scaled && Number.isInteger(t.value) && Math.abs(t.value) < 10) continue;
    narrative.checked += 1;
    if (!supportedBy(t, known)) narrative.unsupported.push({ section, text: t.text });
  }
}

const fact = id => accepted[id] ? fmtAny(id, accepted[id].value) : 'Not Found';
const report = {
  ok: true,
  schemaVersion: 'dealscreen-ai.v3',
  property: { name: fact('propertyName') !== 'Not Found' ? fact('propertyName') : prep.fileName.replace(/\.pdf$/i, ''), location: fact('location'), assetType: fact('assetType'), units: fact('units'), yearBuilt: fact('yearBuilt'), askingPrice: unpriced ? 'Unpriced' : fact('askingPrice') },
  coreMetrics: metrics,
  otherFacts,
  checks,
  executiveSummary: out.executiveSummary || '',
  investmentThesis: out.investmentThesis || '',
  recommendation: out.recommendation || 'Consider',
  recommendationRationale: out.recommendationRationale || '',
  risks, opportunities,
  diligenceQuestions: out.diligenceQuestions || [],
  missingInformation: metrics.filter(m => m.status !== 'Verified').map(m => ({ metric: m.label, status: m.externalReference ? 'External Reference' : m.status, reason: m.note })),
  validation: { acceptedFields: Object.keys(accepted).length, rejectedFields: rejected.length, rejected, textTruncated: prep.truncated, narrative },
  meta: { fileName: prep.fileName, pageCount: prep.pageCount, model: res.model || 'unknown', promptVersion: prep.promptVersion || 'unknown', processedAt: new Date().toISOString(), durationMs: Date.now() - prep.startedAt, inputTokens: res.usage?.input_tokens ?? null, outputTokens: res.usage?.output_tokens ?? null },
};
return [{ json: report }];
