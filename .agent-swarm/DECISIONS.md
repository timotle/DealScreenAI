# Decisions

1. **A value must match in kind, label and period, not only in digits.** Before, any equal number on the cited line passed, so a 2024 NOI or a market occupancy was accepted. Rules sit in one table (`RULES` in `finalize.js`).
2. **When unsure, reject or lower the confidence.** A missing value is visible. A wrong one is not. The cost is that some correct values are dropped on unusual layouts.
3. **The benchmark uses scripted answers, not the model.** It is free, repeatable and runs in CI. It measures the checking code only.
4. **First-try scores on unseen OMs are the ones to quote.** Scores after fixing are regression checks.
5. **Known failures are listed, not hidden.** `known-gaps.json` still counts them in the score.
6. **Cross-checks have three results.** Conflict is a contradiction. Review is something to ask the broker. Pass is a match.
7. **IRR is only calculated when the whole cash flow series is verified** and has one answer.
8. **Underwriting runs in the browser with no AI.** Yearly cash flows, monthly loan payments, sale priced on the following year's NOI. Unknown prices stay empty and are not guessed. Every input shows where it came from.
9. **The price for a target IRR is solved directly.** The first version searched by trial and could miss a valid price.
10. **The PDF stays in the browser.** The page view uses the file already picked, so nothing extra is uploaded or stored.
11. **New report fields are optional.** The live app reads new reports and the new app reads old ones, so the two repositories can go live in either order.
12. **Security updates stay within current version ranges.** A blanket update was tried and reverted because it changed nearly every package.
13. **No new dependencies.**
14. **One verification branch.** Codex and Claude both rewrote `finalize.js`, `chat-finalize.js` and `pipeline.js`. `megacook/verification` is the base, because it checks labels and periods, and Codex's fixes were added to it.
15. **A repeat save answers 409 with the current stage.** Codex's version answers 200 and changes nothing. Both keep the stage and notes. 409 lets the app say where the deal already is.
