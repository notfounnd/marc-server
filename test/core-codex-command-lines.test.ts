import assert from "node:assert/strict";
import test from "node:test";
import {
  parseCodexProcessRows,
  type CodexProcessesRead
} from "../src/core/process-table.js";
import { resumeSessionIdOf } from "../src/core/codex-command-line.js";
import { codexRowsOfPosix } from "../src/daemon/process-table-os.js";
import {
  codexRemoteCommandFor,
  codexResumeCommand
} from "../src/core/agent-launch.js";
import { deriveCodexSlotState } from "../src/core/session-state-codex.js";
import type {
  PresenceSources,
  SessionBinding
} from "../src/core/session-slots.js";

const UUID = "019f2a3b-1c2d-7e4f-8a9b-0c1d2e3f4a5b";

/** The interactive-resume detector reads one command line and names the session it resumes, if any. */
const RESUMES: Array<{
  name: string;
  commandLine: string;
  expected: string | undefined;
}> = [
  {
    name: "the native executable with a quoted path resumes its session",
    commandLine: `"C:\\Program Files\\Codex\\codex.exe" --no-daemon resume ${UUID}`,
    expected: UUID
  },
  {
    name: "the enable option takes its value, so the resume is still found",
    commandLine: `codex.exe --no-daemon --enable wake_on_agent_messages resume ${UUID}`,
    expected: UUID
  },
  {
    name: "the workspace folder given with --cd is a value, so the resume is still found",
    commandLine: `codex.exe --cd "C:\\Projetos\\marc" --no-daemon --enable wake_on_agent_messages resume ${UUID}`,
    expected: UUID
  },
  {
    name: "a workspace folder with a space, in quotes, is one value of --cd",
    commandLine: `codex.exe --cd "C:\\Meus Projetos\\x" --no-daemon --enable wake_on_agent_messages resume ${UUID}`,
    expected: UUID
  },
  {
    name: "a folder named like a command is still only the value of --cd",
    commandLine: `codex.exe --cd "C:\\resume" --no-daemon resume ${UUID}`,
    expected: UUID
  },
  {
    name: "the required MCP setting given with -c is a value, so the resume is still found",
    commandLine: `codex.exe --cd "C:\\Meus Projetos\\x" --no-daemon --enable wake_on_agent_messages resume ${UUID}`,
    expected: UUID
  },
  {
    name: "the remote form with a workspace folder that has a space resumes its session",
    commandLine: `codex.exe --cd "C:\\Meus Projetos\\x" --remote "unix://C:/state/app.sock" resume ${UUID}`,
    expected: UUID
  },
  {
    name: "a remote endpoint given as a separate value",
    commandLine: `codex.exe --remote "C:/state/app.sock" resume ${UUID}`,
    expected: UUID
  },
  {
    name: "a remote endpoint given with an equals sign",
    commandLine: `codex.exe --remote=C:/state/app.sock resume ${UUID}`,
    expected: UUID
  },
  {
    name: "a config value with quotes is one argument",
    commandLine: `codex.exe -c model="gpt-x" resume ${UUID}`,
    expected: UUID
  },
  {
    name: "the exec subcommand is not an interactive resume",
    commandLine: `codex.exe exec resume ${UUID}`,
    expected: undefined
  },
  {
    name: "the queue subcommand is not a resume",
    commandLine: `codex.exe queue --thread thread-1 ${UUID}`,
    expected: undefined
  },
  {
    name: "a prompt that quotes the resume text is not a resume",
    commandLine: `codex.exe "resume ${UUID}"`,
    expected: undefined
  },
  {
    name: "a resume without a session names none",
    commandLine: "codex.exe --no-daemon resume",
    expected: undefined
  },
  {
    name: "a resume of the last session names none",
    commandLine: "codex.exe resume --last",
    expected: undefined
  },
  {
    name: "a session that is not a UUID is no session",
    commandLine: "codex.exe resume not-a-session",
    expected: undefined
  },
  {
    name: "the npm launcher script is not the native executable",
    commandLine: `node C:\\npm\\codex.js --no-daemon resume ${UUID}`,
    expected: undefined
  },
  {
    name: "a UUID given as an option value is not a session",
    commandLine: `codex.exe -m ${UUID} resume`,
    expected: undefined
  }
];

