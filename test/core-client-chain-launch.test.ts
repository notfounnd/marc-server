import assert from "node:assert/strict";
import test from "node:test";
import { readClientChainOs } from "../src/core/client-chain-os.js";
import {
  CLAUDE,
  CLI,
  INIT,
  linuxDeps,
  MCP,
  MCP_SERVER,
  NODE_EXE,
  type ProcSpec,
  type ReadingShape
} from "./client-chain-fixtures.js";

/** An npx run under a Claude shell: Claude, its shell, npx's node running npm's script, the MCP shell, the MCP node. */
const NPX_CHAIN: Record<number, ProcSpec> = {
  [MCP]: {
    comm: "node",
    ppid: 250,
    starttime: 9000,
    exe: NODE_EXE,
    cmdline: `node\0${MCP_SERVER}\0`
  },
  250: {
    comm: "sh",
    ppid: 240,
    starttime: 8800,
    exe: "/bin/sh",
    cmdline: "sh\0-c\0mcp\0"
  },
  240: {
    comm: "node",
    ppid: 230,
    starttime: 8600,
    exe: NODE_EXE,
    cmdline: "node\0/usr/lib/node_modules/npm/bin/npx-cli.js\0mcp\0"
  },
  230: {
    comm: "sh",
    ppid: CLAUDE,
    starttime: 8400,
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

test("Linux chain: an npx run under a Claude shell reads npm's script as other and the Claude node as claude", async () => {
  const read: ReadingShape = await readClientChainOs(MCP, linuxDeps(NPX_CHAIN));
  assert.deepEqual(
    read.links?.map((link) => link.kind),
    ["other", "other", "other", "other", "claude", "other"]
  );
  assert.equal(read.end, "root");
});

const INIT_SPEC: ProcSpec = {
  comm: "systemd",
  ppid: 0,
  starttime: 1,
  exe: "/sbin/init",
  cmdline: "init\0"
};

/** Node 26 names its main thread node-MainThread; npm exec rewrites its title and leaves no script in the command line. */
const NPM_EXEC_CHAIN: Record<number, ProcSpec> = {
  [MCP]: {
    comm: "node-MainThread",
    ppid: 250,
    starttime: 9000,
    exe: "/usr/local/bin/node",
    cmdline: `node\0${MCP_SERVER}\0`
  },
  250: {
    comm: "sh",
    ppid: 240,
    starttime: 8800,
    exe: "/bin/sh",
    cmdline: "sh\0-c\0marc-s\0"
  },
  240: {
    comm: "npm exec marc-s",
    ppid: CLAUDE,
    starttime: 8600,
    exe: "/usr/local/bin/node",
    cmdline: "npm exec marc-s\0"
  },
  [CLAUDE]: {
    comm: "node-MainThread",
    ppid: INIT,
    starttime: 500,
    exe: "/usr/local/bin/node",
    cmdline: `node\0${CLI}\0--resume\0`
  },
  [INIT]: INIT_SPEC
};

const NATIVE_CHAIN: Record<number, ProcSpec> = {
  ...NPM_EXEC_CHAIN,
  [CLAUDE]: {
    comm: "claude",
    ppid: INIT,
    starttime: 500,
    exe: "/home/u/.local/share/claude/versions/2.1.316",
    cmdline: "claude\0--resume\0"
  }
};

const CHAIN_ROWS: Array<[string, Record<number, ProcSpec>, string[]]> = [
  [
    "npx chain with node-MainThread and a rewritten npm exec title reads Claude as the node script",
    NPM_EXEC_CHAIN,
    ["other", "other", "other", "claude", "other"]
  ],
  [
    "npx chain with a native Claude reads the versioned executable as claude",
    NATIVE_CHAIN,
    ["other", "other", "other", "claude", "other"]
  ]
];

for (const [name, procs, expected] of CHAIN_ROWS) {
  test(`Linux chain: ${name}`, async () => {
    const read: ReadingShape = await readClientChainOs(MCP, linuxDeps(procs));
    assert.deepEqual(
      read.links?.map((link) => link.kind),
      expected
    );
  });
}

const MCP_SPEC: ProcSpec = {
  comm: "node-MainThread",
  ppid: CLAUDE,
  starttime: 9000,
  exe: "/usr/local/bin/node",
  cmdline: `node\0${MCP_SERVER}\0`
};

/** The chain of one link under test: the MCP process, that link, and init. */
function chainWith(link: ProcSpec): Record<number, ProcSpec> {
  return { [MCP]: MCP_SPEC, [CLAUDE]: link, [INIT]: INIT_SPEC };
}

/** Each row is one link between the MCP process and init; the link under test is the second kind. */
const LINK_ROWS: Array<[string, ProcSpec, string]> = [
  [
    "node with a -r hook before the Claude script is Claude",
    {
      comm: "node-MainThread",
      ppid: INIT,
      starttime: 500,
      exe: "/usr/local/bin/node",
      cmdline: `node\0-r\0/work/hook.js\0${CLI}\0`
    },
    "claude"
  ],
  [
    "a deleted node executable after an update is still a host",
    {
      comm: "node-MainThread",
      ppid: INIT,
      starttime: 500,
      exe: "/usr/local/bin/node (deleted)",
      cmdline: `node\0${CLI}\0`
    },
    "claude"
  ],
  [
    "npm install of the Claude Code package name is not Claude",
    {
      comm: "node",
      ppid: INIT,
      starttime: 500,
      exe: NODE_EXE,
      cmdline:
        "node\0/usr/lib/node_modules/npm/bin/npm-cli.js\0install\0@anthropic-ai/claude-code\0"
    },
    "other"
  ],
  [
    "a script under a folder named claude is not Claude",
    {
      comm: "node",
      ppid: INIT,
      starttime: 500,
      exe: NODE_EXE,
      cmdline: "node\0/home/u/claude/server.js\0"
    },
    "other"
  ]
];

for (const [name, link, expected] of LINK_ROWS) {
  test(`Linux chain link: ${name}`, async () => {
    const read: ReadingShape = await readClientChainOs(
      MCP,
      linuxDeps(chainWith(link))
    );
    assert.deepEqual(
      read.links?.map((item) => item.kind),
      ["other", expected, "other"]
    );
  });
}
