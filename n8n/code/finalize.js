// n8n Code node: "Validate and build report"
const prep = $('Prepare excerpts').first().json;
const res = $input.first().json;
const lines = new Map(prep.lines.map(l => [l.id, l]));
let out;
try {
  const text = res.output_text || (res.output || []).flatMap(o => o.content || []).find(c => c.type === 'output_text')?.text;
  out = JSON.parse(text);
} catch (e) {
  return [{ json: { ok: false, status: 502, error: 'The AI response could not be read. Please try again.' } }];
}

const numsIn = (s) => {
  const found = [];
  const re = /\$?\s*(-?\d{1,3}(?:,\d{3})+(?:\.\d+)?|-?\d+(?:\.\d+)?)\s*(million|mm|m|billion|bn|b|k|thousand)?\b/gi;
  let m;
  while ((m = re.exec(s))) {
    const base = Number(m[1].replace(/,/g, ''));
    const suf = (m[2] || '').toLowerCase();
    const mult = /^(million|mm|m)$/.test(suf) ? 1e6 : /^(billion|bn|b)$/.test(suf) ? 1e9 : /^(k|thousand)$/.test(suf) ? 1e3 : 1;
    found.push(base * mult, base);
  }
  return found;
};
// Some OMs print headings letter-spaced ("U N P R I C E D"); also check those lines with the spaces removed.
const spaced = s => { const t = String(s).trim().split(/\s+/); return t.length >= 6 && t.filter(x => x.length === 1).length / t.length >= 0.7; };
const flat = s => spaced(s) ? String(s).replace(/\s+/g, '') : String(s);
const both = s => String(s) + ' \n ' + flat(s);
const toNum = (v) => typeof v === 'number' ? v : (() => { const s = String(v).replace(/[$,%x×\s]/gi, ''); return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null; })();
const close = (a, b) => Math.abs(a - b) <= Math.max(0.011, Math.abs(b) * 0.005);

const accepted = {}; const rejected = [];
for (const f of out.fields || []) {
  let src = lines.get(f.line);
  let ok = false; let value = f.value;
  if (src) {
    if (f.id === 'askingPrice' && typeof value === 'string' && /unpriced|not priced|market|tbd|to be determined/i.test(value)) {
      ok = /unpriced|not priced|no (asking|list) price|without an asking|market[- ]driven|call for offers|tbd|to be determined/i.test(both(src.text)); value = 'Unpriced';
    } else if (['propertyName','location','assetType'].includes(f.id)) {
      const norm = s => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
      ok = norm(value).length > 1 && norm(src.text).includes(norm(value).slice(0, 40));
    } else {
      const n = toNum(value);
      if (n !== null) { ok = numsIn(both(src.text)).some(x => close(Math.abs(n), Math.abs(x))); value = n; }
    }
  }
  // Text fields cited on the wrong line: re-anchor to the first line that actually contains the value
  if (!ok && ['propertyName','location','assetType'].includes(f.id)) {
    const norm = s => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
    const hit = norm(value).length > 3 && prep.lines.find(l => norm(l.text).includes(norm(value).slice(0, 40)));
    if (hit) { ok = true; src = hit; }
  }
  if (ok && !accepted[f.id]) accepted[f.id] = { value, page: src.page, quote: src.text, period: f.period };
  else if (!ok) rejected.push({ field: f.id, value: f.value, line: f.line, reason: src ? 'Value not found on the cited line' : 'Cited line does not exist' });
}

