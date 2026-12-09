# Lovable prompt: support large PDFs (send text, not the file)

Paste this as ONE prompt in the Lovable project "Offering Oracle Scout".

---

Change how the app sends the offering memorandum to the backend so large, image-heavy PDFs work. Keep everything else (UI, report tabs, zod schema, PDF/JSON export) the same.

1. Add the `pdfjs-dist` package. In the browser, when the user clicks Analyze Deal, open the selected PDF with pdf.js (set `GlobalWorkerOptions.workerSrc` using the bundled worker via `?url` import) and read the text of every page with `getTextContent()`. Join each page's items into lines: start a new line when an item has `hasEOL` true or its y position (transform[5]) changes by more than 2. Produce an array of strings, one per page, in page order.
2. POST to the same webhook URL with `Content-Type: application/json` and body `{ "fileName": file.name, "sizeBytes": file.size, "pages": [ ...page strings ] }`. Do not upload the PDF file itself. Response handling stays exactly the same.
3. Raise the client file limit from 15 MB to 100 MB and update every "15 MB" text in the UI to "100 MB".
4. If pdf.js fails to open the file, or the total extracted text is under 200 characters, show this error and do not call the webhook: "This PDF has no readable text. Scanned image PDFs are not supported yet; upload a searchable PDF."
5. While extracting, show the existing loader with the step text "Reading PDF pages in your browser...".