for (const row of RESUMES) {
  test(`resume detector: ${row.name}`, () => {
    assert.equal(resumeSessionIdOf(row.commandLine), row.expected);
  });
}

/** The lines the Copy action gives are read back as the resume of their session, folder with a space included. */
for (const root of ["C:\\Projetos\\marc", "C:\\Meus Projetos\\x"]) {
  test(`the copied Codex lines name their session with the folder ${root}`, () => {
    const lines = [
      codexResumeCommand(UUID, root),
      codexRemoteCommandFor("unix://C:/state/app.sock", UUID, root)
    ];
    for (const line of lines) {
      assert.equal(resumeSessionIdOf(line), UUID);
    }
  });
}

const encoded = (text: string): string =>
  Buffer.from(text, "utf8").toString("base64");

/** One candidate line of the listing: pid, start, image, a readability flag, and the command line in base64. */
const readableRow = (
  pid: number,
  startedAt: string,
  image: string,
  commandLine: string
): string => [pid, startedAt, image, "1", encoded(commandLine)].join("\t");

const unreadableRow = (pid: number, startedAt: string, image: string): string =>
  [pid, startedAt, image, "0", ""].join("\t");

const NATIVE_START = "1795017131280";
const NATIVE_ROW = { pid: 8560, startedAt: Number(NATIVE_START) };
type AvailableRead = Extract<CodexProcessesRead, { status: "available" }>;
const LAUNCHER_START = "1795017131227";
const NATIVE_LINE = `"C:\\Program Files\\Codex\\codex.exe" --no-daemon resume ${UUID}`;
const LAUNCHER_LINE = `node C:\\npm\\codex.js --no-daemon resume ${UUID}`;

test("an npm chain of launcher and native counts as one resume, the native", () => {
  const output = [
    readableRow(744, LAUNCHER_START, "node.exe", LAUNCHER_LINE),
    readableRow(8560, NATIVE_START, "codex.exe", NATIVE_LINE),
    unreadableRow(2000, "1795017100000", "cmd.exe")
  ].join("\n");
  const read = parseCodexProcessRows(output);
  assert.deepEqual(read, {
    status: "available",
    resumes: [
      { pid: 8560, startedAt: Number(NATIVE_START), nativeSessionId: UUID }
    ],
    natives: [{ ...NATIVE_ROW, nativeSessionId: UUID }]
  });
});

test("two independent native resumes of one session are both reported, so the state can conflict", () => {
  const output = [
    readableRow(8560, NATIVE_START, "codex.exe", NATIVE_LINE),
    readableRow(9000, "1795017200000", "codex.exe", NATIVE_LINE)
  ].join("\n");
  const read = parseCodexProcessRows(output);
  assert.equal(read.status === "available" && read.resumes.length, 2);
});

test("a native resume in the exec subcommand or with the UUID in a prompt is not a resume", () => {
  const output = [
    readableRow(
      8560,
      NATIVE_START,
      "codex.exe",
      `codex.exe exec resume ${UUID}`
    ),
    readableRow(8561, NATIVE_START, "codex.exe", `codex.exe "resume ${UUID}"`)
  ].join("\n");
  assert.deepEqual(parseCodexProcessRows(output), {
    status: "available",
    resumes: [],
    natives: [
      { ...NATIVE_ROW, notTui: true },
      { pid: 8561, startedAt: Number(NATIVE_START), notTui: true }
    ]
  });
});

test("an unreadable command line of a native candidate makes the reading unavailable", () => {
  const output = unreadableRow(8560, NATIVE_START, "codex.exe");
  assert.deepEqual(parseCodexProcessRows(output), {
    status: "unavailable",
    reason: "command_line_unreadable"
  });
});

test("a node process of another user with no readable command line does not change the reading", () => {
  const output = unreadableRow(744, LAUNCHER_START, "node.exe");
  assert.deepEqual(parseCodexProcessRows(output), {
    status: "available",
    resumes: [],
    natives: []
  });
});