const fmtUSD = n => '$' + Math.round(n).toLocaleString('en-US');
const fmtPct = n => (Math.round(n * 100) / 100) + '%';
const ev = id => accepted[id] ? [{ page: accepted[id].page, quote: accepted[id].quote }] : [];
const explicit = (id, label, fmt, missingReason, period) => accepted[id]
  ? { id, label, value: fmt(accepted[id].value), raw: accepted[id].value, sourceType: 'Explicit', status: 'Verified', period: accepted[id].period || period, evidence: ev(id) }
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
else if (noi && priceNum) metrics.push({ id: 'capRate', label: 'Cap rate', value: fmtPct(noi / priceNum * 100), raw: noi / priceNum * 100, sourceType: 'Calculated', status: 'Verified', period: 'Underwriting', evidence: [...ev('noi'), ...ev('askingPrice')], note: 'Trailing NOI ÷ asking price' });
else metrics.push(blocked('capRate', 'Cap rate', unpriced ? 'The offering is unpriced, so cap rate cannot be calculated.' : 'Requires trailing NOI and an asking price.'));
// IRR: explicit, else calculated from verified equity cash flows
const flows = [];
for (const cf of out.equityCashFlows || []) {
  const src = lines.get(cf.line);
  if (src && numsIn(src.text).some(x => close(Math.abs(cf.value), x))) flows.push({ ...cf, page: src.page, quote: src.text });
  else rejected.push({ field: 'equityCashFlow', value: cf.value, line: cf.line, reason: 'Cash flow not found on the cited line' });
}
flows.sort((a, b) => a.year - b.year);
let irrCalc = null;
const years = flows.map(f => f.year);
if (flows.length >= 2 && flows[0].value < 0 && flows.slice(1).some(f => f.value > 0) && new Set(years).size === years.length && years[0] === 0) {
  const npv = r => flows.reduce((s, f) => s + f.value / Math.pow(1 + r, f.year), 0);
  let lo = -0.99, hi = 10;
  if (npv(lo) * npv(hi) < 0) { for (let i = 0; i < 200; i++) { const mid = (lo + hi) / 2; if (npv(lo) * npv(mid) <= 0) hi = mid; else lo = mid; } irrCalc = (lo + hi) / 2 * 100; }
}
const flowEv = [...new Map(flows.map(f => [f.line, { page: f.page, quote: f.quote }])).values()];
if (!accepted.irr && irrCalc !== null) metrics.push({ id: 'irr', label: 'IRR', value: fmtPct(irrCalc), raw: irrCalc, sourceType: 'Calculated', status: 'Verified', period: 'Projected / pro forma', evidence: flowEv, note: `Calculated from ${flows.length} verified annual equity cash flows (year 0 to ${years[years.length-1]})` });
else metrics.push(accepted.irr ? explicit('irr', 'IRR', fmtPct, '', 'Projected / pro forma') : { id: 'irr', label: 'IRR', value: 'Not Found', raw: null, sourceType: 'Missing', status: 'Not Found', period: 'Underwriting', evidence: [], note: 'No IRR is printed. IRR needs a purchase price, hold period, cash flows and exit assumptions.' });
// DSCR
if (accepted.dscr) metrics.push(explicit('dscr', 'DSCR', n => (Math.round(n * 100) / 100) + 'x', '', 'Underwriting'));
else if (noi && debt) metrics.push({ id: 'dscr', label: 'DSCR', value: (Math.round(noi / debt * 100) / 100) + 'x', raw: noi / debt, sourceType: 'Calculated', status: 'Verified', period: 'Underwriting', evidence: [...ev('noi'), ...ev('annualDebtService')], note: 'Trailing NOI ÷ annual debt service' });
else {
  const freeLine = prep.lines.find(l => /free\s*and\s*clear/i.test(flat(l.text)));
  if (freeLine) metrics.push({ id: 'dscr', label: 'DSCR', value: 'Debt-free', raw: null, sourceType: 'Missing', status: 'Not Found', period: 'Underwriting', evidence: [{ page: freeLine.page, quote: freeLine.text }], note: 'The OM offers the property free and clear of existing debt and gives no loan terms, so DSCR depends on the buyer\'s own financing.' });
  else metrics.push({ id: 'dscr', label: 'DSCR', value: 'Not Found', raw: null, sourceType: 'Missing', status: 'Not Found', period: 'Underwriting', evidence: [], note: 'No financing assumptions (annual debt service) are provided in the OM.' });
}
metrics.push(explicit('occupancy', 'Occupancy', fmtPct, 'No residential occupancy figure is printed.', 'Current'));
// Price per unit
if (accepted.pricePerUnit) metrics.push(explicit('pricePerUnit', 'Price per unit', fmtUSD, '', 'Underwriting'));
else if (priceNum && units) metrics.push({ id: 'pricePerUnit', label: 'Price per unit', value: fmtUSD(priceNum / units), raw: priceNum / units, sourceType: 'Calculated', status: 'Verified', period: 'Underwriting', evidence: [...ev('askingPrice'), ...ev('units')], note: 'Asking price ÷ units' });
else metrics.push(blocked('pricePerUnit', 'Price per unit', unpriced ? 'The offering is unpriced, so price per unit cannot be calculated.' : 'Requires an asking price and unit count.'));

