# ai-worker runbook

- **`ai_unavailable` (503):** Workers AI or AI Gateway did not answer. Check the models named in
  `AI_CHAT_MODEL` / `AI_EMBED_MODEL` still exist and are allowed on the account's plan.
- **"has no extracted text":** the document's current version has no stored text yet. Opening it
  in the editor stores it; a scanned PDF needs OCR first (a job, when the runner is deployed).
- **`quota_exceeded` (402):** the org used its `ai.asks_daily`; it resets at 00:00 UTC.
- **Logs** carry request ids and counts only; never questions, answers or document text.
