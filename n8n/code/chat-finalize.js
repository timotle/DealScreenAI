// n8n Code node: "Verify answer" (DealScreen chat with the OM)
// Keeps only citations whose quote really appears on the cited line, and flags numbers in the
// answer that no verified citation (or the question itself) contains.
const prep = $('Prepare chat').first().json;
const res = $input.first().json;
const lines = new Map(prep.lines.map(l => [l.id, l]));
let out;
try {
  const text = res.output_text || (res.output || []).flatMap(o => o.content || []).find(c => c.type === 'output_text')?.text;
  out = JSON.parse(text);
} catch (e) {
  return [{ json: { ok: false, status: 502, error: 'The AI response could not be read. Please try again.' } }];
}
const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9.%$]/g, '');
const citations = []; const rejected = [];
for (const c of out.citations || []) {
  const src = lines.get(c.line);
  const q = norm(c.quote);
  if (src && q.length >= 3 && norm(src.text).includes(q)) citations.push({ page: src.page, quote: src.text });
  else rejected.push({ line: c.line, quote: c.quote, reason: src ? 'Quote not found on the cited line' : 'Cited line does not exist' });
}
// de-duplicate citations
const seen = new Set();
const unique = citations.filter(c => { const k = c.page + '|' + c.quote; if (seen.has(k)) return false; seen.add(k); return true; });

const numsIn = s => (String(s).match(/-?\d[\d,]*(?:\.\d+)?/g) || []).map(x => Number(x.replace(/,/g, ''))).filter(n => !Number.isNaN(n));
const support = [...unique.map(c => c.quote), prep.question].join(' ');
const supportNums = numsIn(support);
// Ignore period/page labels such as "12-month", "Year 1", "T-12", "page 4" when checking numbers.
const answerForNums = String(out.answer || '').replace(/\b\d{1,2}[- ]?(month|months|mo|year|yr)s?\b/gi, ' ').replace(/\b(year|yr|t-?|page|p\.|pages|phase|building|floor|level|class)\s*\d{1,4}\b/gi, ' ');
const unverifiedNumbers = [...new Set(numsIn(answerForNums).filter(n => !supportNums.some(x => Math.abs(x - n) <= Math.max(0.011, Math.abs(n) * 0.005))))];

let status = 'Verified';
let answer = String(out.answer || '').trim();
if (!out.found) status = 'Not in OM';
else if (!unique.length) { status = 'Unverified'; answer = 'I could not verify an answer to this in the OM text. Try rephrasing, or check the Evidence tab.'; }
else if (unverifiedNumbers.length) status = 'Partly verified';

return [{ json: {
  ok: true, schemaVersion: 'dealscreen-chat.v1', question: prep.question, answer, status,
  citations: unique, unverifiedNumbers, rejectedCitations: rejected,
  meta: { model: prep.request.model, durationMs: Date.now() - prep.startedAt, inputTokens: res.usage?.input_tokens ?? null, outputTokens: res.usage?.output_tokens ?? null, textTruncated: prep.truncated },
} }];
