# Accuracy on real memos

DealScreen is scored on public brokerage offering memorandums (OMs). The memos, their text and the reports are not in this repository.

## How it is scored

- Six numbers per memo: NOI, cap rate, IRR, DSCR, occupancy and price per unit.
- **Shown and right:** of the numbers a report shows, how many match the memo.
- **Found:** of the numbers the memo prints, or that can be worked out from what it prints, how many the report shows correctly.
- The right answers are written down before the reports are read.
- A set only counts the first time it is scored. Once its misses have been used to improve the code, it is a practice set, and the next score needs new memos.

## What changed, and why

| Problem seen on real memos | Change |
| --- | --- |
| A headline prints its label under the number, and PDF text stores the two apart, so the checker refused right numbers | The browser works out each number's label and column from its position on the page (`tags` in the request). The model and the checker both read them |
| Trailing and forecast columns were mixed up | The column decides. A forecast is never shown as trailing NOI, and the longest trailing period wins |
| A memo that prints only "NOI" was left blank | Shown with the period "Period not stated", unless the memo calls the same amount Year 1 or pro forma anywhere |
| Occupancy was missing when only a rent roll showed it | Counted from the rent roll, only when the rows add up to the unit count |
| Every deal came out as "Consider" | Fixed rules on verified numbers, listed below. The model no longer picks the verdict |
| Template pages left over from another property were read | Detected and skipped |
| A stated cap rate or DSCR that only works on forecast NOI looked like today's figure | Marked as a forecast, with the trailing figure in the note |
| Month columns such as "Mar-2027" counted as past once the calendar year began | A period that has not ended is a forecast |
| Price per unit was worked out from shop suites, or from homes sold with storage units | Left blank, with the reason |
| A portfolio with one summary for the whole deal was split by property | Shown as headline numbers when its price, NOI and cap rate agree |
| One memo crashed the report (a table row with only an address) | Fixed and tested |

## Verdict rules

These are screening defaults, not investment advice. They live in `n8n/code/finalize.js`.

- **Pass:** DSCR under 1.0x, cap rate under 4%, occupancy under 60%, or no income.
- **Buy:** trailing NOI, a trailing cap rate of 5.5% or more, occupancy of 90% or more, DSCR of 1.25x or more when known, and no contradictions in the memo.
- **Consider:** everything else. The reason names the number that fell short or is missing.

## Tests

`n8n/test/real-memo-tests.mjs` rebuilds each failure with invented numbers. `node n8n/test/run.mjs` runs them.
