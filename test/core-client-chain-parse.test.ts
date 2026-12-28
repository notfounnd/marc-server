import assert from "node:assert/strict";
import test from "node:test";
import type { ChainReading } from "../src/core/client-ancestor.js";
import {
  darwinTableOf,
  readClientChainOs,
  type CommandRunner
} from "../src/core/client-chain-os.js";
import { parseWindowsChain } from "../src/core/client-chain-windows.js";
import type { ProcPort } from "../src/core/linux-proc.js";

/** A proc port with no file at all: the Windows and macOS readers never read `/proc`. */
const NO_PROC: ProcPort = {
  readText: async () => undefined,
  readLink: async () => undefined,
  listDir: async () => undefined
};

const WINDOWS_OUTPUT = [
  "300\t200\t9000\tother",
  "200\t150\t8000\tother",
  "150\t1\t500\tclaude",
  "1\t0\t1\tother",
  "end\troot"
].join("\n");

const WINDOWS_ROWS: Array<[string, string, ChainReading["status"]]> = [
  ["a complete walk parses", WINDOWS_OUTPUT, "available"],
  [
    "a walk without its end line is unavailable",
    WINDOWS_OUTPUT.replace("end\troot", ""),
    "unavailable"
  ],
  [
    "a row with an unknown kind is unavailable",
    WINDOWS_OUTPUT.replace("claude\n", "maybe\n"),
    "unavailable"
  ],
  [
    "a row with a non-integer pid is unavailable",
    "x\t1\t2\tother\nend\tlimit",
    "unavailable"
  ],
  [
    "a row with no start keeps the link without a start",
    "300\t200\t\tother\nend\tgone",
    "available"
  ],
  [
    "an end with an unknown reason reads as unreadable",
    "300\t200\t9\tother\nend\tmaybe",
    "available"
  ]
];

for (const [name, output, status] of WINDOWS_ROWS) {
  test(`Windows chain: ${name}`, () => {
    assert.equal(parseWindowsChain(output).status, status);
  });
}

test("Windows chain: the parsed links carry epoch starts and the walk end", () => {
  assert.deepEqual(parseWindowsChain(WINDOWS_OUTPUT), {
    status: "available",
    end: "root",
    links: [
      {
        pid: 300,
        ppid: 200,
        start: { kind: "epoch", ms: 9000 },
        kind: "other"
      },
      {
        pid: 200,
        ppid: 150,
        start: { kind: "epoch", ms: 8000 },
        kind: "other"
      },
      { pid: 150, ppid: 1, start: { kind: "epoch", ms: 500 }, kind: "claude" },
      { pid: 1, ppid: 0, start: { kind: "epoch", ms: 1 }, kind: "other" }
    ]
  });
});

test("Windows chain: one PowerShell command, encoded, returns the walk", async () => {
  const calls: Array<{ command: string; args: readonly string[] }> = [];
  const runner: CommandRunner = async (command, args) => {
    calls.push({ command, args });
    return WINDOWS_OUTPUT;
  };
  const read = await readClientChainOs(300, {
    platform: "win32",
    proc: NO_PROC,
    runner,
    levels: 8
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].command, "powershell.exe");
  assert.equal(calls[0].args.includes("-EncodedCommand"), true);
  assert.equal(read.status, "available");
});

test("Windows chain: a failed command is unavailable with a fixed reason", async () => {
  const read = await readClientChainOs(300, {
    platform: "win32",
    proc: NO_PROC,
    runner: async () => undefined,
    levels: 8
  });
  assert.deepEqual(read, { status: "unavailable", reason: "command_failed" });
});

const DARWIN_TABLE = [
  "  300   200 Sun Dec 27 10:00:00 2026 /srv/node",
  "  200     1 Sun Dec 27 09:59:00 2026 /opt/claude/bin/claude",
  "    1     0 Mon Dec  1 00:00:01 2025 /sbin/launchd"
].join("\n");

test("macOS table rows keep the lstart text and the command path", () => {
  const table = darwinTableOf(DARWIN_TABLE);
  assert.deepEqual(table.get(200), {
    ppid: 1,
    lstart: "Sun Dec 27 09:59:00 2026",
    comm: "/opt/claude/bin/claude"
  });
  assert.deepEqual(table.get(1), {
    ppid: 0,
    lstart: "Mon Dec 1 00:00:01 2025",
    comm: "/sbin/launchd"
  });
});
