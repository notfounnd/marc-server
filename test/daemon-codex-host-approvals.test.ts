import assert from "node:assert/strict";
import { test } from "node:test";
import { DENY } from "../src/core/supervision-permissions.js";
import type { ServerRequest } from "../src/daemon/codex-app-server-client.js";
import { keyOf } from "../src/daemon/codex-app-server-approvals.js";
import type { CodexDriverEvent } from "../src/daemon/codex-app-server-types.js";
import { createCodexHostApprovalBridge } from "../src/daemon/codex-approval-bridge.js";
import { createHostApprovalGate } from "../src/daemon/codex-host-approvals.js";
import { createHostUseLedger } from "../src/daemon/codex-host-usage.js";
import {
  createPermissionStore,
  hostOwnerKey,
  type HostTarget
} from "../src/daemon/supervision-permission-store.js";

const WINDOW_MS = 600_000;
const WORKSPACE_KEY = "wk";
const GENERATION = 3;
const NATIVE_SESSION = "native-1";
const THREADS: Readonly<Record<string, string>> = {
  [NATIVE_SESSION]: "thread-1"
};

function fixtureOf() {
  let clock = 1_000_000;
  let nextId = 0;
  const changed: string[] = [];
  const events: CodexDriverEvent[] = [];
  const permissions = createPermissionStore({
    now: () => clock,
    newId: () => {
      nextId += 1;
      return `req-${nextId}`;
    },
    timeoutMs: WINDOW_MS,
    schedule: () => undefined,
    changed: (workspaceId, threadId) =>
      changed.push(`${workspaceId}/${threadId}`)
  });
  const ledger = createHostUseLedger();
  const gate = createHostApprovalGate({
    answer: createCodexHostApprovalBridge({
      permissions,
      ledger,
      workspaceKey: WORKSPACE_KEY,
      generation: GENERATION,
      workspaceId: "ws-1",
      threadOf: (nativeSessionId) => THREADS[nativeSessionId],
      windowMs: WINDOW_MS,
      now: () => clock
    }),
    emit: (event) => events.push(event)
  });
  return {
    permissions,
    ledger,
    gate,
    changed,
    events,
    advance: (ms: number) => {
      clock += ms;
    }
  };
}

function fileChangeRequest(
  id: number,
  threadId = NATIVE_SESSION
): ServerRequest {
  return {
    id,
    method: "item/fileChange/requestApproval",
    params: { threadId, turnId: "turn-1", reason: "write", grantRoot: "/x" }
  };
}

function commandRequest(id: number): ServerRequest {
  return {
    id,
    method: "item/commandExecution/requestApproval",
    params: {
      threadId: NATIVE_SESSION,
      turnId: "turn-1",
      command: "ls",
      cwd: "/x",
      availableDecisions: ["decline"]
    }
  };
}

function hostOf(id: number): HostTarget {
  return {
    workspaceKey: WORKSPACE_KEY,
    generation: GENERATION,
    nativeSessionId: NATIVE_SESSION,
    nativeRequestKey: keyOf(id)
  };
}

function pendingOf(ledger: ReturnType<typeof createHostUseLedger>): number {
  return ledger.useOf(WORKSPACE_KEY).pendingApprovals;
}

test("a panel allow reaches the host as the accept contract, and the book goes back to zero", async () => {
  const fx = fixtureOf();
  const reply = fx.gate.handle(fileChangeRequest(7));
  assert.equal(pendingOf(fx.ledger), 1);
  const decided = fx.permissions.decide({
    workspaceId: "ws-1",
    threadId: "thread-1",
    requestId: "req-1",
    decision: "allow",
    host: hostOf(7)
  });
  assert.deepEqual(await reply, { result: { decision: "accept" } });
  assert.deepEqual(decided, { outcome: "decided", status: "allow" });
  assert.equal(pendingOf(fx.ledger), 0);
});

test("a panel deny reaches the host as the decline contract", async () => {
  const fx = fixtureOf();
  const reply = fx.gate.handle(fileChangeRequest(7));
  fx.permissions.decide({
    workspaceId: "ws-1",
    threadId: "thread-1",
    requestId: "req-1",
    decision: "deny",
    host: hostOf(7)
  });
  assert.deepEqual(await reply, { result: { decision: "decline" } });
  assert.equal(pendingOf(fx.ledger), 0);
});

test("a request answered by another client leaves the panel with no reply and grants nothing", async () => {
  const fx = fixtureOf();
  const reply = fx.gate.handle(fileChangeRequest(7));
  fx.gate.notify("serverRequest/resolved", {
    threadId: NATIVE_SESSION,
    requestId: 7
  });
  assert.equal(await reply, undefined);
  assert.equal(pendingOf(fx.ledger), 0);
  const owner = hostOwnerKey(hostOf(7));
  assert.equal(
    fx.permissions.query(owner, "req-1")?.message,
    DENY.resolvedElsewhere
  );
});