const NOW = Date.parse("2026-11-18T12:00:00.000Z");
const RELEASED: SessionBinding = {
  workspaceId: "ws-1",
  threadId: "thread-1",
  profile: "codex-dev",
  client: "codex",
  nativeSessionId: UUID,
  hostId: "host-a",
  origin: "open",
  generation: 1,
  owner: {},
  boundAt: "2026-11-18T10:00:00.000Z",
  conflicts: [],
  endedAt: "2026-11-18T11:30:00.000Z"
};

function sourcesReading(read: CodexProcessesRead): PresenceSources {
  return {
    hostId: "host-a",
    agents: { status: "unavailable", reason: "command_failed" },
    mcpLeases: [],
    listening: false,
    hostTable: { status: "available", rows: [] },
    codexLeases: [],
    codexProcesses: read
  };
}

test("an unreadable node of another user leaves a released slot in the same state as no node at all", () => {
  const withNode = parseCodexProcessRows(
    unreadableRow(744, LAUNCHER_START, "node.exe")
  );
  const withoutNode = parseCodexProcessRows("");
  const sameState = [withNode, withoutNode].map((read) => {
    const slot = deriveCodexSlotState(RELEASED, sourcesReading(read), NOW);
    return { state: slot.state, reason: slot.details.reason };
  });
  assert.deepEqual(sameState, [
    { state: "ended", reason: "released" },
    { state: "ended", reason: "released" }
  ]);
});

test("an unreadable native of the same session still makes the released slot unknown, never free", () => {
  const read = parseCodexProcessRows(
    unreadableRow(8560, NATIVE_START, "codex.exe")
  );
  const slot = deriveCodexSlotState(RELEASED, sourcesReading(read), NOW);
  assert.equal(slot.state, "unknown");
  assert.equal(slot.details.reason, "command_line_unreadable");
});

test("an unreadable process that is not a Codex candidate does not change the reading", () => {
  const output = [
    unreadableRow(2000, "1795017100000", "cmd.exe"),
    readableRow(8560, NATIVE_START, "codex.exe", NATIVE_LINE)
  ].join("\n");
  assert.equal(parseCodexProcessRows(output).status, "available");
});

test("a native resume whose start cannot be read makes the reading unavailable", () => {
  const output = readableRow(8560, "", "codex.exe", NATIVE_LINE);
  assert.deepEqual(parseCodexProcessRows(output), {
    status: "unavailable",
    reason: "process_start_unreadable"
  });
});

test("a malformed line makes the whole reading unavailable", () => {
  assert.deepEqual(parseCodexProcessRows("8560 not-a-row"), {
    status: "unavailable",
    reason: "invalid_output"
  });
});

test("a resume fact carries only its pid, its start and its session, never the command line", () => {
  const read = parseCodexProcessRows(
    readableRow(8560, NATIVE_START, "codex.exe", NATIVE_LINE)
  );
  assert.deepEqual((read as AvailableRead).resumes, [
    { pid: 8560, startedAt: Number(NATIVE_START), nativeSessionId: UUID }
  ]);
});

test("the posix listing turns ps lines into the same candidate rows", () => {
  const stdout = [
    `  4242 Tue Nov 18 12:00:00 2026 /usr/bin/codex --no-daemon resume ${UUID}`,
    "    17 Tue Nov 18 11:00:00 2026 /usr/bin/bash",
    "     9 Tue Nov 18 10:00:00 2026"
  ].join("\n");
  const read = parseCodexProcessRows(codexRowsOfPosix(stdout));
  assert.deepEqual((read as AvailableRead).resumes, [
    {
      pid: 4242,
      startedAt: Date.parse("Tue Nov 18 12:00:00 2026"),
      nativeSessionId: UUID
    }
  ]);
});

test("a posix line that does not match the listing makes the reading unavailable", () => {
  const read = parseCodexProcessRows(codexRowsOfPosix("garbage"));
  assert.deepEqual(read, { status: "unavailable", reason: "invalid_output" });
});
