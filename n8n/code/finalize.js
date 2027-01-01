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

// What the OM prints, and whose number it is: see scope.js.
const { flat, both, toNum, RULES, RANK, isProse, indexOf, neighbour, wraps, moneyValue, portfolioLine, scopeOf, unstated, ONE_PROPERTY, NOT_PRINTED, checkNumber, checkInTable, taggedFigures, columnClass, forWholeDeal, printsText, figuresOf } = readOffering(prep);

const TEXT_FIELDS = ['propertyName', 'location', 'assetType'];
const ocr = new Set(prep.ocrPages || []);
const accepted = {}; const rejected = [];
/** The model sometimes finds the right number and cites the wrong line. The same number counts when it passes every check on its own line. */
const elsewhere = (id, n, not) => {
  const hits = prep.lines.filter(l => l !== not && numberTokens(l.text).some(t => sameNumber(Math.abs(RULES[id].money ? moneyValue(t, l) : t.value), Math.abs(n)))).map(l => ({ src: l, r: checkInTable(id, n, l) })).filter(x => x.r.ok);
  return hits.sort((a, b) => RANK[b.r.level] - RANK[a.r.level])[0] || null;
};
const MISCITED = /not found on the cited line|^Nothing next to|does not label|not labelled as|something other than/;
for (const f of out.fields || []) {
  if (accepted[f.id]) continue;
  let src = lines.get(f.line);
  let ok = false, value = f.value, level = 'High', reason = src ? NOT_PRINTED : 'Cited line does not exist', scaledFromThousands = false, step = 0, per = null, column = null;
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
        if (!r.ok && !r.settled && MISCITED.test(r.reason)) { const hit = elsewhere(f.id, n, src); if (hit) { r = hit.r; src = hit.src; } }
        ok = r.ok; if (ok) { column = r.column || null; value = r.value; level = r.level; scaledFromThousands = r.scaledFromThousands; step = r.step || 0; per = r.per; } else reason = r.reason;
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
  if (ok && !accepted[f.id]) accepted[f.id] = { value, page: src.page, quote: src.text, period: f.period, level, ocr: ocr.has(src.page), scaledFromThousands, step, per, column };
  else if (!ok) rejected.push({ field: f.id, value: f.value, line: f.line, reason });
}
const accept = (id, x, period) => { accepted[id] = { value: x.value, page: x.src.page, quote: x.src.text, period, level: x.level, ocr: ocr.has(x.src.page), scaledFromThousands: !!x.scaledFromThousands, step: x.step || 0, per: x.per || null, column: x.column || null }; };
const PERIODS = { projectedNoi: 'Projected / pro forma', noi: 'Trailing / historical', annualDebtService: 'Underwriting', dscr: 'Underwriting', capRate: 'Underwriting', irr: 'Projected / pro forma' };
if (!portfolioLine) {
  // A plain "NOI" is trailing only when no statement in the memo prints the same amount as a forecast.
  if (accepted.noi && !(accepted.noi.column && columnClass(accepted.noi.column) === 'hist') && !/\bt-?\s?\d{1,2}\b|ttm|trailing|current|actual|historical|in-?place/i.test(accepted.noi.quote)) {
    const forecast = taggedFigures('projectedNoi').find(x => x.column && columnClass(x.column) === 'proj' && sameNumber(x.value, accepted.noi.value));
    if (forecast && !taggedFigures('noi').some(x => x.column && columnClass(x.column) === 'hist' && sameNumber(x.value, accepted.noi.value))) {
      rejected.push({ field: 'noi', value: accepted.noi.value, line: forecast.src.id, reason: `The income statement prints this amount under "${forecast.column}", so it is a forecast, not trailing NOI` });
      delete accepted.noi; accept('projectedNoi', forecast, PERIODS.projectedNoi);
    }
  }
  // What the page layout labels clearly and the model left out. Only when the memo prints one such value.
  const EXACT = { askingPrice: /^(list|asking|offering|purchase|sale)? ?price:?$/i, units: /./, yearBuilt: /^(year )?built( ?\/ ?renovated)?:?$/i, capRate: /^(current |going-in |in-place |t-?\d+(\/t-?\d+)? )?cap rate:?$/i, irr: /^(levered )?(\d+[- ]ye?a?r )?(levered )?irr:?$/i, occupancy: /^(current |physical |unit |total )*occupancy( rate)?:?$/i, pricePerUnit: /^(list )?price ?(per|\/) ?unit:?$/i, annualDebtService: /^(annual debt service|debt service|loan payments?|total debt service)\b/i };
  for (const id of ['noi', 'projectedNoi', 'askingPrice', 'units', 'yearBuilt', 'capRate', 'irr', 'occupancy', 'pricePerUnit', 'annualDebtService']) {
    if (accepted[id]) continue;
    const all = taggedFigures(id).filter(x => (id !== 'units' || x.value > 1) && (!EXACT[id] || EXACT[id].test(x.label.trim())) && ((id !== 'noi' && id !== 'projectedNoi') || (x.column && columnClass(x.column)) || RULES[id].period === 'hist' && /\bt-?\s?\d{1,2}\b|trailing|current|historical|in-?place/i.test(x.label) || id === 'projectedNoi' && /y(ea)?r\.? ?1\b|pro ?forma/i.test(x.label)));
    if (all.length && all.every(x => Math.abs(x.value - all[0].value) <= 0.001 * Math.abs(all[0].value))) accept(id, all[0], PERIODS[id] || 'Current');
  }
}
// T-3 next to T-12, or one month next to six: the longest trailing period is the safest to lead with.
if (!portfolioLine) {
  const months = c => Number(/\bt-?\s?(\d{1,2})\b/i.exec(c || '')?.[1] || /trailing[- ](\d{1,2})\b/i.exec(c || '')?.[1] || 0), mine = accepted.noi ? months(accepted.noi.column) : 0;
  const longest = taggedFigures('noi').filter(x => months(x.column) > mine && (!accepted.noi || (x.src.text === accepted.noi.quote && x.src.page === accepted.noi.page))).sort((a, b) => months(b.column) - months(a.column));
  const top = longest.filter(x => months(x.column) === months(longest[0].column));
  if ((mine || !accepted.noi) && top.length && top.every(x => sameNumber(x.value, top[0].value))) accept('noi', top[0], PERIODS.noi);
}
if (!accepted.noi) {
  // "Current NOI of $310,000 grows to a pro forma $402,000": one current amount, said in words.
  const said = prep.lines.flatMap(l => [...l.text.matchAll(/\b(?:current|in-place|trailing|historical|t-?12) (?:noi|net operating income)(?: is| was| of|:)? (?:of )?(\$ ?[\d,]{5,}(?:\.\d+)?)(?![\d,]*\s?(?:k|m|million)\b)/gi)].map(m => ({ src: l, value: toNum(m[1]) }))).filter(x => typeof x.value === 'number');
  if (!portfolioLine && said.length && said.every(x => sameNumber(x.value, said[0].value))) accept('noi', { ...said[0], level: 'Medium' }, PERIODS.noi);
}
if (!accepted.noi && !portfolioLine && typeof accepted.askingPrice?.value === 'number') {
  // Today's NOI can sit under a bare or misleading heading ("Annual", or "Proforma" above "Actual Rents"). The memo's own current
  // cap rate says which NOI is today's: price times that rate. A rate is current when it is called so, or when a pro forma one is printed too.
  const caps = prep.lines.flatMap(l => [...l.text.matchAll(/\b((?:current|in-?place) )?cap(?:italization)? rate:?(?: of)? (\d{1,2}\.\d{1,2}) ?%/gi)].map(m => ({ now: !!m[1], value: Number(m[2]), before: l.text.slice(0, m.index), src: l }))).filter(c => !/year|yr|exit|terminal|average|market|stabili|comp/i.test(c.before.slice(-30)));
  const forecast = caps.filter(c => /pro[- ]?forma\s*$/i.test(c.before)), plain = caps.filter(c => /^\W*$/.test(c.before) && forecast.some(f => f.src.page === c.src.page)), now = caps.filter(c => c.now);
  const cap = now.length ? now : forecast.length ? plain : [];
  if (cap.length && cap.every(c => c.value === cap[0].value) && !forecast.some(c => c.value === cap[0].value)) {
    const due = accepted.askingPrice.value * cap[0].value / 100, room = accepted.askingPrice.value * 0.00006;
    const hits = prep.lines.filter(l => /^(total )?(net operating income|noi)\b/i.test(l.text)).flatMap(l => numberTokens(l.text).filter(t => t.kind !== 'pct' && Math.abs(moneyValue(t, l) - due) <= room).map(t => ({ value: moneyValue(t, l), src: l, level: 'Medium' })));
    if (hits.length && hits.every(x => sameNumber(x.value, hits[0].value))) accept('noi', hits[0], 'Current (matches the current cap rate)');
  }
}
if (!accepted.noi) {
  // The only NOI in the memo is called just "NOI". It is shown, and the report says that the period is not stated.
  const forecastPage = page => prep.lines.some(l => l.page === page && /^(pro[- ]?forma|projections?|proforma (income|cash).{0,30})$/i.test(l.text.trim()));
  const plain = taggedFigures('noi').filter(x => (portfolioLine ? /^total (portfolio )?(noi|net operating income):?$/i : /^(total )?(noi|net operating income|annual noi)( \(noi\))?:?$/i).test(x.label.trim()) && (!x.column || columnClass(x.column) === null) && !(x.src.tags || []).some(t => t.column && columnClass(t.column) === 'proj'));
  const v = plain[0]?.value, near = l => numberTokens(l.text).some(t => sameNumber(moneyValue(t, l), v));
  // "Projected NOI of roughly $1.21M" is the same figure, rounded.
  const rounded = l => [...l.text.matchAll(/\$ ?(\d+(?:\.(\d+))?) ?(?:m|mm|million)\b/gi)].some(m => Math.abs(Number(m[1]) * 1e6 - v) <= 0.5 * 1e6 / 10 ** (m[2] || '').length);
  const forecast = plain.length && prep.lines.some(l => (near(l) || rounded(l)) && (/year[- ]?(1|one)\b|yr\.? ?1\b|pro[- ]?forma|project|stabili[sz]ed|forecast/i.test(l.text) || (l.tags || []).some(t => sameNumber(toNum(t.text), v) && (/year[- ]?1|pro[- ]?forma|project|stabili/i.test(t.label) || (t.column && ['proj', 'later'].includes(columnClass(t.column)))))));
  if (plain.length && !forecast && !plain.some(x => forecastPage(x.src.page)) && plain.every(x => Math.abs(x.value - v) <= Math.max(1, 0.001 * Math.abs(v)))) accept('noi', { ...plain[0], level: 'Medium' }, 'Period not stated');
}
// A portfolio whose price, price per unit and unit count agree prints figures for the whole deal. Its NOI counts when the
// NOI per unit in the same row divides by that same unit count, and its occupancy when it is a whole number of those units.
if (portfolioLine && !unstated.length) {
  const only = (id, label, by) => { const all = taggedFigures(id).filter(x => label.test(x.label.trim()) && (!by || x.src.page === by.src.page) && !(x.column && columnClass(x.column) !== 'hist')); return all.length && all.every(x => sameNumber(x.value, all[0].value)) ? all[0] : null; };
  const p = only('askingPrice', /^(list|asking|offering|portfolio|total) price:?$/i), u = only('pricePerUnit', /^(list )?price ?(per|\/) ?unit:?$/i, p), n = p && u ? Math.round(p.value / u.value) : 0;
  const count = n > 1 && Math.abs(p.value - n * u.value) <= n ? prep.lines.flatMap(l => (l.tags || []).filter(t => /^(total |number of )units:?$/i.test(t.label.trim()) && toNum(t.text) === n).map(() => ({ value: n, src: l, level: 'High' })))[0] : null;
  if (count) {
    const rows = taggedFigures('noi').filter(x => x.column && columnClass(x.column) === 'hist' && numberTokens(x.src.text).some(t => Math.abs(t.value * n - x.value) <= n));
    // 87.5% of 8 units is 7 units. A market figure on another page rarely lands on a whole number of units.
    const filled = figuresOf('occupancy').filter(x => Math.abs(x.value * n / 100 - Math.round(x.value * n / 100)) <= Math.max(0.01, n * 0.0006));
    const o = filled.length && filled.every(x => sameNumber(x.value, filled[0].value)) ? { value: filled[0].value, src: prep.lines.find(l => l.page === filled[0].page && l.text === filled[0].quote), level: 'Medium' } : null;
    const found = { askingPrice: p, pricePerUnit: u, units: count, noi: rows.length && rows.every(x => sameNumber(x.value, rows[0].value)) ? rows[0] : null, occupancy: o && o.src ? o : null };
    if (found.noi) found.annualDebtService = taggedFigures('annualDebtService').find(x => x.src.page === found.noi.src.page && x.column === found.noi.column);
    for (const [id, x] of Object.entries(found)) if (x && !accepted[id]) accept(id, x, PERIODS[id] || 'Current');
  }
}
// A portfolio sold as one deal, with one summary for all of it: its price, NOI and cap rate must agree with each other.
if (portfolioLine && !unstated.length) {
  const only = (id, label) => { const all = taggedFigures(id).filter(x => label.test(x.label.trim()) && !(x.column && columnClass(x.column) !== 'hist')); return all.length && all.every(x => sameNumber(x.value, all[0].value)) ? all[0] : null; };
  const p = only('askingPrice', /^(list|asking|offering|portfolio|total) price:?$/i), n = only('noi', /^(current|t-?12|in-place|total|portfolio) (noi|net operating income):?$/i), c = only('capRate', /^(current |t-?12 |in-place )?cap rate:?$/i);
  if (p && n && c && Math.abs(n.value / p.value * 100 - c.value) <= Math.max(0.01, (c.step || 0) / 2 + 0.005)) {
    const rest = { askingPrice: p, noi: n, capRate: c, occupancy: only('occupancy', /^(current |physical |unit |total )*occupancy( rate)?:?$/i), units: null };
    const counts = prep.lines.flatMap(l => (l.tags || []).filter(t => /^(total |number of )units:?$/i.test(t.label.trim()) && /^\d[\d,]*$/.test(t.text)).map(t => ({ value: toNum(t.text), src: l, level: 'High' })));
    if (counts.length && counts.every(x => x.value === counts[0].value)) rest.units = counts[0];
    for (const [id, x] of Object.entries(rest)) if (x && !accepted[id]) accept(id, x, PERIODS[id] || 'Current');
  }
}
// A building with nobody in it is 0% occupied, although the memo rarely prints the number.
if (!accepted.occupancy && !portfolioLine) {
  const empty = prep.lines.find(l => /\b(property|asset|building|community)( is|,)? (currently |now |100% |completely |entirely )+vacant\b|\bdelivered (100% )?vacant\b|\bvacant (asset|building|property) opportunity\b/i.test(l.text));
  if (empty && (out.fields || []).some(f => f.id === 'occupancy' && (/vacant/i.test(String(f.value)) || toNum(f.value) === 0))) accept('occupancy', { value: 0, src: empty, level: 'Medium' }, 'Current');
}
/** The occupancy the rent roll adds up to, when it lists every unit. */
const byStatus = prep.rentRoll || { occupied: 0, vacant: 0 }, sum = r => r.occupied + r.vacant;
// Rows with a rent but no status word count only when they add up to a unit count the memo states: its own, or the total under the rent roll.
const byRent = (() => {
  const add = pages => ({ occupied: 0, vacant: 0, ...pages.reduce((a, p) => ({ occupied: a.occupied + p.occupied, vacant: a.vacant + p.vacant, page: a.vacant || (a.page && !p.vacant) ? a.page : p.page, quote: a.vacant || (a.page && !p.vacant) ? a.quote : p.quote }), { occupied: 0, vacant: 0 }) });
  const pages = prep.rentRows || [], stated = [accepted.units?.value, ...pages.flatMap(p => p.totals)].filter(n => typeof n === 'number');
  return [add(pages), add(pages.filter(p => sum(p) >= 4))].find(r => sum(r) >= 4 && stated.includes(sum(r)) && (typeof accepted.units?.value !== 'number' || sum(r) === accepted.units.value)) || null;
})();
const roll = sum(byStatus) >= 5 || !byRent ? byStatus : byRent, rows = sum(roll);
const rollOccupancy = !portfolioLine && rows >= 4 && (typeof accepted.units?.value !== 'number' || rows === accepted.units.value) ? { value: roll.occupied / rows * 100, page: roll.page, quote: roll.quote } : null;
// Statements print the loan payment in parentheses, because it is subtracted. It is still an amount to cover.
if (typeof accepted.annualDebtService?.value === 'number') accepted.annualDebtService.value = Math.abs(accepted.annualDebtService.value);
/** A stated ratio that only works on forecast NOI is shown as a forecast, next to what trailing income gives. The verdict uses the trailing one. */
const trailingRatio = {};
const markForecastRatio = (id, calc, tolerance) => {
  const stated = accepted[id]?.value, t = accepted.noi?.value, f = accepted.projectedNoi?.value;
  if (typeof stated !== 'number' || typeof t !== 'number' || typeof f !== 'number' || (accepted[id].column && columnClass(accepted[id].column) === 'hist') || /\bt-?\s?\d+|trailing|current|in-?place/i.test(accepted[id].quote)) return;
  const near = n => Math.abs(calc(n) - stated) <= Math.max(tolerance, (accepted[id].step || 0) / 2 + tolerance / 5);
  if (near(f) && !near(t)) { trailingRatio[id] = calc(t); accepted[id].period = 'Projected / pro forma'; }
};
if (typeof accepted.askingPrice?.value === 'number') markForecastRatio('capRate', n => n / accepted.askingPrice.value * 100, 0.06);
if (typeof accepted.annualDebtService?.value === 'number' && accepted.annualDebtService.value > 0) markForecastRatio('dscr', n => n / accepted.annualDebtService.value, 0.011);
// The memo prints no trailing or plain cap rate, only one for Year 1. It is shown, with its period.
if (!accepted.capRate && !portfolioLine && !(accepted.noi && typeof accepted.askingPrice?.value === 'number')) {
  const first = prep.lines.flatMap(l => (l.tags || []).map(tag => ({ l, tag, t: numberTokens(tag.text)[0] }))).filter(x => x.t?.kind === 'pct' && x.t.value > 1 && x.t.value < 20 && /^(year 1|yr\.? 1|first[- ]year|pro[- ]?forma) (going-in )?cap rate:?$/i.test(x.tag.label.trim()));
  if (first.length && first.every(x => sameNumber(x.t.value, first[0].t.value))) accept('capRate', { value: first[0].t.value, src: first[0].l, level: 'High', step: first[0].t.step, column: 'Year 1' }, 'Projected / pro forma');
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
if (!accepted.occupancy && rollOccupancy) metrics.push({ id: 'occupancy', label: 'Occupancy', value: fmtPct(rollOccupancy.value), raw: rollOccupancy.value, sourceType: 'Calculated', status: 'Verified', period: 'Current', evidence: [{ page: rollOccupancy.page, quote: rollOccupancy.quote }], note: roll === byRent ? `${roll.occupied} of ${rows} units on the rent roll show a current rent` : `${roll.occupied} of ${rows} units on the rent roll are occupied`, confidence: 'Medium', confidenceReason: 'Counted from the rent roll rows. The memo prints no occupancy figure.' });
else metrics.push(explicit('occupancy', 'Occupancy', fmtPct, 'No occupancy figure is printed.', 'Current'));
// Price per unit. Shop or office suites differ too much in size for it, and homes sold together with storage units share one price.
const unitLine = accepted.units?.quote || '';
const oddUnits = /\bsuites?\b/i.test(unitLine) && !/\bunits?\b|apartment|hotel/i.test(unitLine) ? 'The memo counts suites, so a price per unit would not mean much. Use price per square foot.'
  : /\b\d+\b[^.]*\bunits?\b and \(?\d+\b[^.]*\b(storage|commercial|retail|office)\b/i.test(unitLine) ? 'The price also covers other kinds of units, so it cannot be divided by the homes alone.' : '';
if (accepted.pricePerUnit) metrics.push(explicit('pricePerUnit', 'Price per unit', fmtUSD, '', 'Underwriting'));
else if (priceNum && units && !oddUnits) metrics.push({ id: 'pricePerUnit', label: 'Price per unit', value: fmtUSD(priceNum / units), raw: priceNum / units, sourceType: 'Calculated', status: 'Verified', period: 'Underwriting', evidence: [...ev('askingPrice'), ...ev('units')], note: 'Asking price ÷ units', ...confidenceOf('askingPrice', 'units') });
else metrics.push(blocked('pricePerUnit', 'Price per unit', unpriced ? 'The offering is unpriced, so price per unit cannot be calculated.' : oddUnits && priceNum ? oddUnits : 'Requires an asking price and unit count.'));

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
for (const m of metrics) if (trailingRatio[m.id] !== undefined) m.note = `The memo uses forecast NOI for this. On trailing NOI it is ${m.id === 'dscr' ? Math.round(trailingRatio.dscr * 100) / 100 + 'x' : fmtPct(trailingRatio.capRate)}.`;
for (const m of metrics) {
  if (m.status !== 'Not Found' || m.byProperty || !topicRe[m.id]) continue;
  const hit = prep.lines.find(l => pointerRe.test(l.text) && topicRe[m.id].test(l.text));
  if (hit) Object.assign(m, { value: 'External Reference', evidence: [{ page: hit.page, quote: hit.text }], note: `Not printed in the OM. The OM says it is provided elsewhere (page ${hit.page}).`, externalReference: true });
}

// A number the model found but the checks could not confirm is not "not printed". Say what it was and where to look.
const forecastNoi = typeof accepted.projectedNoi?.value === 'number' ? accepted.projectedNoi : null;
for (const m of metrics) {
  if (m.status !== 'Not Found' || m.byProperty) continue;
  const show = { noi: fmtUSD, pricePerUnit: fmtUSD, dscr: n => n + 'x' }[m.id] || fmtPct;
  if (m.id === 'noi' && forecastNoi) { Object.assign(m, { note: `The memo prints only a forecast: ${fmtUSD(forecastNoi.value)} (page ${forecastNoi.page}). No trailing NOI is given.` }); continue; }
  if (m.id === 'capRate' && forecastNoi && priceNum && noi === null) { Object.assign(m, { note: `No trailing NOI is given. On forecast NOI of ${fmtUSD(forecastNoi.value)} the cap rate would be ${fmtPct(forecastNoi.value / priceNum * 100)}.` }); continue; }
  const lost = rejected.find(r => r.field === m.id && toNum(r.value) !== null && lines.get(r.line) && !/later year|forecast|pro forma|per-unit column|several properties/i.test(r.reason));
  if (lost) Object.assign(m, { note: `Possible value ${show(toNum(lost.value))} on page ${lines.get(lost.line).page}, but it could not be confirmed (${lost.reason.toLowerCase()}). Check the page.` });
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
if (accepted.occupancy && rollOccupancy && Math.abs(accepted.occupancy.value - rollOccupancy.value) > 3) addCheck('rentRoll', 'Occupancy against the rent roll', 'Review', `The memo states ${fmtPct(accepted.occupancy.value)}, but ${roll.occupied} of ${rows} units on the rent roll are occupied (${fmtPct(rollOccupancy.value)}).`, [...ev('occupancy'), { page: roll.page, quote: roll.quote }]);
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
// Name the forecast the way the memo does. "Year 1" only when the memo says so.
{ const c = accepted.projectedNoi?.column; if (c && !/\by(ea)?r\.?\s?1\b/i.test(c)) labels.projectedNoi = `Pro forma NOI (${c})`; }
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

// ---------- Verdict ----------
// Fixed rules on verified numbers, so the same facts always give the same answer. The thresholds are screening defaults, not investment advice.
const metricRaw = id => { if (trailingRatio[id] !== undefined) return trailingRatio[id]; const m = metrics.find(x => x.id === id); return m?.status === 'Verified' && typeof m.raw === 'number' ? m.raw : null; };
const verdict = (() => {
  const cap = metricRaw('capRate'), dscr = metricRaw('dscr'), occ = metricRaw('occupancy'), capIsForecast = accepted.capRate && trailingRatio.capRate === undefined && /pro forma/i.test(accepted.capRate.period || '');
  const fails = [], concerns = [], unknown = [];
  if (noi !== null && noi <= 0) fails.push(`trailing NOI is ${fmtUSD(noi)}`);
  if (noi === null && proj !== null && proj <= 0) fails.push(`forecast NOI is ${fmtUSD(proj)}`);
  if (occ === 0) fails.push('the property is vacant');
  if (dscr !== null && dscr < 1) fails.push(`DSCR is ${mult(dscr)}, so income does not cover the debt`); else if (dscr !== null && dscr < 1.25) concerns.push(`DSCR of ${mult(dscr)} is under 1.25x`);
  if (cap !== null && cap < 4) fails.push(`the cap rate is ${fmtPct(cap)}, under 4%`); else if (cap !== null && cap < 5.5) concerns.push(`the ${fmtPct(cap)} cap rate is under 5.5%`);
  if (occ !== null && occ > 0 && occ < 60) fails.push(`only ${fmtPct(occ)} is occupied`); else if (occ !== null && occ > 0 && occ < 90) concerns.push(`${fmtPct(occ)} occupancy is under 90%`);
  if (checks.some(c => c.status === 'Conflict')) concerns.push('the memo contradicts itself');
  if (noi === null) unknown.push('trailing NOI');
  if (cap === null || capIsForecast) unknown.push('a cap rate on trailing income');
  if (occ === null) unknown.push('occupancy');
  const list = a => a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`, cap1 = t => t[0].toUpperCase() + t.slice(1);
  if (portfolioLine && byProperty.length) return null;
  if (fails.length) return ['Pass', `${cap1(list(fails))}. This fails the basic screen unless the plan is a turnaround.`];
  if (!concerns.length && !unknown.length) return ['Buy', `Clears the basic screen: ${fmtPct(cap)} cap rate on trailing NOI, ${fmtPct(occ)} occupied${dscr === null ? '' : ` and ${mult(dscr)} DSCR`}. Worth full underwriting.`];
  return ['Consider', [concerns.length ? `${cap1(list(concerns))}.` : '', unknown.length ? `The memo does not give ${list(unknown)}, so ask for ${unknown.length > 1 ? 'them' : 'it'} before underwriting.` : ''].filter(Boolean).join(' ')];
})();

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
  recommendation: verdict ? verdict[0] : out.recommendation || 'Consider',
  recommendationRationale: verdict ? verdict[1] : out.recommendationRationale || '',
  risks, opportunities,
  diligenceQuestions: out.diligenceQuestions || [],
  missingInformation: metrics.filter(m => m.status !== 'Verified').map(m => ({ metric: m.label, status: m.externalReference ? 'External Reference' : m.status, reason: m.note })),
  validation: { acceptedFields: Object.keys(accepted).length, rejectedFields: rejected.length, rejected, textTruncated: prep.truncated, narrative, ...(prep.foreignPages?.length ? { skippedPages: prep.foreignPages } : {}) },
  meta: { fileName: prep.fileName, pageCount: prep.pageCount, model: res.model || 'unknown', promptVersion: prep.promptVersion || 'unknown', processedAt: new Date().toISOString(), durationMs: Date.now() - prep.startedAt, inputTokens: res.usage?.input_tokens ?? null, outputTokens: res.usage?.output_tokens ?? null },
};
return [{ json: report }];
