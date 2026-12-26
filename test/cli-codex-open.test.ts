import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { resolveWorkspace } from "../src/core/paths.js";
import { workspaceInfoFor } from "../src/core/thread-wait-runtime.js";
import type { ThreadResolution } from "../src/core/thread-resolution.js";
import {
  ignoreInterrupts,
  productionCodexOpenDeps,
  runCodexOpenCommand,
  spawnNative,
  type CodexOpenDeps,
  type NativeEnd
} from "../src/cli-codex-open.js";
import type { DaemonReply } from "../src/cli-open-session.js";
import { fakeClient, unreachableClient } from "./cli-open-doubles.js";

const WORKSPACE = "C:/Projetos/marc";
const THREAD = "thread-codex-open";
const SUFFIX = "a54fb9ae";
const PROFILE = "codex-dev";
const SOCKET = "unix://C:/state/codex-host/app.sock";
const NATIVE = "native-session-1";

const VALUES = {
  workspace: WORKSPACE,
  thread: THREAD,
  profile: PROFILE,
  "daemon-url": "http://127.0.0.1:9"
};

const NATIVE_PATH = "C:/codex/codex.exe";
const PACKAGE_ENV = { CODEX_MANAGED_BY_NPM: "1" };

/** The daemon's answer for a ready copy: the route, the session, and the native the host runs from. */
function readyWith(native: Record<string, unknown>): DaemonReply {
  return {
    status: 200,
    body: {
      status: "ready",
      text: "",
      socketUrl: SOCKET,
      sessionId: NATIVE,
      ...native
    }
  };
}

const READY = readyWith({ nativePath: NATIVE_PATH, packageEnv: PACKAGE_ENV });

const RESOLVED: ThreadResolution = { ok: true, threadId: THREAD };

function refusedWith(reason: string, status = 409): DaemonReply {
  return { status, body: { status: "blocked", reason } };
}

const NO_FILES = {
  readRuntime: async () => undefined,
  readText: async () => undefined,
  dirExists: () => false
};

/**
 * Runs the command with a scripted daemon, thread reader, spawn and interrupt guard. It records what reached each of
 * them, in order, in `events`.
 */
async function runWith(overrides: {
  reply?: DaemonReply;
  client?: ReturnType<typeof fakeClient>;
  end?: NativeEnd;
  values?: Record<string, string>;
  thread?: ThreadResolution;
  threadRefs?: string[];
}) {
  const lines: string[] = [];
  const warnings: string[] = [];
  const events: string[] = [];
  const spawned: { file: string; args: string[]; env: NodeJS.ProcessEnv }[] =
    [];
  const client =
    overrides.client ??
    fakeClient({
      sessions: { status: 200, body: {} },
      codexCopy: overrides.reply ?? READY
    });
  const deps: CodexOpenDeps = {
    env: { MARC_TOKEN: "test-token" },
    daemonFiles: NO_FILES,
    createClient: () => client,
    spawnNative: async (file, args, env) => {
      events.push("spawn");
      spawned.push({ file, args, env });
      return overrides.end ?? { kind: "exited", code: 0 };
    },
    resolveThread: async (_root, reference) => {
      overrides.threadRefs?.push(reference);
      return overrides.thread ?? RESOLVED;
    },
    interrupts: {
      ignore: () => {
        events.push("ignore");
        return () => {
          events.push("restore");
        };
      }
    }
  };
  const code = await runCodexOpenCommand(
    overrides.values ?? VALUES,
    {
      print: (line) => lines.push(line),
      writeWarning: (line) => warnings.push(line)
    },
    deps
  );
  return { code, lines, warnings, spawned, client, events };
}

test("a ready copy runs the native client with the host socket, the session and the workspace", async () => {
  const run = await runWith({ end: { kind: "exited", code: 3 } });
  assert.equal(run.code, 3);
  assert.equal(run.spawned.length, 1);
  assert.equal(run.spawned[0].file, "C:/codex/codex.exe");
  assert.deepEqual(run.spawned[0].args, [
    "--cd",
    resolveWorkspace(WORKSPACE),
    "--remote",
    SOCKET,
    "resume",
    NATIVE
  ]);
  assert.equal(run.spawned[0].env.CODEX_MANAGED_BY_NPM, "1");
  assert.equal(run.spawned[0].env.MARC_TOKEN, undefined);
  assert.deepEqual(run.warnings, []);
  assert.deepEqual(run.lines, []);
});

test("the copy asks the daemon for the workspace's route, with the profile and never the token", async () => {
  const run = await runWith({});
  const call = run.client.calls.find((item) => item.method === "codexCopy");
  assert.deepEqual(call?.body, {
    workspaceId: workspaceInfoFor(resolveWorkspace(WORKSPACE)).id,
    threadId: THREAD,
    profile: PROFILE
  });
  assert.equal(JSON.stringify(run.lines).includes("test-token"), false);
});

test("the thread reference is resolved as marc open resolves it, and the daemon gets the full ID", async () => {
  const refs: string[] = [];
  const run = await runWith({
    values: { ...VALUES, thread: SUFFIX },
    threadRefs: refs
  });
  assert.equal(run.code, 0);
  assert.deepEqual(refs, [SUFFIX]);
  const call = run.client.calls.find((item) => item.method === "codexCopy");
  assert.equal((call?.body as { threadId: string }).threadId, THREAD);
});

