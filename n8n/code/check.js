// n8n Code node: "Check upload"
const item = $input.first();
const bin = item.binary && (item.binary.data || Object.values(item.binary)[0]);
const startedAt = Date.now();
// Daily run cap (counts production runs; resets each UTC day)
const DAILY_LIMIT = 50;
const store = $getWorkflowStaticData('global');
const today = new Date().toISOString().slice(0, 10);
if (store.day !== today) { store.day = today; store.runs = 0; }
if (store.runs >= DAILY_LIMIT) return [{ json: { ok: false, status: 429, error: `Daily analysis limit (${DAILY_LIMIT}) reached. Try again tomorrow.` } }];
// Only uploads that pass the checks below count towards the limit.
const accept = r => { store.runs += 1; return [r]; };
// Text mode: the browser extracted the PDF text itself and sends { fileName, pages: [page1Text, page2Text, ...] }
// (JSON body or multipart field "pages" holding a JSON array). This avoids the upload size limit for image-heavy OMs.
const body = item.json.body || {};
let pages = body.pages;
if (typeof pages === 'string') { try { pages = JSON.parse(pages); } catch (e) { pages = null; } }
if (!bin && Array.isArray(pages)) {
  const MAX_PAGES = 600, MAX_TEXT = 3000000;
  pages = pages.map(p => String(p == null ? '' : p));
  const chars = pages.reduce((n, p) => n + p.length, 0);
  if (!pages.length || pages.length > MAX_PAGES || chars > MAX_TEXT) return [{ json: { ok: false, status: 413, error: `Text upload must have 1-${MAX_PAGES} pages and under 3 million characters.` } }];
  const tname = String(body.fileName || 'upload.pdf').slice(0, 200);
  let scanned = body.ocrPages;
  if (typeof scanned === 'string') { try { scanned = JSON.parse(scanned); } catch (e) { scanned = []; } }
  const ocrPages = (Array.isArray(scanned) ? scanned : []).filter(n => Number.isInteger(n) && n >= 1 && n <= pages.length);
  // Layout tags from the browser: which label and column sit next to each number. One object per page, by line index.
  let layout = body.tags;
  if (typeof layout === 'string') { try { layout = JSON.parse(layout); } catch (e) { layout = null; } }
  const short = v => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, 80);
  const tags = pages.map((_, i) => {
    const page = Array.isArray(layout) && layout[i] && typeof layout[i] === 'object' ? layout[i] : {}, clean = {};
    for (const [line, list] of Object.entries(page).slice(0, 400)) if (/^\d+$/.test(line) && Array.isArray(list)) clean[line] = list.slice(0, 24).filter(t => t && typeof t === 'object').map(t => ({ text: short(t.text), label: short(t.label), ...(t.column ? { column: short(t.column) } : {}) })).filter(t => t.text && t.label);
    return clean;
  });
  return accept({ json: { ok: true, mode: 'text', fileName: tname, sizeBytes: Number(body.sizeBytes) || null, startedAt, text: pages, numpages: pages.length, ocrPages, tags } });
}
if (!bin) return [{ json: { ok: false, status: 400, error: 'No file received. Send the PDF as multipart/form-data in a field named "data", or its page text as a JSON array in "pages".' } }];
const name = bin.fileName || 'upload.pdf';
const isPdf = (bin.mimeType || '').includes('pdf') || /\.pdf$/i.test(name);
const size = Number(bin.fileSize ? String(bin.fileSize).replace(/[^\d.]/g, '') : 0) * (/mb/i.test(String(bin.fileSize)) ? 1e6 : /kb/i.test(String(bin.fileSize)) ? 1e3 : 1);
if (!isPdf) return [{ json: { ok: false, status: 415, error: 'Only PDF files are supported.' } }];
return accept({ json: { ok: true, mode: 'pdf', fileName: name, sizeBytes: size || null, startedAt }, binary: { data: bin } });
