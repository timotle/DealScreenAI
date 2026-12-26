// n8n Code node: "Verify answer" (DealScreen chat with the OM)
// Keeps only citations whose quote really appears on the cited line, and flags numbers in the
// answer that no verified citation contains. A number in the question is not evidence.
const prep = $('Prepare chat').first().json;
const res = $input.first().json;
const lines = new Map(prep.lines.map(l => [l.id, l]));
let out;
try {
  const text = res.output_text || (res.output || []).flatMap(o => o.content || []).find(c => c.type === 'output_text')?.text;
  out = JSON.parse(text);
  if (!out || typeof out.found !== 'boolean' || typeof out.answer !== 'string' || !Array.isArray(out.citations)) throw new Error('not an answer');
  out.citations = out.citations.filter(c => c && typeof c === 'object');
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

// Numbers must match in value and kind; rounding is allowed only to the precision the answer prints.
const support = unique.map(c => c.quote).flatMap(t => [...numberTokens(t, true), ...smallCounts(t)]);
const unverifiedNumbers = [...new Set(proseNumbers(out.answer).filter(t => !supportedBy(t, support)).map(t => t.value))];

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
