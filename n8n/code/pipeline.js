// n8n Code node: "Pipeline" (DealScreen shared deal pipeline)
// Input (JSON body): { action: 'list'|'save'|'update'|'delete', teamCode: string, deal?, id?, stage?, note? }
// Storage: workflow static data (persists across production runs). Only report summaries are stored,
// never the OM text. A team shares deals by using the same team code (6-40 characters).
const STAGES = ['New', 'Screening', 'Diligence', 'Offer', 'Passed'];
const MAX_DEALS_PER_TEAM = 200, MAX_TEAMS = 100, MAX_NOTES = 100;
const b = $input.first().json.body || {};
const reply = (status, json) => [{ json: { status, ...json } }];
const team = String(b.teamCode || '').trim();
if (!/^[A-Za-z0-9_-]{6,40}$/.test(team)) return reply(400, { ok: false, error: 'Team code must be 6-40 letters, numbers, - or _.' });

const store = $getWorkflowStaticData('global');
store.teams = store.teams || {};
// hasOwn, because a team code such as "constructor" would otherwise find a built-in property.
const known = Object.prototype.hasOwnProperty.call(store.teams, team);
const deals = known ? store.teams[team] : [];
const clip = (s, n) => String(s == null ? '' : s).slice(0, n);
const list = v => (Array.isArray(v) ? v.filter(x => x && typeof x === 'object') : []);
const now = new Date().toISOString();

switch (b.action) {
  case 'list': break;
  case 'save': {
    const d = b.deal || {};
    const p = d.property || {};
    if (typeof p.name !== 'string' || !p.name.trim()) return reply(400, { ok: false, error: 'deal.property.name is required.' });
    // Same file and property name = same deal, whoever saves it.
    const key = x => [clip(x.fileName, 200), clip(x.name, 120)].map(v => v.replace(/\s+/g, ' ').trim().toLowerCase()).join('|');
    const twin = deals.find(x => key({ fileName: x.fileName, name: x.property.name }) === key({ fileName: d.meta?.fileName, name: p.name }));
    if (twin) return reply(409, { ok: false, error: `${twin.property.name} is already in this pipeline (${twin.stage}).` });
    if (deals.length >= MAX_DEALS_PER_TEAM) return reply(429, { ok: false, error: 'This team pipeline is full (200 deals).' });
    // A team exists once it has a deal, so looking at an unused code or sending a bad request takes no slot.
    if (!known) {
      if (Object.keys(store.teams).length >= MAX_TEAMS) return reply(429, { ok: false, error: 'Team limit reached.' });
      Object.defineProperty(store.teams, team, { value: deals, writable: true, enumerable: true, configurable: true });
    }
    deals.unshift({
      id: Math.random().toString(36).slice(2, 10) + Date.now().toString(36),
      savedAt: now, updatedAt: now, savedBy: clip(b.savedBy, 60), stage: 'New', notes: [],
      fileName: clip(d.meta?.fileName, 200),
      property: { name: clip(p.name, 120), location: clip(p.location, 160), assetType: clip(p.assetType, 80), units: clip(p.units, 20), yearBuilt: clip(p.yearBuilt, 10), askingPrice: clip(p.askingPrice, 40) },
      recommendation: clip(d.recommendation, 20), recommendationRationale: clip(d.recommendationRationale, 600),
      coreMetrics: list(d.coreMetrics).slice(0, 6).map(m => ({ id: clip(m.id, 30), label: clip(m.label, 40), value: clip(m.value, 40), sourceType: clip(m.sourceType, 20), raw: typeof m.raw === 'number' ? m.raw : null })),
      topRisks: list(d.risks).slice(0, 5).map(r => ({ title: clip(r.title, 160), severity: clip(r.severity, 10) })),
    });
    break;
  }
  case 'update': {
    const d = deals.find(x => x.id === b.id);
    if (!d) return reply(404, { ok: false, error: 'Deal not found.' });
    // A full deal refuses the note. Older notes are never removed to make room.
    if (b.note && d.notes.length >= MAX_NOTES) return reply(409, { ok: false, error: `This deal already has ${MAX_NOTES} notes, which is the most it can hold. Your note was not saved.` });
    if (b.stage !== undefined) { if (!STAGES.includes(b.stage)) return reply(400, { ok: false, error: 'Unknown stage.' }); d.stage = b.stage; }
    if (b.note) { d.notes.push({ at: now, by: clip(b.savedBy, 60), text: clip(b.note, 1000) }); }
    d.updatedAt = now;
    break;
  }
  case 'delete': {
    const i = deals.findIndex(x => x.id === b.id);
    if (i < 0) return reply(404, { ok: false, error: 'Deal not found.' });
    deals.splice(i, 1);
    if (!deals.length) delete store.teams[team];
    break;
  }
  default: return reply(400, { ok: false, error: 'action must be list, save, update or delete.' });
}
return reply(200, { ok: true, schemaVersion: 'dealscreen-pipeline.v1', stages: STAGES, deals });
