# Reviews

Claude reviewed Codex's `codex/reliability` (section 4). Codex has not reviewed Claude's work yet. Sections 1 to 3 were done by separate Claude subagents that did not write the code and were told to break it, which is weaker than a review by a different model or a person.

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

## 4. Claude's review of `codex/reliability` (working diff on 2391a37, December 26, 2026)

Codex's suites were run first: 17 and 2 tests pass, and all 6 workflow nodes match. Each finding below was reproduced by running the code.

| # | Priority | Where | Finding | In `megacook/verification` |
|---|---|---|---|---|
| 1 | P0 | `finalize.js` | "NOI $1,170,000 $1,275,000" under "T12 / Year 1 Pro Forma": either amount is accepted as trailing or as pro forma. The same happens when both labels are on one line. | Solved, see below |
| 2 | P0 | `finalize.js` | Labels are not checked. On an unseen set of six OMs, 0 of 32 wrong-label answers were caught, such as a market occupancy or a competitor's rent. | Solved in part: 24 of 32 on the first try |
| 3 | P1 | `finalize.js` | "NOI - $1,170,000" is read as negative, so the right value is lost. | Same bug, fixed |
| 4 | P1 | `finalize.js` | "Occupancy: 94-96%" loses 96, and "Total Units (96)" loses 96, because both are read as negative. | Correct |
| 5 | P1 | `finalize.js` | Tables in thousands ("$ in thousands", 1,168.4) lose the right NOI. | Correct |
| 6 | P1 | `chat-finalize.js` | "$18 million" is flagged when the OM prints "$18,000,000", and the reverse with "$18.5M". | Correct |
| 7 | P1 | `chat-finalize.js` | "$18.5" passes as proof against "$18.5M", because the scale is ignored. | Correct |
| 8 | P2 | `chat-finalize.js` | "6.5 percent" is flagged against "6.5%". | Correct |
| 9 | P2 | `chat-finalize.js` | Quotes must match punctuation exactly, so straight quotes against curly ones drop a good citation. | Correct |
| 10 | P2 | `pipeline.js` | Looking up an unused team code still takes one of the 100 team slots. | Correct |

### NOI columns: how it is solved
`columnOf()` in `n8n/code/finalize.js` does this, with no layout data beyond the text lines:
1. Search up to 40 lines above the row, on the same page, for a header with at least two period names (T-12, TTM, a year, Year 1, Pro Forma, Budget). Words such as "2025 Budget" are joined into one column. A stack of one-word header lines also works.
2. Match headers to the row's numbers only when the counts agree, or agree once percent columns are left out. Otherwise the column is unknown.
3. Trailing NOI needs a historical column, and no newer historical column may exist. Pro forma NOI needs a forward column. Later years, per-unit and percent columns are rejected.
4. If the columns cannot be matched, keep the number but mark it Low confidence.

Test: "NOI columns: trailing and forecast values on one line are told apart" in `n8n/test/run.mjs`.

### Ported from Codex, with tests
A number in the question is not evidence. Lines cut at 500 characters are disclosed. Chat checks its page data and its size limit. Malformed answers give an error. "$1,2345" fragments are rejected. Zero NOI is kept in cap rate and DSCR. Repeat saves ignore spacing. Windows line endings are normalised.

### Kept different on purpose
- A repeat save answers 409 with the current stage, not 200.
- Location is not part of a deal's identity, because the model may word it differently on a second run.
- A single malformed row is dropped instead of failing the whole report.
- IRR accepts any series with one sign change, not only positive years after year 0.

