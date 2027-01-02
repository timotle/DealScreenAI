# DealScreen AI

Upload a commercial real estate **offering memorandum (OM)** as a PDF and get an evidence-backed screening report in about 10 to 15 seconds. The report has six core metrics, risks, opportunities and diligence questions, and every number links to the OM page it came from.

Built for the **CBRE AI Fellowship (Project Destined)** hackathon on the required stack: **Lovable** (frontend), **n8n** (backend workflow) and the **OpenAI API** (analysis).

| | |
|---|---|
| Live app | https://offering-oracle-scout.lovable.app |
| App code | [timotle/offering-oracle-scout](https://github.com/timotle/offering-oracle-scout) (React + TypeScript; this repo holds the workflows, number checks and docs) |
| Accuracy | 95% of the numbers shown were right and 85% of the available numbers were found, on 87 real memos. See [Accuracy on real memos](#accuracy-on-real-memos) |
| Slides | [Google Slides deck](https://docs.google.com/presentation/d/1eaoMWmBzbuSt5mxno-EvatY5eoqNN-QoWgAlQNczXnI/edit?usp=sharing) (PowerPoint copy: [`docs/DealScreen-AI-slides.pptx`](docs/DealScreen-AI-slides.pptx)) |
| Demo video | [`docs/dealscreen-demo-only.mp4`](docs/dealscreen-demo-only.mp4) (3:10, silent with captions) |
| Full video (slides + demo) | [`docs/dealscreen-demo-full.mp4`](docs/dealscreen-demo-full.mp4) (4:33) |
| Feature walkthrough | Slides that cover every screen: [`docs/walkthrough/DealScreen-AI-feature-walkthrough.pptx`](docs/walkthrough/DealScreen-AI-feature-walkthrough.pptx) |

> [!NOTE]
> **The live app runs these n8n workflows on a small server on Vercel** (see [Running without n8n](#running-without-n8n)). The workflow files also import into n8n unchanged. The built-in sample report, saved comparisons and the Underwriting tab need no server.
>
> To run DealScreen yourself, create your own accounts (n8n, OpenAI and Lovable), import the workflow from this repo, and point the app at your own webhook. See [Run your own copy](#run-your-own-copy).

![Core metrics with page citations](docs/img/app/core_metrics.jpg)

## What it does

- **Six core metrics:** NOI, cap rate, IRR, DSCR, occupancy and price per unit. Each is tagged **Explicit** (printed in the OM), **Calculated** (computed in code from verified OM values) or **Missing**.
- **Honest gaps:** when the OM doesn't contain a value, the report says **Not Found**, **Unpriced**, or **External Reference** (the OM says the value is in the data room). It never guesses.
- **Confidence:** each verified value is High, Medium or Low, with the reason when it isn't High (for example, the page was read with OCR, or the OM prints two different figures).
- **Cross-checks:** code recalculates the stated cap rate, DSCR, price per unit and IRR from the OM's own numbers, checks that income less expenses equals NOI, and flags a fact printed two different ways. Each check is Pass, Review or Conflict, with its pages.
- **Property facts:** name, location, asset type, units, year built, asking price, pro forma NOI, average rent, parking, retail area and rent growth.
- **Risks and opportunities**, ranked High, Medium or Low, each with a supporting quote and page.
- **Executive summary**, investment thesis and diligence questions for the broker.
- **Buy, Consider or Pass:** decided by [fixed rules](docs/accuracy.md#verdict-rules) on the verified numbers, not by the AI. The report says which number decided it. It is a screening default, not investment advice.
- **Underwriting tab:** change the price, loan and growth assumptions and see levered and unlevered IRR, equity multiple, cash-on-cash, DSCR and debt yield, three scenarios, two sensitivity tables, and the highest price that reaches a target IRR. All of it is plain arithmetic in the browser, with no AI. Every assumption says whether it came from the OM, a default or you. Downloads as CSV.
- **Cited page view:** "Show in PDF" opens the page behind a quote with the line highlighted.
- **Sample report:** a fictional OM that opens without the backend.
- **Evidence tab:** click any page button on a metric to jump to its highlighted quote. Search the evidence by keyword and filter by type (core metric, fact, risk or opportunity). Export the report to **PDF** or **JSON**.
- **Large and scanned PDFs:** the browser reads the PDF text itself (pdf.js), so only text is uploaded and OMs up to 100 MB work. Pages with no text layer are read with OCR (tesseract.js) in the browser. While you wait, the memo's first pages are shown and ticked off as they are read.
- **Ask the OM:** follow-up questions answered only from the memorandum. Code checks every quote against its line and flags numbers the quotes don't support. Each answer is labelled Verified, Partly verified, Not in OM or Unverified.
- **Compare deals:** up to 6 analyzed OMs side by side, with the best verified value in each row marked. Kept in the browser. Re-analyzing the same OM replaces its older copy. Downloads as CSV for Excel.
- **Team pipeline:** create or join a shared board with a team code, and the app confirms when it is set up. Save report summaries to it, move deals through New, Screening, Diligence, Offer and Passed, and add notes (up to 100 per deal). An open board picks up teammates' changes by itself within about 20 seconds. The same deal can only be saved once per team (checked in the app and in the n8n workflow), and switching team codes opens a different board.

## How it works

![Architecture](docs/img/architecture.png)

1. The **Lovable app** (React + TypeScript) reads the PDF text in the browser (OCR for scanned pages) and sends the page text to the workflow's webhook, with the label and column each number sits under on the page. The live app runs the workflow on a small Vercel server. With your own n8n, a file the browser can't read is uploaded as a PDF instead (up to 15 MB).
2. The **n8n workflow** splits the text into numbered lines tagged with page numbers (`[L12 p3]`).
3. **OpenAI** (Responses API, strict JSON schema) returns each value together with the line it came from.
4. A **Code node validates every value**. A number is accepted only if it is printed on its cited line with the right kind ($, %, x or a count), next to a label that fits the field, and in the right period column (trailing or pro forma). Changes, targets, market averages and per-unit figures are rejected. Cap rate, DSCR, price per unit and IRR are calculated in code from verified inputs only, and occupancy can be counted from a complete rent roll.
5. The same code **cross-checks the OM against itself** and lists any number in the written summary that the OM doesn't support. Fixed rules then set Buy, Consider or Pass.
6. The validated report goes back to the app as JSON.

**Key design choice: the model extracts and cites, and code verifies.** The AI never gets the last word on a number.

![n8n workflow](docs/img/n8n_canvas.png)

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
| Validate and build report | The trust layer: evidence checks, calculated metrics, confidence, cross-checks, missing-information labels, the Buy, Consider or Pass rules |
| Respond | JSON with the right HTTP status |

### Ask the OM workflow

![Ask the OM n8n workflow](docs/img/n8n_chat_canvas.png)

## Repository layout

```
n8n/dealscreen-analyze.workflow.json   Main analysis workflow (no credentials inside)
n8n/dealscreen-chat.workflow.json      Ask the OM workflow
n8n/dealscreen-pipeline.workflow.json  Team pipeline workflow
n8n/code/                              Source of the Code nodes; assemble.mjs and assemble-extras.mjs rebuild the workflow JSON. numbers.js and scope.js are shared by the analysis and the chat
n8n/eval/                              Verification benchmark: 22 fictional OMs with correct answers and wrong ones (node n8n/eval/run.mjs)
n8n/test/run.mjs                       Offline tests for the Code nodes (node n8n/test/run.mjs)
server/                                Runs the workflows without n8n, on Vercel or your computer (node server/test/run.mjs)
n8n/test/sync.mjs                      Checks the workflow JSON still matches n8n/code/ (runs in CI)
lovable/lovable-prompt.md              Prompt that builds the frontend in a new Lovable project
lovable/lovable-prompt-large-pdf.md    Follow-up prompt: read PDF text in the browser so 20+ MB OMs work
samples/                               Four synthetic OMs (twin-mills has two properties) + ground-truth JSON for the first two
docs/accuracy.md                       Accuracy on real memos: scores, every change made and the verdict rules
docs/                                  Demo videos, slides (.pptx), screenshots, architecture diagram
docs/walkthrough/                      Feature walkthrough video and slides
.agent-swarm/                          Notes from the December 2026 upgrade: roadmap, decisions, bugs, reviews, report
.github/workflows/ci.yml               CI: workflow JSON, sync check and Code node tests
```

## Run your own copy

You need your own accounts. The live app is tied to the author's accounts.

1. **OpenAI:** create an API key at https://platform.openai.com/api-keys. Setting a monthly budget on the project is a good idea.
2. **n8n:** create an n8n account (Cloud or self-hosted).
   - Import the three workflow files in `n8n/` (Workflows > Import from file).
   - In the **OpenAI analysis** node (and **OpenAI answer** in the chat workflow), create or pick an **OpenAI** credential with your key.
   - **Publish** (activate) each workflow, then copy the production webhook URLs. They end in `/webhook/dealscreen-analyze`, `/webhook/dealscreen-chat` and `/webhook/dealscreen-pipeline`.
   - The model is set in `n8n/code/prepare.js` (`MODEL`). Change it there or in the Prepare excerpts node if your account uses a different model.
3. **Lovable:** create a Lovable account and a new project.
   - Paste the prompt from `lovable/lovable-prompt.md`.
   - **Replace the `ANALYZE_URL` in the prompt with your own webhook URL** before you send it.
   - The roadmap features (browser PDF reading, OCR, chat, compare, pipeline) live in the app code: set `VITE_N8N_BASE_URL` to your n8n address (see `.env.example` in the app repo).
   - Publish the project.
4. Test with `samples/cedar-junction.pdf` and `samples/stonegate-commons.pdf`, and compare the results with `samples/synthetic-ground-truth.json`.

To change the workflow logic, edit the files in `n8n/code/`, run `node n8n/code/assemble.mjs` and `node n8n/code/assemble-extras.mjs` to regenerate the workflow JSON, and import it into n8n again. Changes in this repo don't reach a running n8n on their own. When you change the prompt, raise `PROMPT_VERSION` in `prepare.js`; it is stored in every report.

### Running without n8n

`server/` runs the same three workflow files without an n8n account. It reads `n8n/*.workflow.json` and answers at the same `/webhook/...` addresses, so the app only needs a new base address (`VITE_N8N_BASE_URL`).

- **On Vercel:** import this repository, connect an Upstash Redis store, add `OPENAI_API_KEY` as an environment variable, and redeploy. The store keeps the daily limits and the team pipeline. Without it the service refuses to run, so the limits always hold.
- **On your computer:** `OPENAI_API_KEY=... node server/local.mjs` (Node 22 or newer), then use `http://localhost:5678`.

Open `/webhook/status` to see whether the storage and the key work. That check is free.

It takes the page text the app sends, not PDF files.

### API

```
POST https://<your-n8n>/webhook/dealscreen-analyze
Content-Type: multipart/form-data   (field "data" = the PDF)
  or
Content-Type: application/json      { "fileName": "om.pdf", "pages": ["page 1 text", "page 2 text", ...] }
```

The app also sends an optional `tags` list with the label and column of each number on the page. Without it the analysis still works, but it finds fewer numbers on memos that print labels apart from their numbers.

Ask the OM: `POST /webhook/dealscreen-chat` with `{ "question": "...", "pages": [...], "fileName": "om.pdf", "history": [...] }`.
Team pipeline: `POST /webhook/dealscreen-pipeline` with `{ "action": "list" | "save" | "update" | "delete", "teamCode": "...", ... }`.

On success the analysis response is `200` with the report JSON (`schemaVersion: "dealscreen-ai.v3"`). On error it is `{ ok: false, error }` with one of these statuses: 400 (no file), 413 (text too large), 415 (not a PDF), 422 (unreadable or scanned PDF), 429 (daily cap or OpenAI quota) or 502 (AI error).

## Accuracy on real memos

DealScreen was scored on 87 public offering memorandums from several brokerages. Each set was new to the code and counted only the first time it was scored.

| | Before the changes (20 memos) | After (87 memos) |
|---|---|---|
| **Shown and right:** numbers in the report that match the memo | 42 of 44 (95%) | 241 of 255 (95%) |
| **Found:** numbers available in the memo that the report shows correctly | 42 of 63 (67%) | 241 of 282 (85%) |

- The answer key was written by Claude (an AI) reading each memo before seeing the report. No person has checked it.
- The "before" memos came from one brokerage, so the two columns are not the same memos.
- The code was improved between sets. The newest set (23 memos) scored 60 of 63 shown (95%) and 60 of 68 found (88%).

[`docs/accuracy.md`](docs/accuracy.md) has the score for each set, every change and the reason for it, and the verdict rules. The memos and their text are not in this repository.

## First checks (December 2026)

| OM | Pages | Result |
|---|---|---|
| Cedar Junction (synthetic, unpriced) | 4 | 6/6 core metrics correct. NOI $2,500,000 (p.3), occupancy 94% (p.2), cap rate and price/unit Unpriced, IRR Not Found, DSCR External Reference (p.4) |
| Stonegate Commons (synthetic, priced) | 3 | 6/6 correct. NOI $1,170,000, cap rate 6.5%, IRR 11% (from 4 cash flows), DSCR 1.5x, occupancy 97.5%, price/unit $187,500 |
| Real 54-page kickoff-kit OM (confidential, not in this repo) | 54 | 13/13 checked facts match the verified data sheet. 7 of 9 register risks found. Correctly reported as unpriced and debt-free, with page citations |

These three were run on December 9 and 10, 2026, with the first version of the verification code. The scores above are newer.

Timing: in the n8n logs, analysis runs take 5 to 14 seconds (median about 10.5 s, measured on 24 production runs). End to end in the live app, from clicking Analyze Deal to the finished report, Cedar Junction took about 12 seconds. A Cedar Junction run used about 1.6k input and 1.2k output tokens.

### Verification benchmark

`node n8n/eval/run.mjs` feeds the verification code scripted answers for 22 fictional OMs: the correct values, and plausible mistakes such as the wrong year, a market average, or a per-unit figure. It measures the checking code only. It says nothing about how often the AI model itself is right, and no AI is called.

The fairest score is the first run on OMs written by someone who had not seen the code, before anything was fixed:

| Unseen set | Version | Correct answers kept | Wrong answers caught |
|---|---|---|---|
| 1 (6 OMs) | Before | 79 of 86 | 10 of 60 |
| | Stricter version, first try | 73 of 86 | 48 of 60 |
| 2 (6 OMs) | Before | 73 of 77 | 8 of 60 |
| | Stricter version, first try | 68 of 77 | 45 of 60 |
| 3 (6 OMs) | Before | 67 of 73 | 5 of 60 |
| | Stricter version, first try | 67 of 73 | 44 of 60 |

Each set was then used to improve the rules, so today's score on all 22 (all 288 kept, all 222 caught) only guards against regressions. Expect a lower score on a new OM layout. Known misses go in `n8n/eval/known-gaps.json`.

`n8n/eval/review-cases/` holds 101 short cases from code review, mostly offerings that sell several properties at once (`node n8n/eval/run.mjs --cases n8n/eval/review-cases`). A figure for one property is never shown as the figure for the whole deal: without a printed portfolio total, the report says "By property" and cites each one. The chat checks the same thing: `n8n/eval/chat-cases.json` holds questions with correct and wrong scripted answers.

## Tests and CI

Every pull request and every push to `main` runs GitHub Actions in both repositories. No test calls the real n8n or OpenAI, so CI needs no secrets.

- **This repo:** the workflow JSON files must parse, their Code nodes must match `n8n/code/` (`node n8n/test/sync.mjs`), the Code node tests must pass (`node n8n/test/run.mjs`), and the verification benchmark may only miss its known gaps (`node n8n/eval/run.mjs`).
- **[App repo](https://github.com/timotle/offering-oracle-scout):** unit tests, integration tests against an in-memory fake of the three webhooks, and Playwright end-to-end tests in Chromium (upload to report, citations, the cited PDF page, underwriting, evidence search, Ask the OM, compare, team pipeline), then coverage, type check, build and lint.

## Limits and guardrails

- **File size:** up to 100 MB, because only the text is uploaded. A file the browser can't read falls back to a direct upload, capped at 15 MB, which works with n8n but not with the live Vercel server.
- **Scanned PDFs:** OCR runs in the browser, up to 40 image-only pages, a few seconds per page. OCR text can contain errors, and the report flags which pages were read this way.
- **Team pipeline storage** uses n8n workflow static data (Upstash Redis on the live server), and a shared team code is the only access control. It fits a demo or a small team. Use a real database with sign-in before storing sensitive deals.
- **Long OMs:** text beyond about 60,000 characters is trimmed to the most relevant lines, and the report flags this.
- **Cost controls:** 60k-character input cap and 6k output tokens per analysis; daily caps of 50 analyses and 150 Ask the OM questions.
- **Security:** the OpenAI key lives only on the server (or in your n8n credentials) and never in the frontend. Requests use `store: false`. The webhooks are public, so anyone who finds them could use up the daily caps; set a monthly budget on the OpenAI project.
- **Underwriting** is a screening model: yearly cash flows, one loan, no taxes or refinancing. It isn't a forecast or investment advice.
- **Accuracy:** risk lists can vary slightly between runs. Numbers are always checked against their cited lines, but the check can still accept a wrong one or drop a right one, so confirm against the OM.

## What's next

- Sign-in and a database for the team pipeline
- Have a person check the accuracy answer key, and keep scoring new memos

## Screenshots

| | |
|---|---|
| ![Upload](docs/img/app/upload.jpg) | ![Core metrics](docs/img/app/core_metrics.jpg) |
| ![Evidence highlight](docs/img/app/evidence_highlight.jpg) | ![Evidence search](docs/img/app/evidence_search.jpg) |
| ![Financials](docs/img/app/financials.jpg) | ![Risks](docs/img/app/risks.jpg) |
| ![Calculated metrics](docs/img/app/calculated_metrics.jpg) | ![Ask the OM](docs/img/app/ask_the_om.jpg) |
| ![Compare deals](docs/img/app/compare_deals.jpg) | ![Pipeline set up](docs/img/app/pipeline_set_up.jpg) |
| ![Team pipeline](docs/img/app/team_pipeline.jpg) | ![No duplicates](docs/img/app/no_duplicates.jpg) |
| ![Cross-checks](docs/img/app/cross_checks.jpg) | ![Cited page in the PDF](docs/img/app/cited_page.jpg) |
| ![Underwriting](docs/img/app/underwriting.jpg) | |
| ![n8n execution](docs/img/n8n_execution.jpg) | ![Validation code node](docs/img/n8n_code_node.jpg) |

The sample OMs are fictional and were created for testing. The real offering memorandum used for validation is confidential and isn't included in this repository.
