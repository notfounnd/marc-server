import assert from "node:assert/strict";
import test from "node:test";
import { codexRemoteCommandFor } from "../src/core/agent-launch.js";
import { buildOpenCommand } from "../src/mcp/listening-command.js";
import { DEFAULT_DAEMON_URL } from "../src/daemon/config.js";
import { checkEndpoint } from "../src/daemon/codex-host-endpoint.js";
import { launchPart, type LaunchInput } from "../src/daemon/session-launch.js";
import type { OpenServices } from "../src/daemon/session-views.js";
import type {
  SessionBinding,
  SlotStateName
} from "../src/core/session-slots.js";
import type { AgentProfileSummary, WorkspaceInfo } from "../src/core/types.js";

const WORKSPACE = { id: "ws-copy", rootPath: "C:/unused" } as WorkspaceInfo;
const NATIVE_ID = "019f2a3b-1c2d-7e4f-8a9b-0c1d2e3f4a5b";
const SOCKET = "unix://C:/state/codex-host/0123456789abcdef/app.sock";
const ROOT = "C:/Projetos/marc";

const SERVER_RUNTIME = {
  execPath: "C:/Tools/node.exe",
  execArgv: [],
  script: "C:/Projetos/marc/dist/cli.js"
};

function services(codexCopyMode?: "no-daemon" | "remote"): OpenServices {
  return {
    dataDir: "C:/unused",
    daemonUrl: () => "http://127.0.0.1:4187",
    marcRuntime: () => SERVER_RUNTIME,
    codexCopyMode
  } as unknown as OpenServices;
}

function codexInput(
  state: SlotStateName,
  binding: Partial<SessionBinding>
): LaunchInput {
  const profile = {
    id: "codex-software-architect",
    role: "architect",
    model: "gpt-6.1-sol",
    client: "codex",
    description: "Codex architect for the remote copy test."
  } as AgentProfileSummary;
  const bound = {
    nativeSessionId: NATIVE_ID,
    owner: {},
    ...binding
  } as SessionBinding;
  return {
    profile,
    state: { state, details: {} } as LaunchInput["state"],
    posted: true,
    binding: bound
  };
}

test("the remote resume line is the exact form the native remote was proven with", () => {
  assert.equal(
    codexRemoteCommandFor(SOCKET, NATIVE_ID, ROOT),
    `codex --cd "${ROOT}" --remote "${SOCKET}" resume ${NATIVE_ID}`
  );
});

test("the remote resume line names the workspace folder before resume, with a space kept whole", () => {
  const line = codexRemoteCommandFor(SOCKET, NATIVE_ID, "C:/Meus Projetos/x");
  assert.equal(
    line.startsWith('codex --cd "C:/Meus Projetos/x" --remote '),
    true
  );
  assert.equal(line.endsWith(` resume ${NATIVE_ID}`), true);
});

const UNSAFE_PATHS = [
  "C:/state/a$b/app.sock",
  'C:/state/a"b/app.sock',
  "C:/state/a`b/app.sock",
  "C:/state/a%b/app.sock"
];

for (const path of UNSAFE_PATHS) {
  test(`an endpoint with a character the copied line cannot quote is refused: ${path}`, () => {
    assert.deepEqual(checkEndpoint(path), {
      status: "refused",
      reason: "endpoint_path_unsafe"
    });
  });
}

test("an endpoint with plain characters is accepted", () => {
  assert.deepEqual(checkEndpoint("C:/state/app.sock"), {
    status: "ok",
    endpoint: "C:/state/app.sock"
  });
});

test("no-daemon keeps the variant that runs without the shared server, unchanged", () => {
  const part = launchPart(
    services("no-daemon"),
    WORKSPACE,
    "thread-1",
    codexInput("ended", {})
  );
  assert.deepEqual(part.copyCommand, {
    text: `codex --cd "C:/unused" --no-daemon --enable wake_on_agent_messages resume ${NATIVE_ID}`
  });
  assert.equal(part.copyRemote, undefined);
});

test("with no copy mode given, the copy is the variant that runs without the shared server", () => {
  const part = launchPart(
    services(),
    WORKSPACE,
    "thread-1",
    codexInput("ended", {})
  );
  assert.equal(
    part.copyCommand?.text.startsWith(
      `codex --cd "${WORKSPACE.rootPath}" --no-daemon`
    ),
    true
  );
});

test("remote mode carries no text: an ended session gets the remote copy, and its line is built on click", () => {
  const part = launchPart(
    services("remote"),
    WORKSPACE,
    "thread-1",
    codexInput("ended", {})
  );
  assert.ok(part.copyRemote !== undefined);
  assert.match(
    part.copyRemote.shell,
    /^'C:\/Tools\/node\.exe' 'C:\/Projetos\/marc\/dist\/cli\.js' 'codex-open' '--workspace' 'C:\/unused' '--thread' 'thread-1' '--profile' '/
  );
  assert.equal(part.copyCommand, undefined);
});

test("the remote line runs with the server's runtime and off-default paths, quoted as marc open quotes them", () => {
  const server = {
    dataDir: "D:/marc-data",
    daemonUrl: () => "http://127.0.0.1:4999",
    marcRuntime: () => SERVER_RUNTIME,
    codexCopyMode: "remote"
  } as unknown as OpenServices;
  const part = launchPart(
    server,
    { id: "ws-copy", rootPath: ROOT } as WorkspaceInfo,
    "thread-1",
    codexInput("ended", {})
  );
  const openLine = buildOpenCommand({
    runtime: SERVER_RUNTIME,
    workspaceRoot: ROOT,
    threadId: "thread-1",
    profile: "codex-software-architect",
    dataDir: "D:/marc-data",
    daemonUrl: "http://127.0.0.1:4999",
    defaultDaemonUrl: DEFAULT_DAEMON_URL,
    newSession: false
  });
  assert.ok(part.copyRemote !== undefined);
  // The same words and quotes as marc open, with its subcommand, and no --new.
  assert.equal(
    part.copyRemote.shell,
    openLine.shell.replace("'open'", "'codex-open'")
  );
  assert.equal(part.copyRemote.argv[0], SERVER_RUNTIME.execPath);
  assert.ok(!part.copyRemote.argv.includes("--new"));
  assert.ok(part.copyRemote.argv.includes("--data-dir"));
  assert.ok(part.copyRemote.argv.includes("--daemon-url"));
});

test("remote mode offers no copy for a session that is not ended", () => {
  const part = launchPart(
    services("remote"),
    WORKSPACE,
    "thread-1",
    codexInput("online", {})
  );
  assert.deepEqual(part, {});
});

test("a Codex id not yet named stays blocked in both modes", () => {
  for (const mode of ["no-daemon", "remote"] as const) {
    const part = launchPart(
      services(mode),
      WORKSPACE,
      "thread-1",
      codexInput("ended", { nativeSessionPending: true })
    );
    assert.deepEqual(part, { copyBlockedReason: "native_session_pending" });
  }
});
