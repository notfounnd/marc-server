import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";
import { writeThreadPolicy } from "../src/core/activation-policy-store.js";
import type { HostedListeningPort } from "../src/core/codex-host-listening.js";
import type { SessionBinding } from "../src/core/session-slots.js";
import { hostedListeningFor } from "../src/daemon/listener-hosted.js";
import {
  CLOCK_ISO,
  policyFor,
  workspaceInfo
} from "./daemon-thread-state-fixtures.js";

const THREAD = "thread-hosted-listening";

type Channel = { linked: boolean; subscribed: boolean };

const LIVE: Channel = { linked: true, subscribed: true };

function portOf(
  channel: Channel,
  hostGeneration: number | undefined
): HostedListeningPort {
  return {
    channelOf: () => channel,
    generationOf: () => hostGeneration
  };
}

function bindingOf(
  client: SessionBinding["client"],
  ownerGeneration: number | undefined
): SessionBinding {
  return {
    workspaceId: "ws-1",
    threadId: THREAD,
    profile: "codex-dev",
    client,
    nativeSessionId: "native-hosted",
    hostId: "host-a",
    origin: "supervisor",
    generation: 1,
    owner: { ownerToken: "token-hosted", hostGeneration: ownerGeneration },
    boundAt: CLOCK_ISO,
    conflicts: []
  };
}

/** Each row declares its port, its owner, the policy, and whether the session counts as listening. */
const ROWS: ReadonlyArray<{
  name: string;
  port: HostedListeningPort | undefined;
  binding: SessionBinding;
  policyOn: boolean;
  listens: boolean;
}> = [
  {
    name: "a live channel under the owner's generation, with the policy on, listens",
    port: portOf(LIVE, 3),
    binding: bindingOf("codex", 3),
    policyOn: true,
    listens: true
  },
  {
    name: "the policy off means no hosted listening, even with a live channel",
    port: portOf(LIVE, 3),
    binding: bindingOf("codex", 3),
    policyOn: false,
    listens: false
  },
  {
    name: "a link that is not open means no hosted listening",
    port: portOf({ linked: false, subscribed: true }, 3),
    binding: bindingOf("codex", 3),
    policyOn: true,
    listens: false
  },
  {
    name: "a thread that is not subscribed means no hosted listening",
    port: portOf({ linked: true, subscribed: false }, 3),
    binding: bindingOf("codex", 3),
    policyOn: true,
    listens: false
  },
  {
    name: "an owner from an earlier generation of the host does not listen",
    port: portOf(LIVE, 4),
    binding: bindingOf("codex", 3),
    policyOn: true,
    listens: false
  },
  {
    name: "an owner without a generation does not listen",
    port: portOf(LIVE, 3),
    binding: bindingOf("codex", undefined),
    policyOn: true,
    listens: false
  },
  {
    name: "a host that is not ready means no hosted listening",
    port: portOf(LIVE, undefined),
    binding: bindingOf("codex", 3),
    policyOn: true,
    listens: false
  },
  {
    name: "a Claude binding never listens through the Codex host",
    port: portOf(LIVE, 3),
    binding: bindingOf("claude-code", 3),
    policyOn: true,
    listens: false
  },
  {
    name: "without a hosted port the answer is no hosted listening",
    port: undefined,
    binding: bindingOf("codex", 3),
    policyOn: true,
    listens: false
  }
];

for (const row of ROWS) {
  test(`hosted listening: ${row.name}`, async (t) => {
    const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "marc-hosted-"));
    t.after(() => fs.rm(dataDir, { recursive: true, force: true }));
    const info = workspaceInfo(dataDir);
    await writeThreadPolicy(info, THREAD, policyFor("rev-1", row.policyOn));
    const listens = await hostedListeningFor(row.port, info, row.binding);
    assert.equal(listens, row.listens);
  });
}
