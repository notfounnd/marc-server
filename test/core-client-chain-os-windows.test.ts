import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  linkSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after, before } from "node:test";
import type { ChainReading } from "../src/core/client-ancestor.js";
import { readClientChainOs, runCommand } from "../src/core/client-chain-os.js";
import { clientKindOf, type ClientKind } from "../src/core/client-kind.js";
import { scriptsOfArguments } from "../src/core/command-line.js";
import type { ProcPort } from "../src/core/linux-proc.js";

/**
 * The Windows walk, run for real. Each row starts a node process from a file whose name sets its image, with a chosen
 * executable path and script. The chain is read by the PowerShell script, and the kind it reports must equal the
 * TypeScript classifier's kind on the same facts. The test starts each process and kills it by its own pid.
 */
const NO_LINUX_FILES: ProcPort = {
  readText: async () => undefined,
  readLink: async () => undefined,
  listDir: async () => undefined
};

let dir = "";

before(() => {
  dir = mkdtempSync(join(tmpdir(), "marc-chain-kind-"));
  mkdirSync(join(dir, "@anthropic-ai", "claude-code"), { recursive: true });
  mkdirSync(join(dir, "plain"), { recursive: true });
  mkdirSync(join(dir, "bin"), { recursive: true });
  mkdirSync(join(dir, "claude", "versions", "9.9.9"), { recursive: true });
  writeFileSync(
    join(dir, "@anthropic-ai", "claude-code", "cli.js"),
    "setInterval(() => {}, 1000);\n"
  );
  writeFileSync(
    join(dir, "plain", "server.js"),
    "setInterval(() => {}, 1000);\n"
  );
  linkSync(process.execPath, join(dir, "bin", "node.exe"));
  linkSync(process.execPath, join(dir, "claude.exe"));
  linkSync(
    process.execPath,
    join(dir, "claude", "versions", "9.9.9", "node.exe")
  );
});

after(() => {
  rmSync(dir, { recursive: true, force: true });
});

type Row = {
  name: string;
  exe: () => string;
  image: string;
  args: () => string[];
  expected: ClientKind;
};

const CLI_PATH = () => join(dir, "@anthropic-ai", "claude-code", "cli.js");
const PLAIN_PATH = () => join(dir, "plain", "server.js");

const ROWS: Row[] = [
  {
    name: "node running the Claude Code package script is claude",
    exe: () => join(dir, "bin", "node.exe"),
    image: "node",
    args: () => [CLI_PATH()],
    expected: "claude"
  },
  {
    name: "node running a script under the plain folder is other",
    exe: () => join(dir, "bin", "node.exe"),
    image: "node",
    args: () => [PLAIN_PATH()],
    expected: "other"
  },
  {
    name: "node with a hook before the Claude Code script is claude",
    exe: () => join(dir, "bin", "node.exe"),
    image: "node",
    args: () => ["-r", PLAIN_PATH(), CLI_PATH()],
    expected: "claude"
  },
  {
    name: "node with the package name as a plain argument is other",
    exe: () => join(dir, "bin", "node.exe"),
    image: "node",
    args: () => [PLAIN_PATH(), "@anthropic-ai/claude-code"],
    expected: "other"
  },
  {
    name: "an executable named claude is claude whatever its script",
    exe: () => join(dir, "claude.exe"),
    image: "claude",
    args: () => [PLAIN_PATH()],
    expected: "claude"
  },
  {
    name: "an executable under claude/versions is claude",
    exe: () => join(dir, "claude", "versions", "9.9.9", "node.exe"),
    image: "node",
    args: () => [PLAIN_PATH()],
    expected: "claude"
  }
];

for (const row of ROWS) {
  test(`Windows chain kind, real process: ${row.name}`, async () => {
    const exe = row.exe();
    const args = row.args();
    const child = spawn(exe, args, { stdio: "ignore", windowsHide: true });
    await once(child, "spawn");
    try {
      const read = await readClientChainOs(child.pid ?? 0, {
        platform: "win32",
        proc: NO_LINUX_FILES,
        runner: runCommand,
        levels: 8
      });
      const own = (read as Extract<ChainReading, { status: "available" }>)
        .links[0];
      assert.equal(own.kind, row.expected);
      assert.equal(
        clientKindOf({
          image: row.image,
          executable: { status: "read", path: exe },
          script: scriptsOfArguments(args)
        }),
        row.expected
      );
    } finally {
      child.kill();
      await once(child, "exit");
    }
  });
}

test("Windows chain: a reading of a live process carries no command line text", async () => {
  const read = await readClientChainOs(process.pid, {
    platform: "win32",
    proc: NO_LINUX_FILES,
    runner: runCommand,
    levels: 8
  });
  assert.equal(read.status, "available");
  assert.doesNotMatch(JSON.stringify(read), /core-client-chain-os-windows/);
});

test("Windows chain: a command that cannot start is undefined, and its error does not leave", async () => {
  const output = await runCommand("marc-no-such-command-for-test", [
    "--marker"
  ]);
  assert.equal(output, undefined);
});
