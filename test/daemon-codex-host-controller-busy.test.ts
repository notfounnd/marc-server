import assert from "node:assert/strict";
import test from "node:test";
import {
  createHostController,
  type HostControllerDeps
} from "../src/daemon/codex-host-controller.js";
import type { HostStartInfo } from "../src/daemon/codex-host-entry.js";

const WORKSPACE = "ws-busy";
const NATIVE_A = "native-a";
const NATIVE_B = "native-b";

/** A ready host with no sessions: it needs no link, so the notification path is the only one under test. */
function controllerWith() {
  const ledgerCalls: string[] = [];
  const deps = {
    ports: {},
    ledger: {
      turnStarted: (key: string, turnId: string) =>
        ledgerCalls.push(`started ${key} ${turnId}`),
      turnEnded: (key: string, turnId: string) =>
        ledgerCalls.push(`ended ${key} ${turnId}`),
      clear: () => undefined
    },
    scopeOf: async () => {
      throw new Error("the scope is not read without a link");
    },
    recordSession: async () => undefined
  } as unknown as HostControllerDeps;
  return { controller: createHostController(deps), ledgerCalls };
}

const INFO = {
  root: "/work/busy",
  workspaceKey: WORKSPACE,
  endpoint: "/tmp/busy.sock",
  generation: 1,
  launch: {} as HostStartInfo["launch"],
  sessions: []
} as HostStartInfo;

test("the controller's notification path marks a session busy while its own turn runs, and only that session", async () => {
  const { controller } = controllerWith();
  assert.deepEqual(await controller.hostReady(INFO), { status: "ready" });
  controller.notify(WORKSPACE, "turn/started", {
    threadId: NATIVE_A,
    turn: { id: "t1" }
  });
  assert.equal(controller.channelOf(WORKSPACE, NATIVE_A).busy, true);
  assert.equal(controller.channelOf(WORKSPACE, NATIVE_B).busy, false);
  controller.notify(WORKSPACE, "turn/completed", {
    threadId: NATIVE_A,
    turn: { id: "t1" }
  });
  assert.equal(controller.channelOf(WORKSPACE, NATIVE_A).busy, false);
});

test("two sessions on one host, with one turn running, report one busy and one idle", async () => {
  const { controller } = controllerWith();
  await controller.hostReady(INFO);
  controller.notify(WORKSPACE, "turn/started", {
    threadId: NATIVE_A,
    turn: { id: "t1" }
  });
  const busy = controller.channelOf(WORKSPACE, NATIVE_A);
  const idle = controller.channelOf(WORKSPACE, NATIVE_B);
  assert.equal(busy.busy, true);
  assert.equal(idle.busy, false);
  assert.equal(busy.linked, false);
});

test("the same notification path also feeds the usage ledger, per workspace and turn", async () => {
  const { controller, ledgerCalls } = controllerWith();
  await controller.hostReady(INFO);
  controller.notify(WORKSPACE, "turn/started", {
    threadId: NATIVE_A,
    turn: { id: "t1" }
  });
  controller.notify(WORKSPACE, "turn/completed", {
    threadId: NATIVE_A,
    turn: { id: "t1" }
  });
  assert.deepEqual(ledgerCalls, [
    `started ${WORKSPACE} t1`,
    `ended ${WORKSPACE} t1`
  ]);
});
