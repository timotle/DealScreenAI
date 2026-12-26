Rebuild the DealScreen AI results experience around a new backend response. Keep the existing upload page look (white, navy, blue) but replace the old dashboard and the old response parsing in src/lib/deal-analysis.ts.

BACKEND
- Endpoint constant in src/lib/deal-analysis.ts: ANALYZE_URL = "https://timotleuw.app.n8n.cloud/webhook/dealscreen-analyze"
- POST multipart/form-data with the PDF in a field named exactly "data". Timeout 180 seconds (use AbortController).
- The response is JSON. On non-200, the body is { ok: false, error: string } — show that error message in a friendly error card with a "Try another file" button. Network failure or timeout gets its own friendly message.
- No placeholder or mock data anywhere.

UPLOAD
- Drag-and-drop or click to select. Accept only .pdf / application/pdf, max 15 MB; show inline validation errors before sending.
- While analyzing show a stepper: "Uploading", "Reading pages", "Extracting metrics with AI", "Verifying evidence", "Building report", advancing on a timer, with elapsed seconds. Disable the button while running.

SUCCESS RESPONSE SHAPE (TypeScript types to add)
type Evidence = { page: number | null; quote: string }
type Metric = { id: string; label: string; value: string; raw?: number | string | null; sourceType: "Explicit" | "Calculated" | "Missing"; status: "Verified" | "Not Found" | "Unpriced"; period?: string; evidence: Evidence[]; note?: string }
type Finding = { title: string; severity: "High" | "Medium" | "Low"; explanation: string; evidence: Evidence[] }
type Report = {
  ok: true; schemaVersion: string;
  property: { name: string; location: string; assetType: string; units: string; yearBuilt: string; askingPrice: string };
  coreMetrics: Metric[];          // always exactly 6: NOI, Cap rate, IRR, DSCR, Occupancy, Price per unit
  otherFacts: Metric[];
  executiveSummary: string; investmentThesis: string;
  recommendation: "Buy" | "Consider" | "Pass"; recommendationRationale: string;
  risks: Finding[]; opportunities: Finding[]; diligenceQuestions: string[];
  missingInformation: { metric: string; status: string; reason?: string }[];
  validation: { acceptedFields: number; rejectedFields: number; rejected: { field: string; value: unknown; line: number; reason: string }[]; textTruncated: boolean };
  meta: { fileName: string; pageCount: number; model: string; processedAt: string; durationMs: number; inputTokens: number | null; outputTokens: number | null };
}

DASHBOARD (tabs)
1. Overview: property header (name, location, asset type, units, year built, asking price), recommendation badge (Buy green / Consider amber / Pass red) with rationale, the 6 core metric cards ALWAYS shown. Each card: value, a source badge (Explicit / Calculated / Missing), period label, and "p. N" citation chips. Missing values show the value text exactly as returned ("Not Found" or "Unpriced") in muted style with the note underneath. Never hide a core metric.
2. Financials: table of coreMetrics + otherFacts with columns Metric, Value, Source, Period, Page, Evidence quote.
3. Summary & thesis: executive summary, investment thesis, opportunities list.
4. Risks: risk cards sorted High→Low with severity color, explanation, quote and page; filter chips All/High/Medium/Low. Below: diligence questions as a checklist.
5. Evidence: every metric/fact/risk with its quote and page, plus a "Verification" panel showing acceptedFields, rejectedFields and the rejected list ("AI values removed because they were not found in the document").
Clicking a page chip anywhere opens the Evidence tab and highlights that row.

EXPORT
- "Download PDF report" button using jsPDF + jspdf-autotable (client side): title page with property header, recommendation and the 6 core metrics; then summary, thesis, risks, opportunities, diligence questions, missing information and an evidence table with page numbers; footer with file name, model, processed date and "Explicit = printed in OM, Calculated = derived from verified OM values, Missing = not in OM".
- "Download JSON" button that saves the raw report.
- "Analyze another deal" resets to upload.

Footer note on every results page: "Figures are extracted from the uploaded OM and verified against the cited page text. Always confirm against source documents."
Make it responsive down to 390px wide.
