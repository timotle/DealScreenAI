# Bugs

## Fixed
| Bug | How to reproduce on the old code |
|---|---|
| Wrong values accepted | `node n8n/eval/run.mjs <folder with the old finalize.js and prepare.js>` |
| Multiples printed as "1.40x" never accepted | An OM that prints "DSCR: 1.40x" |
| Close years accepted | "Built 2018" cited for 2010 passed the 0.5% tolerance |
| Team code "constructor" crashed the pipeline | `list` with teamCode `constructor` |
| Duplicate deals possible through the API | Send `save` twice with the same file and property name |
| Rejected uploads used up the daily limit | Upload a non-PDF 50 times |
| Offline backend shown as a file problem | Webhook returns 404 |
| Full browser storage crashed "Add to comparison" | `localStorage.setItem` throws |

The 12 and 14 problems found in review are in REVIEW.md.

## Open
- **Live backend not checked.** The n8n trial was due to end around December 22, 2026, and the build machine cannot reach the host.
- **Three known verification gaps**, listed with reasons in `n8n/eval/known-gaps.json`.
- **New layouts will still fool the checks.** On the last unseen set, 16 of 60 wrong answers passed on the first try and 6 of 73 correct ones were dropped.
- **Deals with no property name** and the same file name count as the same deal in Compare and Team pipeline.
- **Team pipeline has no sign-in.** Anyone with the team code can read, change and delete its deals.
- **Webhooks are public**, so a stranger can use up the daily limits.
- **Three advisories left:** zod 3 (high, needs a major version), minimatch (two moderate, lint tools only).
- **Seven lint warnings**, all there before this work.
