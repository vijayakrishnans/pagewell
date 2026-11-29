# mcp-worker-tests runbook

- Run: `pnpm --filter @saas/mcp-worker-tests test` (or `node --experimental-vm-modules node_modules/jest/bin/jest.js -t <name>` in this folder).
- They share the files, review, sign and pdf-jobs harnesses; a change to one of those workers'
  routes can fail a tool test here first. Read the tool's error text in the failing assertion.
