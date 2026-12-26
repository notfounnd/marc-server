import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { test } from "node:test";
import { sanitizeDiagnostic } from "../src/daemon/codex-diagnostic-text.js";
import {
  STDERR_TAIL_LIMIT,
  StderrTail,
  reportFailedTurn,
  stderrTailOf
} from "../src/daemon/codex-turn-stderr.js";
import { failedTurnResult } from "../src/core/supervision-turn-outcome.js";

/** A child that writes far more than a pipe holds to stderr, ends its stderr with a marker, and exits with 0. */
const NOISY = [
  "process.stderr.write('x'.repeat(1 << 20));",
  "process.stderr.write('END');",
  "process.stdout.write('turn done');"
].join("\n");

test(
  "a child that writes more than a pipe holds to stderr keeps running and exits cleanly",
  { timeout: 20_000 },
  async () => {
    const child = spawn(process.execPath, ["-e", NOISY], {
      stdio: ["ignore", "pipe", "pipe"]
    });
    const tail = stderrTailOf(child);
    const [code] = await once(child, "close");
    assert.equal(code, 0);
    assert.equal(tail.text().length, STDERR_TAIL_LIMIT);
    assert.ok(tail.text().endsWith("END"));
  }
);

test("the stderr tail keeps only the last characters, however many chunks arrive", () => {
  const tail = new StderrTail();
  tail.add("start-");
  tail.add("x".repeat(STDERR_TAIL_LIMIT));
  tail.add("END");
  assert.equal(tail.text().length, STDERR_TAIL_LIMIT);
  assert.ok(tail.text().endsWith("END"));
  assert.ok(!tail.text().includes("start"));
});

test("a diagnostic folds control characters and newlines into one line, and cuts long text with a mark", () => {
  assert.equal(
    sanitizeDiagnostic("spawn failed\n\tat step\u0007 done"),
    "spawn failed at step done"
  );
  const cut = sanitizeDiagnostic("y".repeat(600));
  assert.equal(cut.length, 503);
  assert.ok(cut.endsWith("..."));
});

test("a failed turn writes its diagnostics to the daemon log, each line with the run id", (t) => {
  const written: string[] = [];
  t.mock.method(process.stderr, "write", (chunk: string): boolean => {
    written.push(chunk);
    return true;
  });
  reportFailedTurn("run-7", failedTurnResult("error"), {
    mcp: "catalog missing",
    stderr: "boom"
  });
  assert.equal(
    written.join(""),
    "[mARC] codex turn run-7 failed: error\n[mARC] codex turn run-7 mcp-marc: catalog missing\n[mARC] codex turn run-7 stderr tail: boom\n"
  );
});
