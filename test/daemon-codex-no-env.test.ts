import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { NODE_CODEX_FS } from "../src/daemon/codex-fs-port.js";
import { createCodexResolver } from "../src/daemon/codex-resolver.js";
import { runAppServerTurn } from "../src/daemon/codex-turn-executor.js";
import { cardOf, harnessOf } from "./daemon-supervision-codex-harness.js";

const EXECUTABLE_BY_PLATFORM: Record<string, string> = { win32: "codex.exe" };

test("with no Codex setting at all, the card runs from the native CLI found on PATH", async (t) => {
  const executable = EXECUTABLE_BY_PLATFORM[process.platform] ?? "codex";
  const dir = await mkdtemp(path.join(os.tmpdir(), "codex-path-"));
  await writeFile(
    path.join(dir, "codex-package.json"),
    JSON.stringify({ entrypoint: executable })
  );
  await writeFile(
    path.join(dir, executable),
    Buffer.from([0x4d, 0x5a, 0x90, 0x00])
  );

  const savedPath = process.env.PATH ?? "";
  process.env.PATH = [dir, savedPath].join(path.delimiter);
  t.after(() => {
    process.env.PATH = savedPath;
  });

  const resolver = createCodexResolver({
    files: NODE_CODEX_FS,
    registry: { readPathValues: async () => [] },
    probe: async () => ({
      status: "diagnostic",
      code: "probe_failed",
      detail: "a native binary needs no probe"
    })
  });
  const harness = harnessOf(t, { resolver });
  await runAppServerTurn(harness.context);

  const card = cardOf(harness.state);
  assert.equal(card?.status, "done");
  assert.equal(card?.turn?.clientOrigin, "native via PATH");
  assert.equal(card?.turn?.clientVersion, "0.167.2");
  assert.equal(process.env.MARC_CODEX_EXE, undefined);
});
