# Reviews

Codex did not take part, so there is no review between Claude and Codex. The reviews below were done by separate Claude subagents that did not write the code and were told to break it. That is weaker than a review by a different model or a person.

## 1. Verification code: 12 confirmed findings, all fixed
Main themes: periods taken from headings, dates read as numbers, statements in thousands, signs, a change read as the value ("up 4%"), and false contradictions. A hostile page that took 40 s to check now takes 18 ms. Regression tests are in `n8n/test/run.mjs`.

## 2. App changes: 5 medium and 9 low findings, all fixed
| # | Finding | Fix |
|---|---|---|
| 1 | Price solver said no price exists when one does (121 of 2,500 random deals) | Solved directly |
| 2 | Sample lost its "fictional" label through Compare | Read from the report itself |
| 3 | A slow sample load replaced a finished analysis | Late loads are ignored |
| 4 | Messages and tabs carried over from one deal to the next | Fresh screen per report; a finished analysis waits for you to open it |
| 5 | Typed assumptions lost when storage is blocked | Kept in memory |
| 6 | "NaN%" on screen | Validated target |
| 7 | "No debt" shown for a loan without payments | "No payments" |
| 8 | "Use this price" just missed its own target | Rounded down |
| 9 | Pro forma NOI labelled "Entered by you" | Labelled as the OM's pro forma, with its page |
| 10 | Two unnamed deals shared assumptions | Price and page count added to the key |
| 11 | "No selectable text" shown on pages with text | Separate message |
| 12 | "Page 99 of 3" | Clear error |
| 13 | Keyboard focus lost after closing the page view | Returns to the button |
| 14 | Highlight off on sideways text | Position corrected |

The reviewer's own month-by-month simulation matched the cash flow model on 2,500 random deals.

## 3. Unseen test sets
Three sets of six OMs, each written without access to the verification code. First-try results are in REPORT.md.
