# Accuracy on real memos

DealScreen is scored on public brokerage offering memorandums (OMs). The memos, their text and the reports are not in this repository.

## How it is scored

- Six numbers per memo: NOI, cap rate, IRR, DSCR, occupancy and price per unit.
- **Shown and right:** of the numbers a report shows, how many match the memo.
- **Found:** of the numbers the memo prints, or that can be worked out from what it prints, how many the report shows correctly.
- The right answers are written down before the reports are read.
- A set only counts the first time it is scored. Once its misses have been used to improve the code, it is a practice set, and the next score needs new memos.

## Scores

Each row is a set of memos the code had not been tuned on, scored once. Every miss counts, including a memo that crashed the report. The answer key is a second reading by Claude, not by a person.

| Set | Memos | Shown and right | Found |
| --- | --- | --- | --- |
| 1, before the changes | 20, one brokerage | 42 of 44 (95%) | 42 of 63 (67%) |
| 2 | 21, several brokerages | 61 of 62 (98%) | 61 of 75 (81%) |
| 3 | 25, several brokerages | 67 of 72 (93%) | 67 of 76 (88%) |
| 4 | 18, several brokerages | 53 of 58 (91%) | 53 of 63 (84%) |
| 5 | 23, several brokerages | 60 of 63 (95%) | 60 of 68 (88%) |
| **2 to 5 together** | **87** | **241 of 255 (95%)** | **241 of 282 (85%)** |

The code was improved between sets, so sets 2 to 5 each measure the version before the next round of fixes.

The scores are against the key as it was written beforehand. In set 4 the key left out six numbers that can be worked out from the memo. The report showed three of them correctly, which the table counts as wrong. With those six added, set 4 is 56 of 58 shown (97%) and 56 of 69 found (81%).

In set 5, 14 numbers were listed before scoring as judgment calls, such as rent that equals NOI only under a net lease, or a full building the memo never calls 100% occupied. They count only when the report shows them, as right or wrong. Four were shown, all right. The small-portfolio occupancy fix below was in the scored version. Without it, set 5 scores the same.

### What set 5 still got wrong

| Result | Cause |
| --- | --- |
| 2 wrong | A first-year forecast headed only "NOI" and its stabilized occupancy were taken as current |
| 1 wrong | Price per unit was worked out from shop suites |
| 2 missed | A statement headed its annualized column "projected", so NOI was read as a forecast, and the cap rate went with it |
| 1 missed | A cap rate labelled "implied" on the owner's pro forma was refused |
| 2 missed | Occupancy could only be counted from a rent roll |
| 2 missed | The income statement was a picture that the app didn't read |

These have not been fixed.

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
| A portfolio of a few small buildings was left blank | Shown when price, price per unit and unit count agree, and the NOI per unit in the same row matches that count |
| A loan payment printed in parentheses gave a negative DSCR | Read as the amount to cover |
| A statement for the coming year named its column "Current" | The dates above it decide: a period that has not ended is a forecast |
| Today's NOI sat under a bare or misleading heading | Accepted when it equals the price times the current cap rate the memo prints |
| A small portfolio's occupancy card said "By property" although one figure covered every unit | Shown when the percentage is a whole number of the deal's units |
| One memo crashed the report (a table row with only an address) | Fixed and tested |

## Verdict rules

These are screening defaults, not investment advice. They live in `n8n/code/finalize.js`.

- **Pass:** DSCR under 1.0x, cap rate under 4%, occupancy under 60%, or no income.
- **Buy:** trailing NOI, a trailing cap rate of 5.5% or more, occupancy of 90% or more, DSCR of 1.25x or more when known, and no contradictions in the memo.
- **Consider:** everything else. The reason names the number that fell short or is missing.

## Tests

`n8n/test/real-memo-tests.mjs` rebuilds each failure with invented numbers. `node n8n/test/run.mjs` runs them.
