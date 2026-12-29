import assert from "node:assert/strict";
import test from "node:test";
import { postMessageWithActivation } from "../src/mcp/message-post-stamp.js";
import { WriteLockTimeoutError } from "../src/core/write-coordination.js";
import {
  ADVANCE,
  BODY,
  STAMP,
  chatOf,
  fakeDaemon,
  governedWorkspace,
  optionsOf
} from "./mcp-message-advance-fixtures.js";
import {
  GRANTED,
  failureOf,
  grantingDaemon,
  postedCount,
  timeoutWriter
} from "./mcp-message-post-fixtures.js";

test("an invalid body with an advance is refused before the stamp, so the daemon hears nothing", async (t) => {
  const fx = await governedWorkspace(t);
  const fake = grantingDaemon();
  const before = await chatOf(fx.root, fx.threadId);

  const failure = await failureOf(
    postMessageWithActivation(
      optionsOf(fake),
      fx.root,
      fx.threadId,
      { ...BODY, body: "a".repeat(2401) },
      ADVANCE
    )
  );

  assert.deepEqual(
    {
      code: failure?.code,
      details: failure?.details,
      daemonCalls: fake.calls.length,
      chatUnchanged: (await chatOf(fx.root, fx.threadId)) === before
    },
    {
      code: "message_rejected",
      details: { rule: "chars", value: 2401, limit: 2400 },
      daemonCalls: 0,
      chatUnchanged: true
    }
  );
});

test("a suffix with an advance is refused before the stamp, with the full ID requirement", async (t) => {
  const fx = await governedWorkspace(t);
  const fake = grantingDaemon();

  const failure = await failureOf(
    postMessageWithActivation(
      optionsOf(fake),
      fx.root,
      fx.threadId.slice(-8),
      BODY,
      ADVANCE
    )
  );

  assert.deepEqual(
    {
      code: failure?.code,
      details: failure?.details,
      daemonCalls: fake.calls.length
    },
    {
      code: "thread_not_found",
      details: { requirement: "full_thread_id" },
      daemonCalls: 0
    }
  );
});

test("a granted advance whose write never started is message_not_written with the destination stage; posting again without advanceTo writes once", async (t) => {
  const fx = await governedWorkspace(t);
  const fake = fakeDaemon({
    stamp: STAMP,
    "agent-advance": GRANTED,
    "stamp/confirm": { status: 200, body: { decision: "answered" } }
  });

  const failure = await failureOf(
    postMessageWithActivation(
      optionsOf(fake),
      fx.root,
      fx.threadId,
      BODY,
      ADVANCE,
      timeoutWriter()
    )
  );
  const countAfterFailure = postedCount(await chatOf(fx.root, fx.threadId));
  const retry = await postMessageWithActivation(
    optionsOf(fake),
    fx.root,
    fx.threadId,
    BODY
  );

  assert.deepEqual(
    {
      code: failure?.code,
      details: failure?.details,
      daemonPaths: fake.calls.slice(0, 2).map((call) => call.path),
      countAfterFailure,
      retryWarnings: retry.warnings,
      countAfterRetry: postedCount(await chatOf(fx.root, fx.threadId))
    },
    {
      code: "message_not_written",
      details: {
        stage: "review",
        advance: "advanced",
        cause: "lock_timeout",
        nextStep: "post_without_advance_to"
      },
      daemonPaths: ["stamp", "agent-advance"],
      countAfterFailure: 0,
      retryWarnings: [],
      countAfterRetry: 1
    }
  );
  assert.match(failure?.message ?? "", /stage advance was granted/);
});

test("an unknown advance answer with a lock timeout is message_not_written, with no stage and a check instruction", async (t) => {
  const fx = await governedWorkspace(t);
  const fake = fakeDaemon({ stamp: STAMP });

  const failure = await failureOf(
    postMessageWithActivation(
      optionsOf(fake, 20),
      fx.root,
      fx.threadId,
      BODY,
      ADVANCE,
      timeoutWriter()
    )
  );

  assert.deepEqual(
    { code: failure?.code, details: failure?.details },
    {
      code: "message_not_written",
      details: {
        advance: "unknown",
        cause: "lock_timeout",
        nextStep: "post_without_advance_to"
      }
    }
  );
  assert.match(failure?.message ?? "", /stage is unknown/);
});

test("without an advance, a lock timeout keeps its own error and writes nothing", async (t) => {
  const fx = await governedWorkspace(t);
  const fake = grantingDaemon();

  const failure = await failureOf(
    postMessageWithActivation(
      optionsOf(fake),
      fx.root,
      fx.threadId,
      BODY,
      undefined,
      timeoutWriter()
    )
  );

  assert.deepEqual(
    {
      isLockTimeout: failure instanceof WriteLockTimeoutError,
      daemonPaths: fake.calls.map((call) => call.path)
    },
    { isLockTimeout: true, daemonPaths: ["stamp"] }
  );
});
