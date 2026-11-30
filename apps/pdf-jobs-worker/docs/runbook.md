# pdf-jobs-worker — runbook

## Common failures
- **`503 runner_unavailable` on every POST /jobs**: no runner is bound. On stage and prod check
  that the deploy's pre-deploy step pushed the image and that `PDF_RUNNER` is listed in its
  bindings; locally, set `RUNNER_URL` to a running `containers/pdf-runner`.
- **Jobs retry, then fail `runner_unavailable`**: the container did not start or answer. Look at
  the PdfRunner application in the Cloudflare dashboard (Workers → Containers) for its instances
  and logs. A cold start loads the image (~150 MB compressed), so a first job is slower.
- **`sign_complete` fails for want of a signing ID**: `SIGN_P12_B64` / `SIGN_P12_PASSWORD` are
  not set on the worker. They are orun secrets on each environment, pushed by the deploy's
  secrets-live step; redeploy after setting them.
- **A job fails with `not_found`**: the person it acts for can no longer read the document (moved
  to the trash, unshared, or removed as a guest). Nothing was written.
- **A job fails with `version_conflict`**: someone saved the document while the job ran. The job
  saved nothing; run it again on the new version.
- **A job fails with `limit_exceeded`**: the document is over the plan's page limit, or the job ran
  out of CPU, memory or time in the runner.
- **Jobs stuck `running`**: the hourly sweep fails jobs running for more than 20 minutes
  (`runner_lost`).

## Data
Rows: `jobs_jobs` in the shared D1 database. Result files: `org/<orgId>/jobs/<jobId>/out/…` in R2,
removed after a day by the sweep. Never copy a customer's document out of R2 for debugging.

## The runner image
- Built and tested by `.github/workflows/pdf-runner.yml`, published on the `runner-artifacts`
  release as `pdf-runner-<source hash>.tar.gz`, where the hash covers `containers/pdf-runner`
  and `vendor/pdfcraft`.
- To ship a new image: change the runner, let the workflow publish it (or dispatch it on the
  branch), copy the url, sha256 and source hash from its summary into
  `runner/runner-image.pin.json`, and set the same hash in both `image` entries of
  `wrangler.template.jsonc`. The build fails when the two disagree
  (`scripts/push-runner-image.mjs check`).
- Pre-deploy (`scripts/push-runner-image.mjs push`) skips when the tag is already in Cloudflare's
  registry; otherwise it downloads the asset, refuses it unless the sha256 matches, loads it and
  pushes it. wrangler deploy then rolls the container application to that image.

## The signing ID
The platform's digital ID for sealing envelopes (`sign_complete`). One per environment, made once
with `pdfcraft-cli`'s `sign_id_create` (3 years, organization "Pagewell") and stored as orun
secrets `SIGN_P12_B64` and `SIGN_P12_PASSWORD` on that environment. They were never printed or kept
on disk. To replace one: make a new ID the same way, set both secrets, redeploy. Envelopes sealed
before keep validating with the old certificate.
