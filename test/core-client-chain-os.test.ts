import assert from "node:assert/strict";
import test from "node:test";
import type { ChainReading } from "../src/core/client-ancestor.js";
import {
  readClientChainOs,
  type CommandRunner
} from "../src/core/client-chain-os.js";
import {
  BOOT,
  CLAUDE,
  CLI,
  INIT,
  linuxDeps,
  MCP,
  MCP_SERVER,
  NODE_EXE,
  type ProcSpec,
  procFs,
  SHELL,
  type ReadingShape
} from "./client-chain-fixtures.js";

/** The global install's chain under a shell: MCP node, its shell, the Claude node running the package script, init. */
const SHELL_CHAIN: Record<number, ProcSpec> = {
  [MCP]: {
    comm: "node",
    ppid: SHELL,
    starttime: 9000,
    exe: NODE_EXE,
    cmdline: `node\0${MCP_SERVER}\0`
  },
  [SHELL]: {
    comm: "sh",
    ppid: CLAUDE,
    starttime: 8000,
    exe: "/bin/sh",
    cmdline: "sh\0-c\0npx\0"
  },
  [CLAUDE]: {
    comm: "node",
    ppid: INIT,
    starttime: 500,
    exe: NODE_EXE,
    cmdline: `node\0${CLI}\0--resume\0`
  },
  [INIT]: {
    comm: "systemd",
    ppid: 0,
    starttime: 1,
    exe: "/sbin/init",
    cmdline: "init\0"
  }
};

const SHELL_READING: ChainReading = {
  status: "available",
  end: "root",
  links: [
    {
      pid: MCP,
      ppid: SHELL,
      start: { kind: "token", token: `${BOOT}:9000` },
      kind: "other"
    },
    {
      pid: SHELL,
      ppid: CLAUDE,
      start: { kind: "token", token: `${BOOT}:8000` },
      kind: "other"
    },
    {
      pid: CLAUDE,
      ppid: INIT,
      start: { kind: "token", token: `${BOOT}:500` },
      kind: "claude"
    },
    {
      pid: INIT,
      ppid: 0,
      start: { kind: "token", token: `${BOOT}:1` },
      kind: "other"
    }
  ]
};

test("Linux chain: a node client under a shell is read to the root, each link with its token and kind", async () => {
  assert.deepEqual(
    await readClientChainOs(MCP, linuxDeps(SHELL_CHAIN)),
    SHELL_READING
  );
});

test("Linux chain: the reading holds no command line text", async () => {
  const text = JSON.stringify(
    await readClientChainOs(MCP, linuxDeps(SHELL_CHAIN))
  );
  assert.doesNotMatch(text, /server\.js|cli\.js|--resume/);
});

const STATUS_ROWS: Array<
  [string, Record<number, ProcSpec>, string, string | undefined]
> = [
  ["a missing boot id is an unavailable chain", {}, "unavailable", undefined],
  [
    "a missing MCP process is an unavailable chain",
    {},
    "unavailable",
    undefined
  ],
  [
    "a parent whose stat cannot be read ends the reading as unreadable",
    {
      [MCP]: {
        comm: "node",
        ppid: 77,
        starttime: 9,
        exe: NODE_EXE,
        cmdline: "node\0x\0"
      }
    },
    "available",
    "unreadable"
  ],
  [
    "a node parent whose command line cannot be read is unknown",
    {
      [MCP]: {
        comm: "node",
        ppid: CLAUDE,
        starttime: 9,
        exe: NODE_EXE,
        cmdline: "node\0x\0"
      },
      [CLAUDE]: { comm: "node", ppid: 0, starttime: 5, exe: NODE_EXE }
    },
    "available",
    "root"
  ],
  [
    "a shell parent with an unreadable executable is unknown",
    {
      [MCP]: {
        comm: "node",
        ppid: SHELL,
        starttime: 9,
        exe: NODE_EXE,
        cmdline: "node\0x\0"
      },
      [SHELL]: { comm: "sh", ppid: 0, starttime: 5 }
    },
    "available",
    "root"
  ]
];

for (const [name, procs, status, end] of STATUS_ROWS) {
  test(`Linux chain: ${name}`, async () => {
    const read: ReadingShape = await readClientChainOs(MCP, linuxDeps(procs));
    assert.deepEqual({ status: read.status, end: read.end }, { status, end });
  });
}

test("Linux chain: an unknown parent is kept as unknown, so the classifier can stop the climb", async () => {
  const read = await readClientChainOs(
    MCP,
    linuxDeps({
      [MCP]: {
        comm: "node",
        ppid: SHELL,
        starttime: 9,
        exe: NODE_EXE,
        cmdline: "node\0x\0"
      },
      [SHELL]: { comm: "sh", ppid: 0, starttime: 5 }
    })
  );
  const shape: ReadingShape = read;
  assert.deepEqual(
    shape.links?.map((link) => link.kind),
    ["other", "unknown"]
  );
});

test("Linux chain: the walk stops at the level limit with nine links, without a root", async () => {
  const procs: Record<number, ProcSpec> = {};
  for (let index = 0; index < 10; index += 1) {
    procs[400 + index] = {
      comm: "sh",
      ppid: 401 + index,
      starttime: index + 1,
      exe: "/bin/sh",
      cmdline: "sh\0"
    };
  }
  const shape: ReadingShape = await readClientChainOs(400, linuxDeps(procs, 8));
  assert.equal(shape.end, "limit");
  assert.equal(shape.links?.length, 9);
});

const DARWIN_TABLE = [
  "  300   200 Sun Dec 27 10:00:00 2026 /srv/node",
  "  200     1 Sun Dec 27 09:59:00 2026 /opt/claude/bin/claude",
  "    1     0 Mon Dec  1 00:00:01 2025 /sbin/launchd"
].join("\n");

/** The output of each `ps` call, keyed by the command and its first two arguments. */
const COMMAND_OUTPUT = new Map<string, string>([
  ["ps -A -o", DARWIN_TABLE],
  ["ps -p 300", "node /srv/marc/dist/mcp/server.js"]
]);

test("macOS chain: a node client reads its script through ps and the claude parent is classified", async () => {
  const runner: CommandRunner = async (command, args) =>
    COMMAND_OUTPUT.get(`${command} ${args.slice(0, 2).join(" ")}`);
  const read = await readClientChainOs(300, {
    platform: "darwin",
    proc: procFs({}),
    runner,
    levels: 8
  });
  assert.deepEqual(read, {
    status: "available",
    end: "root",
    links: [
      {
        pid: 300,
        ppid: 200,
        start: { kind: "token", token: "Sun Dec 27 10:00:00 2026" },
        kind: "other"
      },
      {
        pid: 200,
        ppid: 1,
        start: { kind: "token", token: "Sun Dec 27 09:59:00 2026" },
        kind: "claude"
      },
      {
        pid: 1,
        ppid: 0,
        start: { kind: "token", token: "Mon Dec 1 00:00:01 2025" },
        kind: "other"
      }
    ]
  });
});
