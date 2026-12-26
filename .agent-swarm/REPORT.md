# Overnight report, December 26, 2026

## Executive summary
DealScreen now checks what a number means, not only that it is printed. On 18 fictional OMs the checking code had never seen, the new version caught 137 of 180 wrong answers on the first try. The old version caught 23. It also dropped more correct values: it kept 208 of 236, against 219 before.

The app gained an Underwriting tab, checks of the OM against itself, a page view that highlights the cited line, a sample report and CSV downloads.

**Update, December 26, 2026, 3:15 AM PT: resolved.** The three workflows are published on `timotleuw.app.n8n.cloud`, both branches are merged, and the app is published with the new address. Three sample memorandums and one Ask the OM question passed with the real model.

As first reported: nothing is live. The work is on two branches, and the running n8n workflows are unchanged. **The live backend is offline.** On December 26 the n8n address answered "No instance here", so uploads, Ask the OM and the team pipeline do not work in the live app. A new account is running at `timotleuw.app.n8n.cloud`, but it had no DealScreen workflows when checked. Codex worked separately on `codex/reliability`; its best fixes are now in this branch.

## Completed features
1. **Stricter verification.** A number must have the right kind, label and period. Changes, targets, market averages and per-unit figures are rejected.
2. **Confidence and cross-checks.** Each value is High, Medium or Low. The stated cap rate, DSCR, price per unit and IRR are recalculated, and facts printed two ways are flagged.
3. **Underwriting tab.** Price, loan and growth inputs give IRR, equity multiple, cash-on-cash, DSCR and debt yield. It has three scenarios, two sensitivity tables, the highest price for a target IRR, and a CSV download. There is no AI in it.
4. **Cited page view.** "Show in PDF" opens the page with the quoted line highlighted.
5. **Sample report and exports.** A fictional OM opens without the backend. Compare deals downloads as CSV.
6. **Reliability.** Clear offline messages, safer browser storage, no duplicate deals on the server, and 29 of 32 known package vulnerabilities fixed.

## Claude's contributions
The code, tests, test OMs and documents on the two branches, apart from the Codex parts listed below. Claude's subagents wrote the unseen test sets and did the two reviews.

## Codex's contributions
Codex worked in its own checkout, on the local branch `codex/reliability`, without seeing this work. Claude read that diff only after its own work was finished. These parts of Codex's work are now in `megacook/verification`, with tests:
- In Ask the OM, a number in the question no longer counts as proof.
- Lines cut at 500 characters are reported as shortened text.
- Bad page data, very long text and malformed AI answers give a clear error.
- Number fragments such as "$1,2345" are rejected, and an NOI of zero gives a cap rate and DSCR of zero.
- A repeat save with other spacing is still the same deal.
- The workflow files build the same way on Windows.

Codex also reported trailing and forecast NOI on one line as an open top-priority problem. This branch already solved it, and it now has its own test.

## Architecture improvements
- Number reading is shared by the report and Ask the OM (`n8n/code/numbers.js`), with one table of rules per field.
- Every report stores its prompt version. New fields are optional, so the app and the backend can go live in either order. This was tested both ways.
- The n8n address is one setting (`VITE_N8N_BASE_URL`).
- The benchmark runs in CI.
- No new dependencies were added.

## Cross-agent review findings
**Claude's review of Codex:** 10 findings, in REVIEW.md. The main one is that Codex's version still accepts a forecast NOI as trailing. On unseen set 3 it caught 4 of 60 wrong answers and kept 70 of 73 correct ones, against 44 and 67 for the first try of the stricter version. Codex has not reviewed Claude's work yet.

**Reviews inside Claude's work:** Separate Claude subagents confirmed 12 problems in the verification code and 14 in the app, and all 26 were fixed. The most serious app finding was that the price solver could say no price exists when one does. Details are in REVIEW.md.

## Verified performance benchmarks
First try on OMs written without access to the code:

