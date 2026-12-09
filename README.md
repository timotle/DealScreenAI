# DealScreen AI

Upload a commercial real estate **offering memorandum (OM)** as a PDF and get an evidence-backed screening report in about 10 seconds. The report has six core metrics, risks, opportunities and diligence questions, and every number links to the OM page it came from.

Built for the **CBRE AI Fellowship (Project Destined)** hackathon on the required stack: **Lovable** (frontend), **n8n** (backend workflow) and the **OpenAI API** (analysis).

| | |
|---|---|
| Live app | https://offering-oracle-scout.lovable.app |
| Slides | [Google Slides deck](https://docs.google.com/presentation/d/1eaoMWmBzbuSt5mxno-EvatY5eoqNN-QoWgAlQNczXnI/edit?usp=sharing) (PowerPoint copy: [`docs/DealScreen-AI-slides.pptx`](docs/DealScreen-AI-slides.pptx)) |
| Demo video | [`docs/dealscreen-demo-only.mp4`](docs/dealscreen-demo-only.mp4) (3:00, silent with captions) |
| Full video (slides + demo) | [`docs/dealscreen-demo-full.mp4`](docs/dealscreen-demo-full.mp4) (5:00) |

> [!WARNING]
> **The live app will stop working when the n8n Cloud trial ends (around December 22, 2026).** The Lovable app sends every analysis to an n8n webhook on a trial account. After the trial expires, that webhook goes offline and every upload fails.
>
> To run DealScreen yourself, create your own accounts (n8n, OpenAI and Lovable), import the workflow from this repo, and point the app at your own webhook. See [Run your own copy](#run-your-own-copy).

![Core metrics with page citations](docs/img/05_metrics.jpg)

## What it does

- **Six core metrics:** NOI, cap rate, IRR, DSCR, occupancy and price per unit. Each is tagged **Explicit** (printed in the OM), **Calculated** (computed in code from verified OM values) or **Missing**.
- **Honest gaps:** when the OM doesn't contain a value, the report says **Not Found**, **Unpriced**, or **External Reference** (the OM says the value is in the data room). It never guesses.
- **Property facts:** name, location, asset type, units, year built, asking price, pro forma NOI, average rent, parking, retail area and rent growth.
- **Risks and opportunities**, ranked High, Medium or Low, each with a supporting quote and page.
- **Executive summary**, investment thesis, a Buy, Consider or Pass recommendation, and diligence questions for the broker.
- **Evidence tab**, plus export to **PDF** or **JSON**.

## How it works

![Architecture](docs/img/architecture.png)

1. The **Lovable app** (React + TypeScript) uploads the PDF to an n8n webhook.
2. The **n8n workflow** extracts the text page by page and splits it into numbered lines tagged with page numbers (`[L12 p3]`).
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
n8n/dealscreen-analyze.workflow.json   Importable n8n workflow (no credentials inside)
n8n/code/                              Source of the Code nodes + assemble.mjs, which rebuilds the workflow JSON
lovable/lovable-prompt.md              Prompt that builds the frontend in a new Lovable project
lovable/lovable-prompt-large-pdf.md    Follow-up prompt: read PDF text in the browser so 20+ MB OMs work
samples/                               Two synthetic OMs + ground-truth JSON for testing
docs/                                  Demo videos, slides (.pptx), screenshots, architecture diagram
```

## Run your own copy

You need your own accounts. The live app is tied to the author's trial accounts.

1. **OpenAI:** create an API key at https://platform.openai.com/api-keys. Setting a monthly budget on the project is a good idea.
2. **n8n:** create an n8n account (Cloud or self-hosted).
   - Import `n8n/dealscreen-analyze.workflow.json` (Workflows > Import from file).
   - Open the **OpenAI analysis** node and create an **OpenAI** credential with your key.
   - **Publish** (activate) the workflow, then copy the production webhook URL. It ends in `/webhook/dealscreen-analyze`.
   - The model is set in `n8n/code/prepare.js` (`MODEL`). Change it there or in the Prepare excerpts node if your account uses a different model.
3. **Lovable:** create a Lovable account and a new project.
   - Paste the prompt from `lovable/lovable-prompt.md`.
   - **Replace the `ANALYZE_URL` in the prompt with your own webhook URL** before you send it.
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

On success the response is `200` with the report JSON (`schemaVersion: "dealscreen-ai.v2"`). On error it is `{ ok: false, error }` with one of these statuses: 400 (no file), 413 (text too large), 415 (not a PDF), 422 (unreadable or scanned PDF), 429 (daily cap or OpenAI quota) or 502 (AI error).

## Test results

| OM | Pages | Result |
|---|---|---|
| Cedar Junction (synthetic, unpriced) | 4 | 6/6 core metrics correct. NOI $2,500,000 (p.3), occupancy 94% (p.2), cap rate and price/unit Unpriced, IRR Not Found, DSCR External Reference (p.4) |
| Stonegate Commons (synthetic, priced) | 3 | 6/6 correct. NOI $1,170,000, cap rate 6.5%, IRR 11% (from 4 cash flows), DSCR 1.5x, occupancy 97.5%, price/unit $187,500 |
| Real 54-page kickoff-kit OM (confidential, not in this repo) | 54 | 13/13 checked facts match the verified data sheet. 7 of 9 register risks found |

Each OM took about 7 to 12 seconds. A Cedar Junction run used about 1.6k input and 1.2k output tokens.

## Limits and guardrails

- **Upload limit:** 15 MB in the current app. Image-heavy OMs can be larger than that even though only their text is used. The n8n workflow already accepts browser-extracted text, and `lovable/lovable-prompt-large-pdf.md` updates the app to send text instead of the file.
- **Scanned PDFs** (no text layer) aren't supported yet.
- **Long OMs:** text beyond about 60,000 characters is trimmed to the most relevant lines, and the report flags this.
- **Cost controls:** 60k-character input cap, 6k output tokens and 50 runs per day per workflow.
- **Security:** the OpenAI key lives only in n8n credentials and never in the frontend. Requests use `store: false`.
- **Accuracy:** risk lists can vary slightly between runs. Numbers are always checked against their cited lines.

## What's next

- Chat with the OM: follow-up questions answered with citations
- Compare several deals side by side
- OCR for scanned PDFs
- Shared deal pipeline for the team

## Screenshots

| | |
|---|---|
| ![Upload](docs/img/01_landing.jpg) | ![Financials](docs/img/08_fin_table.jpg) |
| ![Risks](docs/img/11_risks_list.jpg) | ![Calculated metrics](docs/img/14_sg_metrics.jpg) |
| ![n8n execution](docs/img/n8n_execution.jpg) | ![Validation code node](docs/img/n8n_code_node.jpg) |

The two sample OMs are fictional and were created for testing. The real offering memorandum used for validation is confidential and isn't included in this repository.
