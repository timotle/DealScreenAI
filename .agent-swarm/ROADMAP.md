# Roadmap

Goal: a specialised, trustworthy tool for reading offering memorandums (OMs). The model extracts. The code verifies.
Rule used to choose work: five finished improvements rather than twenty started ones.

| # | Improvement | Why it came first | State |
|---|---|---|---|
| 1 | Stricter verification, with a benchmark of wrong answers | The audit showed that a wrong value printed on the cited line was usually accepted (7 of 42 caught on the first four test OMs) | Done |
| 2 | Cross-checks and confidence | An OM that contradicts itself is a finding in its own right | Done |
| 3 | Underwriting tab | Turns a report into something an analyst can test: price, debt, IRR, scenarios, sensitivity | Done |
| 4 | Cited page view | A page number is a claim. The highlighted line is proof | Done |
| 5 | Reliability, exports and security updates | Offline messages, state bugs, CSV exports, vulnerable packages | Done |

## Next, in order
1. Import the three workflows into n8n and run the sample OMs and a few real ones through the live model.
2. Sign-in and a database for the team pipeline.
3. Close the known gaps in `n8n/eval/known-gaps.json`, and add a new unseen test set whenever the rules change.
4. Move to zod 4 (one remaining high-severity advisory) and update the lint packages (two moderate ones).

## Considered and left out
- A second AI call to review the first. Arithmetic and page checks are cheaper, repeatable and testable.
- A deal snapshot chart. It was removed earlier at the owner's request.
- Rent roll parsing, loan document parsing and tax modelling. Each needs real sample documents.
