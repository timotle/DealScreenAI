// n8n Code node: "Verify answer" (DealScreen chat with the OM)
// Keeps only citations whose quote really appears on the cited line, and flags numbers in the
// answer that no verified citation contains, or that belong to another property than the answer says.
// A number in the question is not evidence.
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
  if (src && q.length >= 3 && norm(src.text).includes(q)) citations.push({ page: src.page, quote: src.text, n: src.n });
  else rejected.push({ line: c.line, quote: c.quote, reason: src ? 'Quote not found on the cited line' : 'Cited line does not exist' });
}
// de-duplicate citations
const seen = new Set();
const unique = citations.filter(c => { const k = c.page + '|' + c.quote + '|' + c.n; if (seen.has(k)) return false; seen.add(k); return true; });

// Numbers must match in value and kind; rounding is allowed only to the precision the answer prints.
const support = unique.map(c => c.quote).flatMap(t => [...numberTokens(t, true), ...smallCounts(t)]);
const unverifiedNumbers = [...new Set(proseNumbers(out.answer).filter(t => !supportedBy(t, support)).map(t => t.value))];

// ---------- Whose number is it? ----------
// An OM can sell several properties. "The combined NOI is $990,000" is wrong when the quoted $990,000 is one property's,
// although the number itself is printed. Compare whose number the answer says it is with whose number the OM says it is.
const scopeIssues = [];
if (out.found && unique.length) {
  const om = readOffering({ lines: prep.outline || prep.lines });
  if (om.properties.length > 1) scopeIssues.push(...wrongOwners(om));
}
function wrongOwners(om) {
  const byLine = new Map((prep.outline || prep.lines).map(l => [l.n ?? l.id, l]));
  const esc = s => s.replace(/[^\w\s]/g, '\\$&');
  // "Fernwood Apartments" can be called "Fernwood", unless that also fits another property.
  const short = n => n.replace(/^the /i, '').replace(/\s+(apartments?|apartment homes|homes|residences|townhomes|suites|inn|hotel|center|centre|plaza|building|property)$/i, '');
  const called = om.properties.map(name => ({ name, re: new RegExp(`\\b${esc(om.properties.some(o => o !== name && short(o).toLowerCase() === short(name).toLowerCase()) ? name : short(name))}\\b`, 'gi') }));
  const ALL = /\b(combined|consolidated|aggregate|overall|portfolio(?:[- ]wide)?|(?:whole|entire|full|total) (?:offering|deal|transaction|portfolio|package)|the (?:offering|deal|transaction|package)|(?:both|all)(?: (?:of the )?(?:two|three|four|five|six|\d+))?(?: (?:properties|assets|communities|sites|hotels|facilities|buildings))?|(?:two|three|four|five|six|\d+) (?:properties|assets|communities|sites|hotels|facilities)|together|in total)\b/gi;
  const NEGATED = /\b(not|no|never|without|neither|nor|isn['’]t|doesn['’]t|rather than|instead of|only|excluding)\b[^.;,]*$/i;
  /** Who a sentence talks about, in order: { at, end, name } or { at, end, whole }. */
  const mentions = text => {
    const names = called.flatMap(({ name, re }) => [...text.matchAll(re)].map(m => ({ at: m.index, end: m.index + m[0].length, name })))
      .filter((m, i, all) => !all.some(o => o !== m && o.at <= m.at && o.end >= m.end && o.end - o.at > m.end - m.at));
    const whole = [...text.matchAll(ALL)].map(m => ({ at: m.index, end: m.index + m[0].length, whole: true }))
      // "Ridgeview, one of two properties in the offering": still about Ridgeview.
      .filter(m => !NEGATED.test(text.slice(0, m.at)) && !(names.some(n => n.at < m.at) && /\b(in|of|within|from|among|under|part of|one of)\s+(the\s+)?$/i.test(text.slice(0, m.at))));
    return [...names, ...whole].filter(m => !(m.whole && names.some(n => n.at <= m.at && n.end >= m.end))).sort((a, b) => a.at - b.at);
  };
  const last = text => { const m = mentions(text); if (!m.length) return null; const names = [...new Set(m.filter(x => x.name).map(x => x.name))]; return m.some(x => x.whole) || names.length > 1 ? { whole: true } : { name: names[0] }; };
  /** The property, or the whole offering, that a sentence gives a number for. */
  const claimed = (text, tokens, k) => {
    const all = mentions(text), t = tokens[k], from = tokens[k - 1]?.end ?? 0, to = tokens[k + 1]?.index ?? text.length;
    const after = all.filter(m => m.at >= t.end && m.at < to), before = all.filter(m => m.end <= t.index);
    // "$990,000 at Ridgeview", "$990,000 (Ridgeview)", "$990,000 combined"
    // "7.25% and 7.80% for Harbor Inn and Summit Inn": in order.
    const run = [t], follows = (a, b) => a && b && a.kind === b.kind && /^[\s,]*(and|&)?\s*$/i.test(text.slice(a.end, b.index));
    for (let i = k; follows(tokens[i - 1], tokens[i]); i--) run.unshift(tokens[i - 1]);
    for (let i = k; follows(tokens[i], tokens[i + 1]); i++) run.push(tokens[i + 1]);
    if (run.length > 1) {
      const names = all.filter(m => m.name && m.at >= run[run.length - 1].end).slice(0, run.length);
      if (names.length === run.length && /^\s*(,\s*)?(for|at|from|in)\s+(the\s+)?$/i.test(text.slice(run[run.length - 1].end, names[0].at))) return names[run.indexOf(t)];
    }
    // "North has 100 units and South 120, totaling 220"
    if (tokens.slice(0, k).filter(x => x.kind === t.kind).length > 1 && /\b(total(l?ing|s)?|adding up|combin\w+)( (of|to|is))?\s*$/i.test(text.slice(from, t.index))) return { whole: true };
    const next = after[0];
    if (next && /^\s*[(,]?\s*(is\s+)?((at|for|from|in|of|across|belongs to|relates to)\s+)?(the\s+)?$/i.test(text.slice(t.end, next.at))) return next;
    // "Ridgeview's $990,000 is the combined NOI"
    const stated = after.find(m => m.whole && /\b(is|as|represents?|equals?|being)\b/i.test(text.slice(t.end, m.at)));
    if (stated) return stated;
    if (before.length) {
      // "Ridgeview and Brookline have NOI of $990,000 and $720,000": in order. With one number, it is their total.
      const group = [before[before.length - 1]];
      for (let i = before.length - 2; i >= 0 && before[i].name && group[0].name && /^[\s,]*(and|&|or)?[\s,]*(the\s+)?$/i.test(text.slice(before[i].end, group[0].at)); i--) group.unshift(before[i]);
      const names = [...new Set(group.map(g => g.name))];
      // "The three properties have 100, 120 and 80 units": one number each.
      if (names.length < 2 && group[0].whole && run.length > 1 && /\b(both|properties|assets|communities|sites|hotels|facilities|buildings)\b/i.test(text.slice(group[0].at, run[0].index))) return { any: om.properties };
      if (names.length < 2) return group[group.length - 1];
      const end = all.find(m => m.at >= group[group.length - 1].end)?.at ?? text.length;
      const list = tokens.filter(x => x.index >= group[group.length - 1].end && x.index < end && x.kind === t.kind);
      if (list.length < names.length) return /\beach\b/i.test(text) ? { any: names } : { whole: true };
      return { name: names[list.indexOf(t) % names.length] };
    }
    return from === 0 ? after[0] || null : null;
  };
  const issues = [];
  let carried = null;
  for (const raw of String(out.answer).split(/(?<=[.!?;])\s+|\n+/)) {
    const text = digitsForWords(raw), tokens = numberTokens(text, true);
    const real = tokens.filter(t => t.kind !== 'date' && !(t.kind === 'plain' && !t.scaled && /^(19|20)\d\d$/.test(t.text)) && proseNumbers(raw).some(p => p.value === t.value && p.kind === t.kind));
    real.forEach((t, k) => {
      // Where the quotes print this number, and whose it is there.
      const owners = unique.flatMap(c => { const l = byLine.get(c.n); return l ? numberTokens(l.text).flatMap((s, i) => (supportedBy(t, [s]) ? [om.ownerOf(l, i)] : [])) : []; });
      if (!owners.length || owners.some(o => !o.whole && !o.name)) return;
      const claim = claimed(text, real, k) || carried || prep.asked?.map(last).find(Boolean) || {};
      const fits = o => (claim.any ? claim.any.includes(o.name) : claim.name ? o.name === claim.name : !!o.whole);
      if (owners.some(fits)) return;
      const names = [...new Set(owners.map(o => o.name).filter(Boolean))];
      if (!issues.some(x => x.value === t.value)) issues.push({ value: t.value, text: t.text, quotedFor: names.length ? names.join(' and ') : 'the whole offering', answeredFor: claim.any?.join(' and ') || claim.name || (claim.whole ? 'the whole offering' : 'not stated') });
    });
    const said = last(raw); if (said) carried = said;
  }
  return issues;
}

let status = 'Verified';
let answer = String(out.answer || '').trim();
if (!out.found) status = 'Not in OM';
else if (!unique.length) { status = 'Unverified'; answer = 'I could not verify an answer to this in the OM text. Try rephrasing, or check the Evidence tab.'; }
else if (unverifiedNumbers.length || scopeIssues.length) status = 'Partly verified';
if (status === 'Partly verified' && scopeIssues.length) answer += '\n\nCheck this: ' + scopeIssues.map(x => `${x.text} is the figure for ${x.quotedFor}${x.answeredFor === 'not stated' ? '' : `, not for ${x.answeredFor}`}.`).join(' ');

return [{ json: {
  ok: true, schemaVersion: 'dealscreen-chat.v1', question: prep.question, answer, status,
  citations: unique.map(({ page, quote }) => ({ page, quote })), unverifiedNumbers, scopeIssues, rejectedCitations: rejected,
  meta: { model: prep.request.model, durationMs: Date.now() - prep.startedAt, inputTokens: res.usage?.input_tokens ?? null, outputTokens: res.usage?.output_tokens ?? null, textTruncated: prep.truncated },
} }];
