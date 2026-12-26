# Handoff

## To whoever continues (Codex, Claude or a person)
- Start from `megacook/verification` here and `megacook/app` in offering-oracle-scout. Do not push to `main` there: Lovable syncs it.
- Codex worked in parallel on a local branch, `codex/reliability`. Its useful parts were ported here, so merge this branch and not both: they rewrite the same files.
- Edit `n8n/code/`, never the workflow JSON. Then run `assemble.mjs`, `assemble-extras.mjs`, `sync.mjs`, `run.mjs` and `n8n/eval/run.mjs`.
- After a change that affects report content, rebuild the app's sample reports with `node n8n/eval/sample-reports.mjs ../offering-oracle-scout`.

## Suggested for a technical second lead
1. Review `n8n/code/finalize.js` with your own unseen OMs. Write them before reading the rules.
2. Review `src/lib/underwriting.ts` against a spreadsheet model.
3. Plan sign-in and storage for the team pipeline.

## Only the owner can do
1. In the new n8n account (`timotleuw.app.n8n.cloud`), import the three workflow files, add the OpenAI credential and publish them.
2. Test with the sample OMs.
3. Merge both branches and publish in Lovable.

## Portfolio scope (branch `megacook/portfolio-scope`, on top of `megacook/round-2`)
- Fixes Codex's Two Courts case. When the OM sells several properties, a figure is verified only if the layout says it is for the whole portfolio. Otherwise the metric reads "By property", stays "Not Found" with no raw value, and cites each property's figure.
- Code: "Portfolios: whose number is it?" in `n8n/code/finalize.js`. Cases: `n8n/eval/review-cases/`.

## Joint sales and header-labelled totals (branch `megacook/portfolio-tables`, on top of `megacook/portfolio-scope`)
- "The seller will convey both communities together" now counts as a portfolio without the word (`jointSale`).
- In a table with one row per property, the total row takes its label and period from the header (`checkInTable`). Totals of a unit mix or a comparables table are not used.

## Several properties that the memo never announces (branch `megacook/unstated-portfolio`, on top of `megacook/portfolio-tables`)
- Two names count as several properties when their addresses or the offering title tie them to the sale and they have figures of their own ("Several properties that the memo never announces" in `n8n/code/finalize.js`).
- This is weaker evidence than a sentence that says so, so only figures that belong to one of those names are held back.

## Whose number is it, in Ask the OM (branch `megacook/chat-scope`, on top of `megacook/unstated-portfolio`)
- The code that reads the OM moved from `finalize.js` to `n8n/code/scope.js`, which the chat now uses too.
- When the OM sells several properties, the chat compares whose number the answer says it is with whose number the quoted line is. A mismatch makes the answer "Partly verified" and adds one line that names the right property.
