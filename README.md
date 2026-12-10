# DealScreen AI

Upload a commercial real estate **offering memorandum (OM)** as a PDF and get an evidence-backed screening report in about 10 to 15 seconds. The report has six core metrics, risks, opportunities and diligence questions, and every number links to the OM page it came from.

Built for the **CBRE AI Fellowship (Project Destined)** hackathon on the required stack: **Lovable** (frontend), **n8n** (backend workflow) and the **OpenAI API** (analysis).

| | |
|---|---|
| Live app | https://offering-oracle-scout.lovable.app |
| Slides | [Google Slides deck](https://docs.google.com/presentation/d/1eaoMWmBzbuSt5mxno-EvatY5eoqNN-QoWgAlQNczXnI/edit?usp=sharing) (PowerPoint copy: [`docs/DealScreen-AI-slides.pptx`](docs/DealScreen-AI-slides.pptx)) |
| Demo video | [`docs/dealscreen-demo-only.mp4`](docs/dealscreen-demo-only.mp4) (3:21, silent with captions) |
| Full video (slides + demo) | [`docs/dealscreen-demo-full.mp4`](docs/dealscreen-demo-full.mp4) (5:03) |
| Feature walkthrough | [`docs/walkthrough/dealscreen-feature-walkthrough.mp4`](docs/walkthrough/dealscreen-feature-walkthrough.mp4) (3:44, captioned) and slides [`docs/walkthrough/DealScreen-AI-feature-walkthrough.pptx`](docs/walkthrough/DealScreen-AI-feature-walkthrough.pptx) |

> [!WARNING]
> **The live app will stop working when the n8n Cloud trial ends (around December 22, 2026).** The Lovable app sends every analysis to an n8n webhook on a trial account. After the trial expires, that webhook goes offline and every upload fails.
>
> To run DealScreen yourself, create your own accounts (n8n, OpenAI and Lovable), import the workflow from this repo, and point the app at your own webhook. See [Run your own copy](#run-your-own-copy).

![Core metrics with page citations](docs/img/app/core_metrics.jpg)

## What it does

- **Six core metrics:** NOI, cap rate, IRR, DSCR, occupancy and price per unit. Each is tagged **Explicit** (printed in the OM), **Calculated** (computed in code from verified OM values) or **Missing**.
- **Deal snapshot:** under the executive summary, an occupancy donut and bars for cap rate, DSCR (with the 1.25x lender minimum marked) and IRR. Only verified values are drawn.
- **Honest gaps:** when the OM doesn't contain a value, the report says **Not Found**, **Unpriced**, or **External Reference** (the OM says the value is in the data room). It never guesses.
- **Property facts:** name, location, asset type, units, year built, asking price, pro forma NOI, average rent, parking, retail area and rent growth.
- **Risks and opportunities**, ranked High, Medium or Low, each with a supporting quote and page.
- **Executive summary**, investment thesis, a Buy, Consider or Pass recommendation, and diligence questions for the broker.
- **Evidence tab:** click any page button on a metric to jump to its highlighted quote. Search the evidence by keyword and filter by type (core metric, fact, risk or opportunity). Export the report to **PDF** or **JSON**.
- **Large and scanned PDFs:** the browser reads the PDF text itself (pdf.js), so only text is uploaded and OMs up to 100 MB work. Pages with no text layer are read with OCR (tesseract.js) in the browser.
- **Ask the OM:** follow-up questions answered only from the memorandum. Code checks every quote against its line and flags numbers the quotes don't support. Each answer is labelled Verified, Partly verified, Not in OM or Unverified.
- **Compare deals:** up to 6 analyzed OMs side by side, with the best verified value in each row marked. Kept in the browser. Re-analyzing the same OM replaces its older copy.
- **Team pipeline:** create or join a shared board with a team code, and the app confirms when it is set up. Save report summaries to it, move deals through New, Screening, Diligence, Offer and Passed, and add notes. The same deal can only be saved once per team, and switching team codes opens a different board.

## How it works

![Architecture](docs/img/architecture.png)

1. The **Lovable app** (React + TypeScript) reads the PDF text in the browser (OCR for scanned pages) and sends the page text to an n8n webhook. If the browser can't read the file, it uploads the PDF itself (up to 15 MB).
2. The **n8n workflow** splits the text into numbered lines tagged with page numbers (`[L12 p3]`).
3. **OpenAI** (Responses API, strict JSON schema) returns each value together with the line it came from.
4. A **Code node validates every value**. A number is accepted only if it is printed on its cited line. Cap rate, DSCR, price per unit and IRR are calculated in code from verified inputs only.
5. The validated report goes back to the app as JSON.

**Key design choice: the model extracts and cites, and code verifies.** The AI never gets the last word on a number.

![n8n workflow](docs/img/n8n_canvas.jpg)

### n8n workflow nodes

| Node | Purpose |
|---|---|
| Upload PDF (Webhook) | `POST /webhook/dealscreen-analyze`, PDF in multipart field `data` |
| Check upload | PDF only, daily run cap (50/day). Also accepts browser-extracted text as JSON `{ fileName, pages: [...] }` |
| Upload OK? / PDF upload? | Route errors to Respond, and route text uploads past PDF extraction |
| Extract PDF text | One text block per page (unreadable PDF returns 422) |
| Prepare excerpts | Numbered lines, 60,000-character cap (about 15k tokens), builds the OpenAI request |
| Text OK? | Stops if the PDF has no usable text (scanned PDFs) |
| OpenAI analysis | `POST /v1/responses`, `store: false`, max 6,000 output tokens (quota error returns 429, other AI errors 502) |
| Validate and build report | The trust layer: evidence checks, calculated metrics, missing-information labels |
| Respond | JSON with the right HTTP status |

## Repository layout

```
n8n/dealscreen-analyze.workflow.json   Main analysis workflow (no credentials inside)
n8n/dealscreen-chat.workflow.json      Ask the OM workflow
n8n/dealscreen-pipeline.workflow.json  Team pipeline workflow
n8n/code/                              Source of the Code nodes; assemble.mjs and assemble-extras.mjs rebuild the workflow JSON
n8n/test/run.mjs                       Offline tests for the Code nodes (node n8n/test/run.mjs)
n8n/test/sync.mjs                      Checks the workflow JSON still matches n8n/code/ (runs in CI)
lovable/lovable-prompt.md              Prompt that builds the frontend in a new Lovable project
lovable/lovable-prompt-large-pdf.md    Follow-up prompt: read PDF text in the browser so 20+ MB OMs work
samples/                               Two synthetic OMs + ground-truth JSON for testing
docs/                                  Demo videos, slides (.pptx), screenshots, architecture diagram
docs/walkthrough/                      Feature walkthrough video and slides
.github/workflows/ci.yml               CI: workflow JSON, sync check and Code node tests
```

## Run your own copy

You need your own accounts. The live app is tied to the author's trial accounts.

1. **OpenAI:** create an API key at https://platform.openai.com/api-keys. Setting a monthly budget on the project is a good idea.
2. **n8n:** create an n8n account (Cloud or self-hosted).
   - Import the three workflow files in `n8n/` (Workflows > Import from file).
   - In the **OpenAI analysis** node (and **OpenAI answer** in the chat workflow), create or pick an **OpenAI** credential with your key.
   - **Publish** (activate) each workflow, then copy the production webhook URLs. They end in `/webhook/dealscreen-analyze`, `/webhook/dealscreen-chat` and `/webhook/dealscreen-pipeline`.
   - The model is set in `n8n/code/prepare.js` (`MODEL`). Change it there or in the Prepare excerpts node if your account uses a different model.
3. **Lovable:** create a Lovable account and a new project.
   - Paste the prompt from `lovable/lovable-prompt.md`.
   - **Replace the `ANALYZE_URL` in the prompt with your own webhook URL** before you send it.
   - The roadmap features (browser PDF reading, OCR, chat, compare, pipeline) live in the app code: set `ANALYZE_URL` in `src/lib/deal-analysis.ts` and `CHAT_URL` / `PIPELINE_URL` in `src/lib/roadmap.ts` to your own webhooks.
   - Publish the project.
4. Test with `samples/cedar-junction.pdf` and `samples/stonegate-commons.pdf`, and compare the results with `samples/synthetic-ground-truth.json`.

To change the workflow logic, edit the files in `n8n/code/` and run `node n8n/code/assemble.mjs` to regenerate the workflow JSON.

### API

```
POST https://<your-n8n>/webhook/dealscreen-analyze
Content-Type: multipart/form-data   (field "data" = the PDF)
  or
Content-Type: application/json      { "fileName": "om.pdf", "pages": ["page 1 text", "page 2 text", ...] }
```

Ask the OM: `POST /webhook/dealscreen-chat` with `{ "question": "...", "pages": [...], "fileName": "om.pdf", "history": [...] }`.
Team pipeline: `POST /webhook/dealscreen-pipeline` with `{ "action": "list" | "save" | "update" | "delete", "teamCode": "...", ... }`.

On success the analysis response is `200` with the report JSON (`schemaVersion: "dealscreen-ai.v2"`). On error it is `{ ok: false, error }` with one of these statuses: 400 (no file), 413 (text too large), 415 (not a PDF), 422 (unreadable or scanned PDF), 429 (daily cap or OpenAI quota) or 502 (AI error).

## Test results

| OM | Pages | Result |
|---|---|---|
| Cedar Junction (synthetic, unpriced) | 4 | 6/6 core metrics correct. NOI $2,500,000 (p.3), occupancy 94% (p.2), cap rate and price/unit Unpriced, IRR Not Found, DSCR External Reference (p.4) |
| Stonegate Commons (synthetic, priced) | 3 | 6/6 correct. NOI $1,170,000, cap rate 6.5%, IRR 11% (from 4 cash flows), DSCR 1.5x, occupancy 97.5%, price/unit $187,500 |
| Real 54-page kickoff-kit OM (confidential, not in this repo) | 54 | 13/13 checked facts match the verified data sheet. 7 of 9 register risks found. Correctly reported as unpriced and debt-free, with page citations |

Timing: in the n8n logs, analysis runs take 5 to 14 seconds (median about 10.5 s, measured on 24 production runs). End to end in the live app, from clicking Analyze Deal to the finished report, Cedar Junction took about 12 seconds. A Cedar Junction run used about 1.6k input and 1.2k output tokens.

## Tests and CI

Every pull request and every push to `main` runs GitHub Actions in both repositories. No test calls the real n8n or OpenAI, so CI needs no secrets.

- **This repo:** the workflow JSON files must parse, their Code nodes must match `n8n/code/` (`node n8n/test/sync.mjs`), and the Code node tests must pass (`node n8n/test/run.mjs`).
- **App repo:** unit tests, integration tests against an in-memory fake of the three webhooks, and Playwright end-to-end tests in Chromium (upload to report, citations, evidence search, Ask the OM, compare, team pipeline), then coverage, type check, build and lint.

## Limits and guardrails

- **File size:** up to 100 MB, because only the text is uploaded. A file the browser can't read falls back to a direct upload, capped at 15 MB.
- **Scanned PDFs:** OCR runs in the browser, up to 40 image-only pages, a few seconds per page. OCR text can contain errors, and the report flags which pages were read this way.
- **Team pipeline storage** uses n8n workflow static data, and a shared team code is the only access control. It fits a demo or a small team. Use a real database with sign-in before storing sensitive deals.
- **Long OMs:** text beyond about 60,000 characters is trimmed to the most relevant lines, and the report flags this.
- **Cost controls:** 60k-character input cap and 6k output tokens per analysis; daily caps of 50 analyses and 150 Ask the OM questions.
- **Security:** the OpenAI key lives only in n8n credentials and never in the frontend. Requests use `store: false`. The webhooks are public, so anyone who finds them could use up the daily caps; set a monthly budget on the OpenAI project.
- **Accuracy:** risk lists can vary slightly between runs. Numbers are always checked against their cited lines.

## What's next

- Sign-in and a database for the team pipeline
- Export a comparison of several deals to Excel
- Show the cited PDF page next to each quote

## Screenshots

| | |
|---|---|
| ![Upload](docs/img/app/upload.jpg) | ![Core metrics](docs/img/app/core_metrics.jpg) |
| ![Evidence highlight](docs/img/app/evidence_highlight.jpg) | ![Evidence search](docs/img/app/evidence_search.jpg) |
| ![Financials](docs/img/app/financials.jpg) | ![Risks](docs/img/app/risks.jpg) |
| ![Calculated metrics](docs/img/app/calculated_metrics.jpg) | ![Ask the OM](docs/img/app/ask_the_om.jpg) |
| ![Compare deals](docs/img/app/compare_deals.jpg) | ![Pipeline set up](docs/img/app/pipeline_set_up.jpg) |
| ![Team pipeline](docs/img/app/team_pipeline.jpg) | ![No duplicates](docs/img/app/no_duplicates.jpg) |
| ![n8n execution](docs/img/n8n_execution.jpg) | ![Validation code node](docs/img/n8n_code_node.jpg) |

The two sample OMs are fictional and were created for testing. The real offering memorandum used for validation is confidential and isn't included in this repository.
