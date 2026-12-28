import assert from "node:assert/strict";
import test from "node:test";
import { parseCodexProcessRows } from "../src/core/process-table.js";
import {
  bootTimeSecondsOf,
  codexRowsOfProc,
  imageOfComm,
  parseCmdline,
  parseProcStat,
  pidsOf,
  readLinuxProcessRows,
  type ProcPort
} from "../src/core/linux-proc.js";

/** A `/proc/<pid>/stat` line: the fields after the command name are given, the name may hold spaces and brackets. */
function statLine(
  pid: number,
  comm: string,
  ppid: number,
  starttime: number
): string {
  const fields = [
    "S",
    String(ppid),
    ...Array.from({ length: 17 }, () => "0"),
    String(starttime)
  ];
  return `${pid} (${comm}) ${fields.join(" ")} 0 0 0 0 0`;
}

const STAT_ROWS: Array<
  [
    string,
    string,
    { ppid: number; comm: string; starttime: number } | undefined
  ]
> = [
  [
    "a plain name",
    statLine(42, "claude", 7, 9001),
    { ppid: 7, comm: "claude", starttime: 9001 }
  ],
  [
    "a name with spaces and a parenthesis",
    statLine(43, "my (weird) app", 8, 12),
    { ppid: 8, comm: "my (weird) app", starttime: 12 }
  ],
  [
    "a name that ends in a space",
    statLine(44, "node ", 9, 77),
    { ppid: 9, comm: "node ", starttime: 77 }
  ],
  ["a text without the name", "42 claude S 1 0 0", undefined],
  [
    "a text with a non-numeric parent",
    statLine(45, "node", 0, 3).replace(" 0 ", " x "),
    undefined
  ]
];

for (const [name, text, expected] of STAT_ROWS) {
  test(`proc stat: ${name}`, () => {
    assert.deepEqual(parseProcStat(text), expected);
  });
}

const CMDLINE_ROWS: Array<[string, string, string[]]> = [
  [
    "NUL separated arguments with the trailing NUL",
    "node\0/a/cli.js\0--x\0",
    ["node", "/a/cli.js", "--x"]
  ],
  ["an empty argument in the middle is kept", "node\0\0x\0", ["node", "", "x"]],
  ["an empty command line has no arguments", "", []]
];

for (const [name, text, expected] of CMDLINE_ROWS) {
  test(`proc cmdline: ${name}`, () => {
    assert.deepEqual(parseCmdline(text), expected);
  });
}

const COMM_ROWS: Array<[string, string]> = [
  ["claude", "claude"],
  ["Node.EXE", "node"],
  [" bun ", "bun"]
];

for (const [comm, expected] of COMM_ROWS) {
  test(`proc image: ${JSON.stringify(comm)}`, () => {
    assert.equal(imageOfComm(comm), expected);
  });
}

test("boot time is the btime line of proc stat", () => {
  assert.equal(
    bootTimeSecondsOf("cpu 1 2 3\nbtime 1767000000\nprocesses 9\n"),
    1767000000
  );
});

test("a proc stat without btime has no boot time", () => {
  assert.equal(bootTimeSecondsOf("cpu 1 2 3\n"), undefined);
});

test("only numeric directory names are pids", () => {
  assert.deepEqual(pidsOf(["1", "self", "42", "sys", "7x"]), [1, 42]);
});

function fakeProc(
  files: Record<string, string>,
  dirs: string[] | undefined
): ProcPort {
  return {
    readText: async (path) => files[path],
    readLink: async () => undefined,
    listDir: async () => dirs
  };
}

test("the Linux process table is one row per pid, with its start in epoch milliseconds", async () => {
  const port = fakeProc(
    {
      "/proc/stat": "btime 1000\n",
      "/proc/10/stat": statLine(10, "init", 0, 50),
      "/proc/11/stat": statLine(11, "claude", 10, 150)
    },
    ["10", "11", "self"]
  );
  const read = await readLinuxProcessRows(port);
  assert.deepEqual(read, {
    status: "available",
    rows: [
      { pid: 10, ppid: 0, startedAt: 1000 * 1000 + 500 },
      { pid: 11, ppid: 10, startedAt: 1000 * 1000 + 1500 }
    ]
  });
});

test("a process that vanishes during the listing has no row, and the others remain", async () => {
  const port = fakeProc(
    {
      "/proc/stat": "btime 1000\n",
      "/proc/12/stat": statLine(12, "node", 1, 5)
    },
    ["12", "13"]
  );
  const read = await readLinuxProcessRows(port);
  assert.deepEqual(read, {
    status: "available",
    rows: [{ pid: 12, ppid: 1, startedAt: 1000 * 1000 + 50 }]
  });
});

test("an unreadable proc listing is unavailable with a fixed reason", async () => {
  const read = await readLinuxProcessRows(
    fakeProc({ "/proc/stat": "btime 1000\n" }, undefined)
  );
  assert.deepEqual(read, { status: "unavailable", reason: "proc_unreadable" });
});

const RESUME_ID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

test("the Codex candidates of proc carry the argv of each process, joined as ps printed it", async () => {
  const port = fakeProc(
    {
      "/proc/stat": "btime 1000\n",
      "/proc/20/stat": statLine(20, "codex", 1, 50),
      "/proc/20/cmdline": `/usr/bin/codex\0resume\0${RESUME_ID}\0`,
      "/proc/21/stat": statLine(21, "kthreadd", 0, 7),
      "/proc/21/cmdline": ""
    },
    ["20", "21", "self"]
  );
  const text = await codexRowsOfProc(port);
  const rows = (text ?? "").split("\n").map((line) => line.split("\t"));
  assert.deepEqual(
    rows.map((row) => row.slice(0, 4)),
    [
      ["20", "1000500", "codex", "1"],
      ["21", "1000070", "", "0"]
    ]
  );
});

test("a Codex native read from proc resumes its session, and a native with no readable argv is unavailable", () => {
  const resumed = parseCodexProcessRows(
    `20\t1000500\tcodex\t1\t${Buffer.from(`codex resume ${RESUME_ID}`).toString("base64")}`
  );
  const unreadable = parseCodexProcessRows("22\t1000500\tcodex\t0\t");
  assert.equal(resumed.status, "available");
  assert.match(JSON.stringify(resumed), new RegExp(RESUME_ID));
  assert.equal(unreadable.status, "unavailable");
});

test("the Codex candidates of an unreadable proc listing are undefined", async () => {
  assert.equal(
    await codexRowsOfProc(
      fakeProc({ "/proc/stat": "btime 1000\n" }, undefined)
    ),
    undefined
  );
});
