import { testSocketBase } from "./codex-host-socket-base.js";
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createDaemonCodexServices } from "../src/daemon/codex-host-services.js";
import { cleanDirs, dirOf } from "./codex-host-fake-world.js";
import { fakeLaunchOf } from "./codex-host-real-process.js";
import { get, send } from "./daemon-session-http-fixtures.js";
import {
  parseReply,
  supervisedThread,
  type Thread
} from "./daemon-supervision-fixtures.js";

after(cleanDirs);

function settingsPath(thread: Thread): string {
  return `/api/workspaces/${thread.info.id}/settings`;
}

async function codexOf(thread: Thread): Promise<Record<string, unknown>> {
  const reply = await get(thread.daemon.baseUrl, settingsPath(thread));
  return parseReply(reply).codex as Record<string, unknown>;
}

const INVALID_BODIES: Array<{ name: string; body: unknown }> = [
  { name: "a value that is not a mode", body: { codex: { copyMode: "auto" } } },
  { name: "a number value", body: { codex: { copyMode: 1 } } },
  { name: "a string section", body: { codex: "remote" } },
  { name: "a list section", body: { codex: ["remote"] } }
];

for (const row of INVALID_BODIES) {
  test(`a Codex copy mode save with ${row.name} is refused with 400`, async (t) => {
    const thread = await supervisedThread(t);
    const reply = await send(
      thread.daemon.baseUrl,
      "POST",
      settingsPath(thread),
      row.body
    );
    assert.equal(reply.status, 400);
    assert.deepEqual(await codexOf(thread), { copyMode: "no-daemon" });
  });
}

test("the Codex copy mode is no-daemon before any save", async (t) => {
  const thread = await supervisedThread(t);
  assert.deepEqual(await codexOf(thread), { copyMode: "no-daemon" });
});

test("saving the Codex copy mode through the route is accepted and read back", async (t) => {
  const thread = await supervisedThread(t);
  const saved = await send(
    thread.daemon.baseUrl,
    "POST",
    settingsPath(thread),
    { codex: { copyMode: "remote" } }
  );
  assert.equal(saved.status, 200);
  assert.deepEqual(await codexOf(thread), { copyMode: "remote" });
});

test("the Codex copy mode of a workspace follows its saved setting", async (t) => {
  const thread = await supervisedThread(t);
  const dataDir = dirOf();
  const services = createDaemonCodexServices(dataDir, {
    socketBase: testSocketBase(dataDir),
    launch: fakeLaunchOf(dataDir)
  });
  assert.equal(await services.copy.mode(thread.info.rootPath), "no-daemon");
  await send(thread.daemon.baseUrl, "POST", settingsPath(thread), {
    codex: { copyMode: "remote" }
  });
  assert.equal(await services.copy.mode(thread.info.rootPath), "remote");
});
