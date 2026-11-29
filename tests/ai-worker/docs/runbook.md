# ai-worker-tests runbook

- Run: `pnpm --filter @saas/ai-worker-tests test`.
- The security test fails if any prompt contains text from a document the asker cannot read.
