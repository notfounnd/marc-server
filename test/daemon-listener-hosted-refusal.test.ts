import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { writeThreadPolicy } from "../src/core/activation-policy-store.js";
import type { HostedListeningPort } from "../src/core/codex-host-listening.js";
import type { SessionBinding } from "../src/core/session-slots.js";
import {
  HOSTED_LISTENING_NEXT,
  hostedListenerRefusalOf
} from "../src/daemon/listener-hosted.js";
import {
  CLOCK_ISO,
  policyFor,
  workspaceInfo
} from "./daemon-thread-state-fixtures.js";

const THREAD = "thread-hosted-refusal";
const LIVE = { linked: true, subscribed: true };

function portOf(hostGeneration: number | undefined): HostedListeningPort {
  return {
    channelOf: () => LIVE,
    generationOf: () => hostGeneration
  };
}

function bindingOf(client: SessionBinding["client"]): SessionBinding {
  return {
    workspaceId: "ws-1",
    threadId: THREAD,
    profile: "codex-dev",
    client,
    nativeSessionId: "native-hosted",
    hostId: "host-a",
    origin: "supervisor",
    generation: 1,
    owner: { ownerToken: "token-hosted", hostGeneration: 3 },
    boundAt: CLOCK_ISO,
    conflicts: []
  };
}

test("a hosted Codex session that listens refuses the listener call with its own reason and no file", async (t) => {
  const dataDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "marc-hosted-refusal-")
  );
  t.after(() => fs.rm(dataDir, { recursive: true, force: true }));
  const info = workspaceInfo(dataDir);
  await writeThreadPolicy(info, THREAD, policyFor("rev-1", true));
  const step = await hostedListenerRefusalOf(
    portOf(3),
    info,
    bindingOf("codex")
  );
  assert.deepEqual(step, {
    value: {
      decision: "refused",
      reason: "hosted_listening",
      next: HOSTED_LISTENING_NEXT
    }
  });
  assert.equal(step !== undefined && "file" in step, false);
});

test("the call goes on when the session does not listen through the host", async (t) => {
  const dataDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "marc-hosted-refusal-")
  );
  t.after(() => fs.rm(dataDir, { recursive: true, force: true }));
  const info = workspaceInfo(dataDir);
  await writeThreadPolicy(info, THREAD, policyFor("rev-1", false));
  assert.equal(
    await hostedListenerRefusalOf(portOf(3), info, bindingOf("codex")),
    undefined
  );
});

test("a Claude binding and a missing binding never get the hosted refusal", async (t) => {
  const dataDir = await fs.mkdtemp(
    path.join(os.tmpdir(), "marc-hosted-refusal-")
  );
  t.after(() => fs.rm(dataDir, { recursive: true, force: true }));
  const info = workspaceInfo(dataDir);
  await writeThreadPolicy(info, THREAD, policyFor("rev-1", true));
  assert.equal(
    await hostedListenerRefusalOf(portOf(3), info, bindingOf("claude-code")),
    undefined
  );
  assert.equal(
    await hostedListenerRefusalOf(portOf(3), info, undefined),
    undefined
  );
});
