import assert from "node:assert/strict";
import test from "node:test";
import {
  clientKindOf,
  imageOfExecutable,
  isClaudePackagePath,
  isScriptFile,
  isScriptHostOf,
  type ClientKind,
  type KindFacts
} from "../src/core/client-kind.js";

const PACKAGE_CLI =
  "C:\\Users\\u\\AppData\\Roaming\\npm\\node_modules\\@anthropic-ai\\claude-code\\cli.js";
const NATIVE_EXE = "C:\\Users\\u\\.local\\share\\claude\\versions\\2.1.316";
const TEMP_SCRIPT =
  "C:\\Users\\u\\AppData\\Local\\Temp\\claude\\mcp\\server.js";
const HOOK = "C:\\work\\hook.js";
const LINUX_CLI = "/usr/lib/node_modules/@anthropic-ai/claude-code/cli.js";

type Row = { name: string; facts: KindFacts; expected: ClientKind };

const READ_EXE = (path: string) => ({ status: "read", path }) as const;
const SCRIPTS = (...paths: string[]) => ({ status: "read", paths }) as const;
const NODE_EXE = READ_EXE("C:\\Program Files\\nodejs\\node.exe");

const ROWS: Row[] = [
  {
    name: "image claude is Claude whatever its executable",
    facts: {
      image: "claude",
      executable: { status: "unreadable" },
      script: { status: "unreadable" }
    },
    expected: "claude"
  },
  {
    name: "an executable inside the Claude Code package is Claude",
    facts: {
      image: "claude-code",
      executable: READ_EXE(
        "C:\\x\\@anthropic-ai\\claude-code\\bin\\claude.exe"
      ),
      script: SCRIPTS()
    },
    expected: "claude"
  },
  {
    name: "a native versioned executable is Claude",
    facts: {
      image: "2.1.316",
      executable: READ_EXE(`${NATIVE_EXE}\\claude.exe`),
      script: SCRIPTS()
    },
    expected: "claude"
  },
  {
    name: "a folder called claude without versions is not Claude",
    facts: {
      image: "powershell",
      executable: READ_EXE("C:\\Windows\\claude\\powershell.exe"),
      script: SCRIPTS()
    },
    expected: "other"
  },
  {
    name: "an unreadable executable of a non-Claude process is unknown",
    facts: {
      image: "sh",
      executable: { status: "unreadable" },
      script: SCRIPTS()
    },
    expected: "unknown"
  },
  {
    name: "node running the Claude Code package script is Claude",
    facts: {
      image: "node",
      executable: NODE_EXE,
      script: SCRIPTS(PACKAGE_CLI)
    },
    expected: "claude"
  },
  {
    name: "bun running the Claude Code package script is Claude",
    facts: {
      image: "bun",
      executable: READ_EXE("C:\\bun\\bun.exe"),
      script: SCRIPTS(PACKAGE_CLI)
    },
    expected: "claude"
  },
  {
    name: "node with a hook before the Claude Code script is Claude",
    facts: {
      image: "node",
      executable: NODE_EXE,
      script: SCRIPTS(HOOK, PACKAGE_CLI)
    },
    expected: "claude"
  },
  {
    name: "node whose only script file is a hook is not Claude",
    facts: {
      image: "node",
      executable: NODE_EXE,
      script: SCRIPTS(HOOK)
    },
    expected: "other"
  },
  {
    name: "node running a script under a folder named claude is not Claude",
    facts: {
      image: "node",
      executable: NODE_EXE,
      script: SCRIPTS(TEMP_SCRIPT)
    },
    expected: "other"
  },
  {
    name: "node with no script file is not Claude",
    facts: {
      image: "node",
      executable: NODE_EXE,
      script: SCRIPTS()
    },
    expected: "other"
  },
  {
    name: "node whose command line cannot be read is unknown",
    facts: {
      image: "node",
      executable: NODE_EXE,
      script: { status: "unreadable" }
    },
    expected: "unknown"
  },
  {
    name: "node whose title is node-MainThread runs the Claude Code script",
    facts: {
      image: "node-mainthread",
      executable: READ_EXE("/usr/local/bin/node"),
      script: SCRIPTS(LINUX_CLI)
    },
    expected: "claude"
  },
  {
    name: "node whose executable was replaced after an update is still a host",
    facts: {
      image: "node-mainthread",
      executable: READ_EXE("/usr/local/bin/node (deleted)"),
      script: SCRIPTS(LINUX_CLI)
    },
    expected: "claude"
  },
  {
    name: "npm exec with a rewritten title is not Claude",
    facts: {
      image: "npm exec marc-s",
      executable: READ_EXE("/usr/bin/node"),
      script: SCRIPTS()
    },
    expected: "other"
  },
  {
    name: "an ordinary program is not Claude",
    facts: {
      image: "codex",
      executable: READ_EXE("C:\\Tools\\codex.exe"),
      script: SCRIPTS()
    },
    expected: "other"
  }
];

for (const row of ROWS) {
  test(`client kind: ${row.name}`, () => {
    assert.equal(clientKindOf(row.facts), row.expected);
  });
}

const PATHS: Array<[string, boolean]> = [
  ["C:\\a\\@anthropic-ai\\claude-code\\cli.js", true],
  ["/usr/lib/node_modules/@anthropic-ai/claude-code/cli.js", true],
  ["/usr/lib/node_modules/@anthropic-ai/claude-code-extra/cli.js", false],
  ["/home/u/x/@anthropic-ai/cli.js", false],
  ["C:\\Temp\\claude\\server.js", false]
];

for (const [path, expected] of PATHS) {
  test(`client package path: ${path}`, () => {
    assert.equal(isClaudePackagePath(path), expected);
  });
}

const SCRIPT_FILES: Array<[string, boolean]> = [
  ["./hook.js", true],
  ["/srv/loader.mjs", true],
  ["C:\\a\\register.CJS", true],
  ["@anthropic-ai/claude-code", false],
  ["install", false],
  ["/srv/config.json", false]
];

for (const [argument, expected] of SCRIPT_FILES) {
  test(`script file: ${argument}`, () => {
    assert.equal(isScriptFile(argument), expected);
  });
}

const IMAGES: Array<[string, string]> = [
  ["/usr/bin/node", "node"],
  ["/usr/bin/node (deleted)", "node"],
  ["C:\\Program Files\\nodejs\\node.exe", "node"],
  ["/usr/bin/bun", "bun"]
];

for (const [path, expected] of IMAGES) {
  test(`executable image: ${path}`, () => {
    assert.equal(imageOfExecutable(path), expected);
  });
}

const HOSTS: Array<[string, string, boolean]> = [
  ["node-mainthread", "/usr/local/bin/node", true],
  ["npm exec marc-s", "/usr/bin/node", true],
  ["node", "/usr/bin/sh", false]
];

for (const [image, path, expected] of HOSTS) {
  test(`script host by executable: ${image} at ${path}`, () => {
    assert.equal(isScriptHostOf(image, READ_EXE(path)), expected);
  });
}
