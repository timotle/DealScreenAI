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
1. Get an active n8n account. The old address answered "No instance here" on December 26, 2026.
2. Import the three workflow files and pick the OpenAI credential again.
3. Merge both branches and publish in Lovable.
