// PW-108: jobs-worker and MCP use the same engine-tool allowlist as the PDF runner.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ENGINE_TOOLS } from "@saas/contracts/engine-tools";

const runnerList = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../../../containers/pdf-runner/engine-tools.json"), "utf8")) as typeof ENGINE_TOOLS;

it("matches the runner's list exactly", () => {
  expect(ENGINE_TOOLS).toEqual(runnerList);
  expect(ENGINE_TOOLS.length).toBeGreaterThan(100);
});