test("a thread the workspace does not have is refused before any daemon call", async () => {
  const run = await runWith({
    thread: {
      ok: false,
      error: { code: "thread_not_found", message: "not found" }
    }
  });
  assert.equal(run.code, 1);
  assert.equal(run.spawned.length, 0);
  assert.equal(
    run.client.calls.some((item) => item.method === "codexCopy"),
    false
  );
  assert.match(run.warnings[0] ?? "", /not found in the workspace/);
});

test("the native client is spawned with no shell and its exit code is passed on", async () => {
  const end = await spawnNative(process.execPath, ["-e", "process.exit(7)"], {
    ...process.env
  });
  assert.deepEqual(end, { kind: "exited", code: 7 });
});

test("a native client that cannot be found reports its spawn error code", async () => {
  const end = await spawnNative(
    path.join(os.tmpdir(), "marc-no-such-codex-binary.exe"),
    [],
    { ...process.env }
  );
  assert.equal(end.kind, "spawn_error");
  assert.equal((end as { code?: string }).code, "ENOENT");
});

test("the interrupts are ignored while the native client runs, and restored when it ends", async () => {
  const run = await runWith({ end: { kind: "exited", code: 0 } });
  assert.deepEqual(run.events, ["ignore", "spawn", "restore"]);
});

test("the interrupts are restored also when the native client does not start", async () => {
  const run = await runWith({ end: { kind: "spawn_error", code: "ENOENT" } });
  assert.deepEqual(run.events, ["ignore", "spawn", "restore"]);
});

test("the interrupt guard holds its listeners only until its restore runs", () => {
  const before = process.listenerCount("SIGINT");
  const restore = ignoreInterrupts();
  assert.equal(process.listenerCount("SIGINT"), before + 1);
  restore();
  assert.equal(process.listenerCount("SIGINT"), before);
});

test("a session with no Codex id yet is refused with its own sentence, and nothing starts", async () => {
  const run = await runWith({ reply: refusedWith("no_native_session") });
  assert.equal(run.code, 1);
  assert.equal(run.spawned.length, 0);
  assert.match(run.warnings[0] ?? "", /no Codex id yet/);
});

test("a session already resumed by a Codex process is refused with the sentence of that case", async () => {
  const run = await runWith({ reply: refusedWith("resume_process_found") });
  assert.equal(run.code, 1);
  assert.equal(run.spawned.length, 0);
  assert.match(run.warnings[0] ?? "", /A Codex process was started/);
});

test("a host that does not answer is refused with its own sentence, not a raw error", async () => {
  const run = await runWith({
    reply: {
      status: 409,
      body: { status: "unavailable", reason: "host_not_responding" }
    }
  });
  assert.equal(run.code, 1);
  assert.equal(run.spawned.length, 0);
  assert.match(run.warnings[0] ?? "", /not responding/);
  assert.doesNotMatch(run.warnings[0] ?? "", /host_not_responding/);
});

test("codex-open spawns the native the daemon gave, with the daemon's variables, and never resolves Codex itself", async () => {
  const daemonNative = "C:/daemon/codex/codex.exe";
  const run = await runWith({
    reply: readyWith({
      nativePath: daemonNative,
      packageEnv: { CODEX_MANAGED_BY_NPM: "2" }
    })
  });
  assert.equal(run.code, 0);
  assert.equal(run.spawned[0].file, daemonNative);
  assert.equal(run.spawned[0].env.CODEX_MANAGED_BY_NPM, "2");
  assert.equal("resolve" in productionCodexOpenDeps(), false);
});

test("a daemon that gives no Codex location is refused with its fixed sentence, and nothing starts", async () => {
  const run = await runWith({ reply: readyWith({}) });
  assert.equal(run.code, 1);
  assert.equal(run.spawned.length, 0);
  assert.match(
    run.warnings[0] ?? "",
    /did not give the location of the Codex client/
  );
});

test("a Codex that does not start names its error code, and no shell runs", async () => {
  const run = await runWith({ end: { kind: "spawn_error", code: "ENOENT" } });
  assert.equal(run.code, 1);
  assert.match(run.warnings[0] ?? "", /did not start \(ENOENT\)/);
});

test("a command without its thread is refused as bad input, before any daemon call", async () => {
  const run = await runWith({
    values: {
      workspace: WORKSPACE,
      profile: PROFILE,
      "daemon-url": "http://127.0.0.1:9"
    }
  });
  assert.equal(run.code, 1);
  assert.equal(run.spawned.length, 0);
  assert.equal(
    run.client.calls.some((item) => item.method === "codexCopy"),
    false
  );
  assert.match(run.warnings[0] ?? "", /command input is not valid/);
});

test("a daemon out of reach is refused before any route call or spawn", async () => {
  const run = await runWith({ client: unreachableClient() });
  assert.equal(run.code, 1);
  assert.equal(run.spawned.length, 0);
  assert.match(run.warnings[0] ?? "", /mARC daemon is not reachable/);
  assert.doesNotMatch(run.warnings[0] ?? "", /ECONNREFUSED/);
});