| Unseen set | Correct kept, before | Correct kept, now | Wrong caught, before | Wrong caught, now |
|---|---|---|---|---|
| 1 | 79 of 86 | 73 of 86 | 10 of 60 | 48 of 60 |
| 2 | 73 of 77 | 68 of 77 | 8 of 60 | 45 of 60 |
| 3 | 67 of 73 | 67 of 73 | 5 of 60 | 44 of 60 |
| Total | 219 of 236 (93%) | 208 of 236 (88%) | 23 of 180 (13%) | 137 of 180 (76%) |

- "Now" is the version at the time of each first try. The rules were improved after each set.
- On all 22 OMs, including those used for fixing, today's code keeps 286 of 288 and catches 221 of 222. That is a regression check, not an accuracy claim.
- These numbers measure the checking code with scripted answers. They say nothing about how often the AI model is right. No AI call was made, so nothing was spent on OpenAI.
- Verifying one OM takes about 1 ms (median). Refreshing the underwriting results takes about 3 ms.
- The earlier live timing (about 10.5 s median over 24 runs, from the README) was not measured again.
- On a real 54-page confidential OM, tested on this machine only, all 9 known values were kept.

## Test results

| Check | Before | After |
|---|---|---|
| n8n code tests | 8 of 8 | 46 of 46 |
| Verification benchmark | None | Passes with 3 listed gaps |
| App unit and integration tests | 42 of 42 | 60 of 60 |
| App browser tests | 9 of 9 | 19 of 19 |
| Type check, build | Pass | Pass |
| Lint | 0 errors, 7 warnings | 0 errors, 7 warnings |
| Known package vulnerabilities | 32 | 3 |

One existing test was edited, because the app now also sends the list of scanned pages. The two test reports were rebuilt with the new verification code. No existing test was removed.

## Remaining bugs and technical debt
- The new n8n account starts empty, so deals saved in the old team pipeline are not in it.
- The new workflows have not run in n8n or with the live model.
- Unusual layouts will still get past the checks, and some correct values will be dropped.
- The team pipeline has no sign-in, and the webhooks are public.
- One high-severity advisory (zod) needs a major version change. Two moderate ones are in lint tools only.
- The full list is in BUGS.md.

## Setup and usage
**Try it without going live**
```sh
git clone https://github.com/timotle/offering-oracle-scout && cd offering-oracle-scout
git checkout megacook/app
bun install && bun run dev
```
Click "See a sample report". It needs no backend.

**Check the verification code** (in DealScreenAI, branch `megacook/verification`)
```sh
node n8n/test/run.mjs
node n8n/eval/run.mjs
```

**Go live**
1. In the new n8n account (`timotleuw.app.n8n.cloud`), import the three files from `n8n/`.
2. Add an OpenAI credential, and select it in "OpenAI analysis" and "OpenAI answer".
3. Publish all three workflows. `megacook/app` already points at the new address.
4. Analyze the three sample OMs and compare them with the expected values.
5. Merge `megacook/app`, then publish in Lovable.

## Recommended next steps
1. Import the workflows into the new n8n account. The live app cannot analyze anything until then.
2. Run 5 to 10 real OMs through the live model and record how often it is right. That number does not exist yet.
3. Add sign-in and a database for the team pipeline.
4. Have Codex review `megacook/verification` with its own OMs. Its handoff notes say where to start.

## Resume bullet points
Each one is backed by a result above. Say "with AI coding agents" where you describe how it was built.
- Built DealScreen AI, a commercial real estate screening tool (React, TypeScript, n8n, OpenAI API) that turns offering memorandums into reports where every figure cites its source page.
- Designed a rule-based verification layer that caught 76% of 180 planted errors in 18 unseen synthetic offering memorandums, up from 13%.
- Added a browser-based underwriting model (levered IRR, DSCR, scenarios, sensitivity tables, target-price solver), checked against an independent simulation of 2,500 random deals.
- Set up automated testing with 125 passing tests and a 22-document regression benchmark, and cut known dependency vulnerabilities from 32 to 3.
