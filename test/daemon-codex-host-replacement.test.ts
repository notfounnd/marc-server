import assert from "node:assert/strict";
import test from "node:test";
import type { HostUse } from "../src/core/codex-host-policy.js";
import {
  executableSignatureOf,
  isInUse,
  replacementOf,
  sameExecutable,
  type ExecutableSignature,
  type ReplacementInput
} from "../src/daemon/codex-host-replacement.js";

const IDLE: HostUse = {
  connections: 0,
  activeTurns: 0,
  queuedEntries: 0,
  pendingApprovals: 0,
  pendingReservations: 0
};

const STARTED: ExecutableSignature = {
  path: "C:\\codex\\old\\codex.exe",
  size: 100,
  mtimeMs: 1_000
};

/** Fake readers that count their calls, so a test can prove a read did or did not happen. */
function inputOf(
  overrides: Partial<ReplacementInput> & { reads?: string[] } = {}
) {
  const reads = overrides.reads ?? [];
  const input: ReplacementInput = {
    current: STARTED,
    resolved: STARTED.path,
    signatureOf: async (path) => {
      reads.push(`signature ${path}`);
      return { path, size: STARTED.size, mtimeMs: STARTED.mtimeMs };
    },
    usage: async () => {
      reads.push("usage");
      return IDLE;
    },
    ...overrides
  };
  return { input, reads };
}

test("an unresolved substitute keeps the host, and no use is read", async () => {
  const { input, reads } = inputOf({ resolved: undefined });
  assert.deepEqual(await replacementOf(input), {
    action: "keep",
    reason: "substitute_unresolved"
  });
  assert.deepEqual(reads, []);
});

test("a substitute whose signature cannot be read keeps the host: a doubt never stops it", async () => {
  const { input } = inputOf({
    resolved: "C:\\codex\\new\\codex.exe",
    signatureOf: async () => undefined
  });
  assert.deepEqual(await replacementOf(input), {
    action: "keep",
    reason: "substitute_unresolved"
  });
});

test("the same executable, by path, size and date, keeps the host, and no use is read", async () => {
  const { input, reads } = inputOf();
  assert.deepEqual(await replacementOf(input), {
    action: "keep",
    reason: "same_executable"
  });
  assert.deepEqual(reads, [`signature ${STARTED.path}`]);
});

test("a changed path on an idle host replaces it", async () => {
  const next = "C:\\codex\\new\\codex.exe";
  const { input } = inputOf({
    resolved: next,
    signatureOf: async (path) => ({ path, size: 100, mtimeMs: 2_000 })
  });
  assert.deepEqual(await replacementOf(input), {
    action: "replace",
    substitute: { path: next, size: 100, mtimeMs: 2_000 }
  });
});

test("a substitution at the same path, with a new size, replaces the host", async () => {
  const { input } = inputOf({
    signatureOf: async (path) => ({ path, size: 200, mtimeMs: STARTED.mtimeMs })
  });
  const verdict = await replacementOf(input);
  assert.equal(verdict.action, "replace");
});

test("a substitution at the same path, with a new date, replaces the host", async () => {
  const { input } = inputOf({
    signatureOf: async (path) => ({ path, size: STARTED.size, mtimeMs: 9_000 })
  });
  const verdict = await replacementOf(input);
  assert.equal(verdict.action, "replace");
});

/** The five conditions of use. Each one alone keeps the host: the swap waits until none of them holds. */
const IN_USE: { name: string; use: Partial<HostUse> }[] = [
  { name: "a connection", use: { connections: 1 } },
  { name: "a running turn", use: { activeTurns: 1 } },
  { name: "a queued entry", use: { queuedEntries: 1 } },
  { name: "a pending approval", use: { pendingApprovals: 1 } },
  { name: "a pending reservation", use: { pendingReservations: 1 } }
];

for (const row of IN_USE) {
  test(`a changed executable waits while ${row.name} holds the host`, async () => {
    const { input } = inputOf({
      resolved: "C:\\codex\\new\\codex.exe",
      signatureOf: async (path) => ({ path, size: 1, mtimeMs: 1 }),
      usage: async () => ({ ...IDLE, ...row.use })
    });
    assert.deepEqual(await replacementOf(input), {
      action: "keep",
      reason: "in_use"
    });
  });
}

test("an unreadable count of uses keeps the host: an unreadable count never proves the host idle", async () => {
  const { input } = inputOf({
    resolved: "C:\\codex\\new\\codex.exe",
    signatureOf: async (path) => ({ path, size: 1, mtimeMs: 1 }),
    usage: async () => undefined
  });
  assert.deepEqual(await replacementOf(input), {
    action: "keep",
    reason: "use_unreadable"
  });
});

test("the five conditions are the whole test of use: an idle host reports no use", () => {
  assert.equal(isInUse(IDLE), false);
  for (const row of IN_USE) {
    assert.equal(isInUse({ ...IDLE, ...row.use }), true, row.name);
  }
});

test("two signatures name the same executable only when path, size and date all match", () => {
  assert.equal(sameExecutable(STARTED, { ...STARTED }), true);
  assert.equal(sameExecutable(STARTED, { ...STARTED, size: 101 }), false);
  assert.equal(sameExecutable(STARTED, { ...STARTED, mtimeMs: 1_001 }), false);
  assert.equal(sameExecutable(undefined, STARTED), false);
});

test("the signature of a real file names its canonical path, size and date; a missing file has none", async () => {
  const real = await executableSignatureOf(process.execPath);
  assert.ok(real !== undefined && real.size > 0);
  assert.equal(
    await executableSignatureOf("C:\\marc-no-such-executable.exe"),
    undefined
  );
});
