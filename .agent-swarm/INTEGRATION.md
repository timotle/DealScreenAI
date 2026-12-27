# Integration notes: round 2 and several-property memos

**Live since December 27, 2026, approved by the owner.** The three n8n nodes were replaced (hashes checked against `ba88fdc`), and both branches were merged. The notes below were written before that.

Live test, eight paid calls, all as expected:
- The three sample memos: all 18 core metrics unchanged, 9 to 12 seconds each.
- `samples/twin-mills.pdf`, a made-up memo with two properties: the AI did offer one property's NOI and occupancy as the deal's. The check held them back and showed "By property" with the right pages.
- Three chat questions on it: the combined NOI ("Not in OM", with both properties cited), one property's NOI ("Verified"), and "What is the NOI?" ("Verified", both properties named).
- One chat question on a memo of 712,000 characters: "Verified" in 3.1 seconds.

This is a setup test on four made-up memos, not an accuracy figure.

## Final branches
| Repository | Branch | Code verified at | On top of |
|---|---|---|---|
| DealScreenAI | `megacook/chat-scope` | `028c588` | `main` at `3af3787`, 0 behind |
| offering-oracle-scout | `megacook/app-round-2` | `e58d030` | `main` at `6878037`, 0 behind |

- Both can be fast-forwarded into `main`. There are no conflicts.
- `megacook/chat-scope` already contains `round-2`, `portfolio-scope`, `portfolio-tables` and `unstated-portfolio`. Do not merge those separately, and do not merge `codex/reliability` or `codex/verification-review`: their fixes are already in.
- This file was added after `028c588`. That commit changes notes only.

## What changes for a user
- A budget column can no longer pass as trailing NOI ("Actual 2025 Budget 2026"). The live version has this bug.
- In a memo that sells several properties, one property's number is no longer shown as the deal's. The report says "By property" and cites each one. The live version has this bug too.
- Ask the OM flags the same mix-up and names the right property.
- Quotes that wrap over lines are shown and highlighted in full.

## What changes in n8n
Only the code of three nodes. Connections, credentials, webhook addresses and daily limits stay as they are.

| Workflow | Node | Source |
|---|---|---|
| Analysis | Validate and build report | `numbers.js` + `scope.js` + `finalize.js` |
| Chat | Prepare chat | `chat-prepare.js` |
| Chat | Verify answer | `numbers.js` + `scope.js` + `chat-finalize.js` |

The pipeline workflow is unchanged. Leave it alone, because the team deals are stored inside it.

## Order for going live
1. Download the analysis and chat workflows from n8n as a backup.
2. Replace the code of the three nodes with the code in `n8n/dealscreen-analyze.workflow.json` and `n8n/dealscreen-chat.workflow.json`. Edit the existing workflows. A new import would lose the OpenAI credential and clash on the webhook address.
3. Publish both workflows and run the live tests below.
4. Fast-forward `main` in both repositories, and wait for CI. It has not run on these branches, because it runs only on pull requests and on `main`.
5. Publish the app in Lovable.

The app can follow later: the app that is live now reads all 123 reports made from the test cases by the new code, 26 of them "By property", and builds their PDFs.

**To undo:** put the backup code back in the three nodes and publish. For the app, revert the commit and publish again. Never rewrite pushed history there, because Lovable syncs it.

## Checked offline
- 62 tests, 6 sync checks, and the 22-memo benchmark at 288/288 and 222/222.
- 101 review cases (132/132 kept, 132/132 caught) and 72 scripted chat answers. These were used to fix the code, so they only guard against regressions.
- App: typecheck and 61 unit and integration tests. The 19 browser tests passed when the branch was finished and nothing changed since.
- Speed: the slowest part of the new check took 1.1 seconds on a made-up memo of 734,000 characters.
- Codex reviewed each step with its own cases. Its last batch, six chat answers at `028c588`, found no new problem.

## Still needs a live test
Every test so far used scripted AI answers. About eight paid calls would cover this:

1. **The three sample memos** (3 analyses). Compare the six core metrics with `samples/synthetic-ground-truth.json`. This shows the update broke nothing.
2. **A memo with several properties** (1 analysis). Check that the real AI's answer leads to "By property" with the right quotes. There is no sample PDF for this yet, so one has to be made up first. Never use a confidential memo.
3. **Paired chat questions on that memo** (3 questions): the combined NOI, one property's NOI, and "What is the NOI?" without saying which.
4. **The new chat instruction.** The AI is now told to name the property and to say when no combined number is printed. The questions in 3 show whether it does. The check works even if it doesn't.
5. **A chat question on a long memo** (1 question). The chat now passes an outline of the whole memo, up to about 400,000 characters, between two nodes. Check time and memory in n8n Cloud.
6. **The live app** (no extra calls). Open the results of 1 to 3 in the app: the "By property" note, the "Check this" line in the chat, a highlighted quote that wraps, and the PDF.

There is still no accuracy figure for the real AI. These tests would not give one.

## Known limits
- Several properties are missed when the memo gives no sentence, shared title or addresses that show it. One property's number can then still show as the deal's.
- Unusual chat phrasing can be flagged wrongly or missed.
- An unlabelled total below the last property's section is shown as not found.
- The n8n trial ends around January 9, 2027. After that, the live app stops working unless the plan is upgraded or the workflows move.
- The team pipeline still has no sign-in. Anyone with a team code can open that team's deals.
