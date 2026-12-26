# Tasks

Owner "Claude" includes Claude's own subagents. Codex's own tasks are listed on its `codex/reliability` branch.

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
| Review `codex/reliability` and port its fixes | Claude | Codex's branch | Done |
| Review `megacook/verification` | Codex | Claude's handoff | Open |
| Check the live backend | Claude | Network access | Done: it is offline |
| Get an active n8n account | Timothy | | Done, new address |
| Point the app branch at the new address | Claude | New account | Done |

## Round 2, December 26, 2026

| Task | Owner | Depends on | Status |
|---|---|---|---|
| Import workflows, merge, publish | Claude, approved by Timothy | | Done |
| Fresh cases against the verification code | Codex | | Found a wrong-column bug |
| Actual and budget columns with pipes | Codex | | Done, ported |
| The same bug without pipes, years on a second line, unlabelled years | Claude | Codex's patch | Done on `megacook/round-2` |
| Close the three known gaps | Claude | | Done on `megacook/round-2` |
| Whole-sentence quotes, risks from cross-checks | Claude | | Done on both round-2 branches |
| zod 4 | Claude | | Done on `megacook/app-round-2` |
| Review `megacook/round-2` with fresh cases | Codex | Handoff | Open |

Round 1 branches: `megacook/verification` in DealScreenAI, `megacook/app` in offering-oracle-scout. Both are merged to `main`.
