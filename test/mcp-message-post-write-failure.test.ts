import assert from "node:assert/strict";
import test from "node:test";
import { postMessageWithActivation } from "../src/mcp/message-post-stamp.js";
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
  failureOf,
  grantingDaemon,
  postedCount,
  releaseFails,
  uncertainWriter
} from "./mcp-message-post-fixtures.js";

test("a granted advance followed by an uncertain write is message_write_uncertain with the destination stage", async (t) => {
  const fx = await governedWorkspace(t);
  const fake = grantingDaemon();

  const failure = await failureOf(
    postMessageWithActivation(
      optionsOf(fake),
      fx.root,
      fx.threadId,
      BODY,
      ADVANCE,
      uncertainWriter()
    )
  );

  assert.deepEqual(
    { code: failure?.code, details: failure?.details },
    {
      code: "message_write_uncertain",
      details: { stage: "review", advance: "advanced" }
    }
  );
  assert.equal(failure?.message?.includes("not written"), false);
});

test("an unknown advance followed by an uncertain write says the stage is unknown and must be checked", async (t) => {
  const fx = await governedWorkspace(t);
  const fake = fakeDaemon({ stamp: STAMP });

  const failure = await failureOf(
    postMessageWithActivation(
      optionsOf(fake, 20),
      fx.root,
      fx.threadId,
      BODY,
      ADVANCE,
      uncertainWriter()
    )
  );

  assert.deepEqual(
    { code: failure?.code, details: failure?.details },
    { code: "message_write_uncertain", details: { advance: "unknown" } }
  );
  assert.match(failure?.message ?? "", /stage is unknown/);
});

test("a lock release that fails after a granted advance is message_write_uncertain with the destination stage, and the message is in CHAT", async (t) => {
  const fx = await governedWorkspace(t);
  const fake = grantingDaemon();

  const failure = await failureOf(
    postMessageWithActivation(
      optionsOf(fake),
      fx.root,
      fx.threadId,
      BODY,
      ADVANCE,
      releaseFails
    )
  );

  assert.deepEqual(
    {
      code: failure?.code,
      details: failure?.details,
      posted: postedCount(await chatOf(fx.root, fx.threadId))
    },
    {
      code: "message_write_uncertain",
      details: { stage: "review", advance: "advanced" },
      posted: 1
    }
  );
});

test("a lock release that fails without an advance is message_write_uncertain, and the message is in CHAT", async (t) => {
  const fx = await governedWorkspace(t);
  const fake = fakeDaemon({ stamp: STAMP });

  const failure = await failureOf(
    postMessageWithActivation(
      optionsOf(fake),
      fx.root,
      fx.threadId,
      BODY,
      undefined,
      releaseFails
    )
  );

  assert.deepEqual(
    {
      code: failure?.code,
      details: failure?.details,
      posted: postedCount(await chatOf(fx.root, fx.threadId))
    },
    { code: "message_write_uncertain", details: undefined, posted: 1 }
  );
});
