import assert from "node:assert/strict";
import test from "node:test";
import type { ChildProcess } from "node:child_process";
import { runAppServerTurn } from "../src/daemon/codex-turn-executor.js";
import { FAKE_THREAD_ID, readLog } from "./daemon-codex-app-server-fixtures.js";
import {
  cardOf,
  harnessOf,
  methodsOf
} from "./daemon-supervision-codex-harness.js";

const OPEN_METHODS = ["thread/start", "thread/resume", "turn/start"];

/** Each row: the trust the fixture's config/read answers with, and the card reason that refusal ends with. */
const REFUSALS: ReadonlyArray<readonly [string, string, string]> = [
  ["an untrusted folder", "untrusted", "codex_workspace_untrusted"],
  ["a folder with no decision", "absent", "codex_workspace_not_approved"],
  [
    "a project entry with no trust level",
    "no-level",
    "codex_workspace_not_approved"
  ],
  ["a trust level Codex does not know", "wrong-level", "error"],
  ["a config that cannot be read", "unreadable", "error"],
  ["a config answer with no config", "config-missing", "error"]
];

function ended(child: ChildProcess): boolean {
  return child.exitCode !== null || child.signalCode !== null;
}

for (const [name, trust, failure] of REFUSALS) {
  test(`${name} is refused before any write-mode open, and the App Server ends`, async (t) => {
    const harness = harnessOf(t, { trust });
    await runAppServerTurn(harness.context);
    const methods = methodsOf(readLog(harness.run.logFile));
    assert.equal(methods.includes("config/read"), true);
    assert.equal(
      methods.some((method) => OPEN_METHODS.includes(method)),
      false
    );
    assert.equal(cardOf(harness.state)?.status, "failed");
    assert.equal(cardOf(harness.state)?.outcome?.failure, failure);
    assert.equal(harness.run.children.every(ended), true);
  });
}

test("a trusted folder reads the trust first, then opens the thread for writing, and the turn completes", async (t) => {
  const harness = harnessOf(t, {});
  await runAppServerTurn(harness.context);
  const methods = methodsOf(readLog(harness.run.logFile));
  assert.deepEqual(
    methods.filter((method) =>
      ["config/read", "thread/start", "turn/start"].includes(method)
    ),
    ["config/read", "thread/start", "turn/start"]
  );
  assert.equal(cardOf(harness.state)?.status, "done");
});

test("a resumed thread in an untrusted folder is refused before thread/resume", async (t) => {
  const harness = harnessOf(t, {
    trust: "untrusted",
    plan: {
      mode: "resume",
      sessionId: FAKE_THREAD_ID,
      lastTokenTotal: { input: 400, cachedInput: 100, output: 20 }
    },
    binding: {
      nativeSessionId: FAKE_THREAD_ID,
      nativeSessionPending: undefined,
      lastTokenTotal: { input: 400, cachedInput: 100, output: 20 }
    }
  });
  await runAppServerTurn(harness.context);
  const methods = methodsOf(readLog(harness.run.logFile));
  assert.equal(methods.includes("thread/resume"), false);
  assert.equal(
    cardOf(harness.state)?.outcome?.failure,
    "codex_workspace_untrusted"
  );
});

test("the real App Server answer config.projects null is no decision: the card asks to approve the folder, and no open is sent", async (t) => {
  const harness = harnessOf(t, { trust: "null-projects" });
  await runAppServerTurn(harness.context);
  const methods = methodsOf(readLog(harness.run.logFile));
  assert.equal(methods.includes("config/read"), true);
  assert.equal(
    methods.some((method) => OPEN_METHODS.includes(method)),
    false
  );
  assert.equal(cardOf(harness.state)?.status, "failed");
  assert.equal(
    cardOf(harness.state)?.outcome?.failure,
    "codex_workspace_not_approved"
  );
  assert.equal(harness.run.children.every(ended), true);
});

test("the content of config/read reaches neither the log nor the card", async (t) => {
  const harness = harnessOf(t, { trust: "untrusted" });
  await runAppServerTurn(harness.context);
  const log = JSON.stringify(readLog(harness.run.logFile));
  const card = JSON.stringify(cardOf(harness.state));
  assert.equal(log.includes("trust_level"), false);
  assert.equal(log.includes("projects"), false);
  assert.equal(card.includes("trust_level"), false);
  assert.equal(card.includes("projects"), false);
});

test("a version answer that is old does not block the turn: the App Server is started, and its own crash ends the card, not a version refusal", async (t) => {
  const harness = harnessOf(t, { probe: "old-version" });
  await runAppServerTurn(harness.context);
  assert.equal(cardOf(harness.state)?.outcome?.failure, "crashed");
});

test("an App Server that answers method not found for config/read fails as codex_capability_missing, before any open", async (t) => {
  const harness = harnessOf(t, { missingMethod: "config/read" });
  await runAppServerTurn(harness.context);
  const methods = methodsOf(readLog(harness.run.logFile));
  assert.equal(
    methods.some((method) => OPEN_METHODS.includes(method)),
    false
  );
  assert.equal(
    cardOf(harness.state)?.outcome?.failure,
    "codex_capability_missing"
  );
});

test("an App Server that answers method not found for thread/start fails as codex_capability_missing", async (t) => {
  const harness = harnessOf(t, { missingMethod: "thread/start" });
  await runAppServerTurn(harness.context);
  const methods = methodsOf(readLog(harness.run.logFile));
  assert.equal(methods.includes("turn/start"), false);
  assert.equal(
    cardOf(harness.state)?.outcome?.failure,
    "codex_capability_missing"
  );
});