test("a late panel allow after another client answered is a conflict and grants nothing", async () => {
  const fx = fixtureOf();
  const reply = fx.gate.handle(fileChangeRequest(7));
  fx.gate.notify("serverRequest/resolved", {
    threadId: NATIVE_SESSION,
    requestId: 7
  });
  await reply;
  const late = fx.permissions.decide({
    workspaceId: "ws-1",
    threadId: "thread-1",
    requestId: "req-1",
    decision: "allow",
    host: hostOf(7)
  });
  assert.deepEqual(late, { outcome: "conflict", status: "deny" });
});

test("a notice for a request that is not open changes nothing", () => {
  const fx = fixtureOf();
  fx.gate.notify("serverRequest/resolved", {
    threadId: NATIVE_SESSION,
    requestId: 99
  });
  assert.deepEqual(fx.changed, []);
  assert.deepEqual(fx.events, []);
});

test("a command the host does not offer accept for is refused without a reply or a panel request", async () => {
  const fx = fixtureOf();
  const reply = await fx.gate.handle(commandRequest(8));
  assert.equal(reply, undefined);
  assert.deepEqual(fx.changed, []);
  assert.equal(pendingOf(fx.ledger), 0);
  assert.deepEqual(fx.events, [
    {
      kind: "approval_left_to_client",
      method: "item/commandExecution/requestApproval",
      nativeId: 8,
      reason: "accept_not_offered"
    }
  ]);
});

test("an unknown server method gets no reply from the host gate", async () => {
  const fx = fixtureOf();
  const reply = await fx.gate.handle({
    id: 9,
    method: "item/tool/requestUserInput",
    params: { threadId: NATIVE_SESSION }
  });
  assert.equal(reply, undefined);
  assert.deepEqual(fx.changed, []);
  assert.deepEqual(fx.events, [
    {
      kind: "unhandled_server_request",
      method: "item/tool/requestUserInput",
      nativeId: 9
    }
  ]);
});

test("a request of a native session with no mARC thread gets no reply and opens nothing", async () => {
  const fx = fixtureOf();
  const reply = await fx.gate.handle(fileChangeRequest(7, "native-unmapped"));
  assert.equal(reply, undefined);
  assert.deepEqual(fx.changed, []);
  assert.deepEqual(fx.events, [
    {
      kind: "approval_left_to_client",
      method: "item/fileChange/requestApproval",
      nativeId: 7,
      reason: "unmapped_thread"
    }
  ]);
});

test("a host request at its deadline is denied in the panel and gets a decline", async () => {
  const fx = fixtureOf();
  const reply = fx.gate.handle(fileChangeRequest(7));
  fx.advance(WINDOW_MS + 1);
  const owner = hostOwnerKey(hostOf(7));
  assert.equal(fx.permissions.query(owner, "req-1")?.message, DENY.timeout);
  assert.deepEqual(await reply, { result: { decision: "decline" } });
  assert.equal(pendingOf(fx.ledger), 0);
});

test("closing the link denies the open host requests with no reply", async () => {
  const fx = fixtureOf();
  const reply = fx.gate.handle(fileChangeRequest(7));
  fx.gate.close();
  assert.equal(await reply, undefined);
  const owner = hostOwnerKey(hostOf(7));
  assert.equal(
    fx.permissions.query(owner, "req-1")?.message,
    DENY.notSupervised
  );
  assert.equal(pendingOf(fx.ledger), 0);
});

test("a run decision cannot decide a host request", async () => {
  const fx = fixtureOf();
  const reply = fx.gate.handle(fileChangeRequest(7));
  const outcome = fx.permissions.decide({
    workspaceId: "ws-1",
    threadId: "thread-1",
    requestId: "req-1",
    decision: "allow"
  });
  assert.deepEqual(outcome, { outcome: "not_found" });
  fx.gate.close();
  await reply;
});

test("a denied automatic review opens no request and is only recorded", () => {
  const fx = fixtureOf();
  fx.gate.notify("item/autoApprovalReview/completed", {
    threadId: NATIVE_SESSION,
    reviewId: "review-1",
    review: { status: "denied" }
  });
  assert.deepEqual(fx.changed, []);
  assert.deepEqual(fx.events, [
    { kind: "auto_review_denied", reviewId: "review-1" }
  ]);
});

test("an automatic review that is not denied is ignored", () => {
  const fx = fixtureOf();
  fx.gate.notify("item/autoApprovalReview/completed", {
    threadId: NATIVE_SESSION,
    reviewId: "review-2",
    review: { status: "approved" }
  });
  assert.deepEqual(fx.events, []);
});

test("each host request is its own owner, so one deny leaves the others open", async () => {
  const fx = fixtureOf();
  const first = fx.gate.handle(fileChangeRequest(7));
  const second = fx.gate.handle(fileChangeRequest(8));
  assert.equal(pendingOf(fx.ledger), 2);
  fx.permissions.decide({
    workspaceId: "ws-1",
    threadId: "thread-1",
    requestId: "req-1",
    decision: "deny",
    host: hostOf(7)
  });
  assert.deepEqual(await first, { result: { decision: "decline" } });
  assert.equal(pendingOf(fx.ledger), 1);
  const secondOwner = hostOwnerKey(hostOf(8));
  assert.equal(fx.permissions.query(secondOwner, "req-2")?.status, "open");
  fx.gate.close();
  await second;
});
