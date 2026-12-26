# Tasks

Owner "Claude" includes Claude's own subagents. Codex claimed no task.

| Task | Owner | Depends on | Status |
|---|---|---|---|
| Audit both repositories, record a baseline | Claude | | Done |
| Verification benchmark (`n8n/eval`) | Claude | Audit | Done |
| Rewrite number verification (`numbers.js`, `finalize.js`) | Claude | Benchmark | Done |
| Unseen OM sets 1, 2 and 3 | Claude subagents without access to the verification code | Benchmark | Done |
| Cross-checks, confidence, summary number check | Claude | Verification | Done |
| Pipeline workflow fixes (duplicates, team slots) | Claude | Audit | Done |
| Review of the verification code | Claude subagent | Verification | Done, 12 findings fixed |
| Underwriting tab | Claude | | Done |
| Cited page view, sample report, comparison CSV | Claude | Cross-checks | Done |
| Dependency security updates | Claude | | Done, 3 advisories left |
| Review of the app changes | Claude subagent | App features | Done, 14 findings fixed |
| Check the live backend | Claude | Network access | Done: it is offline |
| Get an active n8n account | Timothy | | Open |
| Import workflows, merge, publish | Timothy | Review | Open |

Branches: `megacook/verification` in DealScreenAI, `megacook/app` in offering-oracle-scout. `main` is untouched in both.
