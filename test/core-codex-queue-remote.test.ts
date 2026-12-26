import assert from "node:assert/strict";
import { test } from "node:test";
import {
  queueListeningOf,
  type QueueListeningInput
} from "../src/core/codex-queue-listening.js";
import { remoteOf, resumeSessionIdOf } from "../src/core/codex-command-line.js";
import {
  parseCodexProcessRows,
  type CodexNativeFact,
  type CodexProcessesRead,
  type ProcessRow
} from "../src/core/process-table.js";

const NATIVE = "019f2a3b-1c2d-7e4f-8a9b-0c1d2e3f4a7d";
const WS = "C:\\Projetos\\marc";
const SOCK =
  "unix://C:/Users/junior/AppData/Local/marc/h/27e31d77d07e38ef/app.sock";
const CODEX = '"C:\\Users\\junior\\.nodejs\\codex.exe"';

/** The TUI of the copied remote line: the workspace option comes before --remote, as the bench shows. */
const REMOTE_TUI = `${CODEX} --cd ${WS} --remote ${SOCK} resume ${NATIVE}`;
/** The host's app server and its proxy: native codex processes with no session and no TUI. */
const APP_SERVER = `${CODEX} app-server --listen ${SOCK}`;
const PROXY = `${CODEX} app-server proxy --sock ${SOCK}`;

const TUI_OWNER = { clientPid: 700, clientStartedAt: 6000 };
const APP_OWNER = { clientPid: 690, clientStartedAt: 5900 };
const PROXY_OWNER = { clientPid: 695, clientStartedAt: 5950 };
const LAUNCHER_OWNER = { clientPid: 600, clientStartedAt: 5800 };

type AvailableRead = Extract<CodexProcessesRead, { status: "available" }>;

/** One candidate line in the shape the host reader writes: pid, start, image, readable, command line in base64. */
function rowOf(pid: number, startedAt: number, commandLine: string): string {
  const encoded = Buffer.from(commandLine, "utf8").toString("base64");
  return [pid, startedAt, "codex.exe", "1", encoded].join("\t");
}

function readingOf(lines: string[]): AvailableRead {
  const read = parseCodexProcessRows(lines.join("\n"));
  assert.equal(read.status, "available");
  return read as AvailableRead;
}

function inputOf(
  natives: CodexNativeFact[] | undefined,
  owner: { clientPid?: number; clientStartedAt?: number },
  table?: ProcessRow[]
): QueueListeningInput {
  return {
    policyEnabled: true,
    sameHost: true,
    client: "codex",
    nativeSessionId: NATIVE,
    nativePending: false,
    owner,
    natives,
    table,
    turnRunning: false
  };
}

test("the parser reads the remote after --cd, the resume of the copied TUI, and no session of the app server", () => {
  assert.equal(remoteOf(REMOTE_TUI), SOCK);
  assert.equal(resumeSessionIdOf(REMOTE_TUI), NATIVE);
  const read = readingOf([rowOf(690, 5900, APP_SERVER)]);
  assert.deepEqual(read.resumes, []);
  assert.deepEqual(read.natives, [{ pid: 690, startedAt: 5900, notTui: true }]);
});

test("a remote TUI is no queue listener, whichever process the binding records as its owner", () => {
  const read = readingOf([
    rowOf(700, 6000, REMOTE_TUI),
    rowOf(690, 5900, APP_SERVER),
    rowOf(695, 5950, PROXY)
  ]);
  for (const owner of [TUI_OWNER, APP_OWNER, PROXY_OWNER, LAUNCHER_OWNER]) {
    assert.equal(queueListeningOf(inputOf(read.natives, owner)), false);
  }
});

test("a remote leaf with the app server and its proxy, and no owner row, is no queue listener", () => {
  const read = readingOf([
    rowOf(700, 6000, REMOTE_TUI),
    rowOf(690, 5900, APP_SERVER),
    rowOf(695, 5950, PROXY)
  ]);
  assert.equal(queueListeningOf(inputOf(read.natives, {})), false);
});

test("a native launcher that carries --remote over a plain leaf is a remote chain, so no queue listener", () => {
  const read = readingOf([
    rowOf(800, 7000, `${CODEX} --remote ${SOCK} resume ${NATIVE}`),
    rowOf(801, 7100, `${CODEX} resume ${NATIVE}`)
  ]);
  const table: ProcessRow[] = [
    { pid: 800, ppid: 1, startedAt: 7000 },
    { pid: 801, ppid: 800, startedAt: 7100 }
  ];
  assert.equal(queueListeningOf(inputOf(read.natives, {}, table)), false);
});

test("a plain TUI opened by hand still listens through its own pid, with or without a resume", () => {
  const bare = readingOf([rowOf(700, 6000, `${CODEX} --cd ${WS}`)]);
  assert.equal(queueListeningOf(inputOf(bare.natives, TUI_OWNER)), true);
  const resumed = readingOf([
    rowOf(700, 6000, `${CODEX} --cd ${WS} resume ${NATIVE}`)
  ]);
  assert.equal(queueListeningOf(inputOf(resumed.natives, TUI_OWNER)), true);
});