// External references: a missing metric the OM says is provided elsewhere (data room, on request, etc.)
const pointerRe = /data room|upon request|on request|available (in|from|through|upon|via)|contact (the )?(broker|listing)|provided separately|separately|third[- ]party report|appraisal/i;
const topicRe = { noi: /\bnoi\b|operating (statement|results)|financials|t-?12/i, capRate: /cap(italization)? rate|pricing|price/i, irr: /\birr\b|returns?|cash flows?|underwriting model/i, dscr: /dscr|debt service|financing|loan|debt/i, occupancy: /occupan|rent roll/i, pricePerUnit: /pricing|price/i };
for (const m of metrics) {
  if (m.status !== 'Not Found' || !topicRe[m.id]) continue;
  const hit = prep.lines.find(l => pointerRe.test(l.text) && topicRe[m.id].test(l.text));
  if (hit) Object.assign(m, { value: 'External Reference', evidence: [{ page: hit.page, quote: hit.text }], note: `Not printed in the OM. The OM says it is provided elsewhere (page ${hit.page}).`, externalReference: true });
}

const labels = { propertyName: 'Property name', location: 'Location', assetType: 'Asset type', units: 'Units', yearBuilt: 'Year built', askingPrice: 'Asking price', projectedNoi: 'Year 1 pro forma NOI', annualDebtService: 'Annual debt service', equityMultiple: 'Equity multiple', averageRent: 'Average rent', parkingUtilization: 'Parking utilization', retailArea: 'Retail area (SF)', rentGrowth: 'Projected rent growth', vacancy: 'Vacancy' };
const fmtAny = (id, v) => typeof v !== 'number' ? String(v) : ['askingPrice','projectedNoi','annualDebtService','averageRent'].includes(id) ? fmtUSD(v) : ['parkingUtilization','rentGrowth','vacancy'].includes(id) ? fmtPct(v) : id === 'equityMultiple' ? v + 'x' : id === 'yearBuilt' ? String(v) : v.toLocaleString('en-US');
const otherFacts = Object.keys(labels).map(id => accepted[id]
  ? { id, label: labels[id], value: fmtAny(id, accepted[id].value), sourceType: 'Explicit', status: 'Verified', period: accepted[id].period, evidence: ev(id) }
  : { id, label: labels[id], value: 'Not Found', sourceType: 'Missing', status: 'Not Found', evidence: [] });

const cite = arr => (arr || []).map(r => { const src = lines.get(r.line); return src ? { title: r.title, severity: r.severity, explanation: r.explanation, evidence: [{ page: src.page, quote: src.text }] } : null; }).filter(Boolean);
const risks = cite(out.risks); const opportunities = cite(out.opportunities);
const sev = { High: 0, Medium: 1, Low: 2 }; risks.sort((a, b) => sev[a.severity] - sev[b.severity]);
if (unpriced && !risks.some(r => /unpriced|pricing|price/i.test(r.title))) risks.push({ title: 'Unpriced offering', severity: 'Medium', explanation: 'No asking price is given, so cap rate, price per unit and returns cannot be underwritten from the OM.', evidence: ev('askingPrice') });
if (!debt && !accepted.dscr && !metrics.some(m => m.id === 'dscr' && m.externalReference) && !risks.some(r => /financ|debt|loan/i.test(r.title))) risks.push({ title: 'No financing assumptions', severity: 'Low', explanation: 'The OM does not provide debt terms, so DSCR and levered returns cannot be evaluated.', evidence: [] });

const fact = id => accepted[id] ? fmtAny(id, accepted[id].value) : 'Not Found';
const report = {
  ok: true,
  schemaVersion: 'dealscreen-ai.v2',
  property: { name: fact('propertyName') !== 'Not Found' ? fact('propertyName') : prep.fileName.replace(/\.pdf$/i, ''), location: fact('location'), assetType: fact('assetType'), units: fact('units'), yearBuilt: fact('yearBuilt'), askingPrice: unpriced ? 'Unpriced' : fact('askingPrice') },
  coreMetrics: metrics,
  otherFacts,
  executiveSummary: out.executiveSummary || '',
  investmentThesis: out.investmentThesis || '',
  recommendation: out.recommendation || 'Consider',
  recommendationRationale: out.recommendationRationale || '',
  risks, opportunities,
  diligenceQuestions: out.diligenceQuestions || [],
  missingInformation: metrics.filter(m => m.status !== 'Verified').map(m => ({ metric: m.label, status: m.externalReference ? 'External Reference' : m.status, reason: m.note })),
  validation: { acceptedFields: Object.keys(accepted).length, rejectedFields: rejected.length, rejected, textTruncated: prep.truncated },
  meta: { fileName: prep.fileName, pageCount: prep.pageCount, model: res.model || 'unknown', processedAt: new Date().toISOString(), durationMs: Date.now() - prep.startedAt, inputTokens: res.usage?.input_tokens ?? null, outputTokens: res.usage?.output_tokens ?? null },
};
return [{ json: report }];
