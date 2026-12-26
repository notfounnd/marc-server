import assert from "node:assert/strict";
import { win32 } from "node:path";
import test from "node:test";
import {
  resolveCandidate,
  type Resolution,
  type TableContext
} from "../src/core/codex-resolution.js";
import { fakeFilesOf, PE_BYTES, type FakeEntries } from "./codex-fake-files.js";

const NPM_ROOT = win32.join(
  "C:\\Tools\\nvm",
  "installs",
  "v26",
  "node_modules",
  "@openai",
  "codex"
);
const NPM_CODEX_JS = win32.join(NPM_ROOT, "bin", "codex.js");
const NPM_CMD = "C:\\Tools\\nvm\\installs\\v26\\codex.cmd";
const NPM_NATIVE = win32.join(
  "C:\\Tools\\nvm\\installs\\v26\\node_modules\\@openai\\codex-win32-x64",
  "vendor",
  "x86_64-pc-windows-msvc",
  "bin",
  "codex.exe"
);
const NPM_PLATFORM_PACKAGE =
  "C:\\Tools\\nvm\\installs\\v26\\node_modules\\@openai\\codex-win32-x64\\package.json";
const NPM_CMD_TEXT =
  '@echo off\r\n"%~dp0\\node_modules\\@openai\\codex\\bin\\codex.js" %*\r\n';

const MANIFEST_DIR = "C:\\Installs\\pkg";
const STANDALONE =
  "C:\\Users\\u\\.codex\\packages\\standalone\\current\\codex.exe";

type Row = {
  name: string;
  entries: FakeEntries;
  candidate: string;
  expected: Resolution;
  platform?: string;
  arch?: string;
};

const WIN_CTX = { platform: "win32", arch: "x64" };

const ROWS: readonly Row[] = [
  {
    name: "a native binary named by its package manifest is native",
    entries: {
      files: {
        [win32.join(MANIFEST_DIR, "codex-package.json")]:
          '{"entrypoint":"bin\\\\codex.exe"}',
        [win32.join(MANIFEST_DIR, "bin", "codex.exe")]: PE_BYTES
      }
    },
    candidate: win32.join(MANIFEST_DIR, "bin", "codex.exe"),
    expected: {
      status: "native",
      nativePath: win32.join(MANIFEST_DIR, "bin", "codex.exe"),
      manager: "native",
      packageEnv: {}
    }
  },
  {
    name: "a binary in the official standalone layout is native",
    entries: { files: { [STANDALONE]: PE_BYTES } },
    candidate: STANDALONE,
    expected: {
      status: "native",
      nativePath: STANDALONE,
      manager: "native",
      packageEnv: {}
    }
  },
  {
    name: "a binary with no manifest and no layout is opaque, not native",
    entries: {
      files: {
        "C:\\Users\\u\\AppData\\Local\\Author Software\\nvm\\.nodejs\\codex.exe":
          PE_BYTES
      }
    },
    candidate:
      "C:\\Users\\u\\AppData\\Local\\Author Software\\nvm\\.nodejs\\codex.exe",
    expected: {
      status: "opaque",
      path: "C:\\Users\\u\\AppData\\Local\\Author Software\\nvm\\.nodejs\\codex.exe"
    }
  },
  {
    name: "an npm .cmd reaches the platform binary of its package, with the npm managed context",
    entries: {
      files: {
        [NPM_CMD]: NPM_CMD_TEXT,
        [NPM_CODEX_JS]: "#!/usr/bin/env node\n",
        [NPM_PLATFORM_PACKAGE]: "{}",
        [NPM_NATIVE]: PE_BYTES
      }
    },
    candidate: NPM_CMD,
    expected: {
      status: "native",
      nativePath: NPM_NATIVE,
      manager: "npm",
      packageEnv: {
        CODEX_MANAGED_PACKAGE_ROOT: NPM_ROOT,
        CODEX_MANAGED_BY_NPM: "1"
      }
    }
  },
  {
    name: "a link to codex.js reaches the platform binary of a pnpm store, with the pnpm context",
    entries: {
      files: {
        "C:\\store\\.pnpm\\@openai+codex@0.169.0\\node_modules\\@openai\\codex\\bin\\codex.js":
          "#!/usr/bin/env node\n",
        "C:\\store\\.pnpm\\node_modules\\@openai\\codex-win32-x64\\package.json":
          "{}",
        "C:\\store\\.pnpm\\node_modules\\@openai\\codex-win32-x64\\vendor\\x86_64-pc-windows-msvc\\bin\\codex.exe":
          PE_BYTES
      },
      links: {
        "C:\\bin\\codex":
          "C:\\store\\.pnpm\\@openai+codex@0.169.0\\node_modules\\@openai\\codex\\bin\\codex.js"
      }
    },
    candidate: "C:\\bin\\codex",
    expected: {
      status: "native",
      nativePath:
        "C:\\store\\.pnpm\\node_modules\\@openai\\codex-win32-x64\\vendor\\x86_64-pc-windows-msvc\\bin\\codex.exe",
      manager: "pnpm",
      packageEnv: {
        CODEX_MANAGED_PACKAGE_ROOT:
          "C:\\store\\.pnpm\\@openai+codex@0.169.0\\node_modules\\@openai\\codex",
        CODEX_MANAGED_BY_PNPM: "1"
      }
    }
  },
  {
    name: "a Scoop shim is followed to its target, which the table reads as native",
    entries: {
      files: {
        "C:\\scoop\\shims\\codex.shim":
          "path = C:\\scoop\\apps\\codex\\current\\codex.exe\r\n",
        "C:\\scoop\\apps\\codex\\current\\codex-package.json":
          '{"entrypoint":"codex.exe"}',
        "C:\\scoop\\apps\\codex\\current\\codex.exe": PE_BYTES
      }
    },
    candidate: "C:\\scoop\\shims\\codex.shim",
    expected: {
      status: "native",
      nativePath: "C:\\scoop\\apps\\codex\\current\\codex.exe",
      manager: "native",
      packageEnv: {}
    }
  },
  {
    name: "a package whose platform binary is missing is a diagnostic, not a fall through",
    entries: {
      files: {
        [NPM_CMD]: NPM_CMD_TEXT,
        [NPM_CODEX_JS]: "#!/usr/bin/env node\n"
      }
    },
    candidate: NPM_CMD,
    expected: {
      status: "diagnostic",
      code: "package_native_missing",
      path: NPM_CMD
    }
  },
  {
    name: "a script that names no codex.js is a diagnostic",
    entries: { files: { [NPM_CMD]: "@echo off\r\nnode something.js\r\n" } },
    candidate: NPM_CMD,
    expected: {
      status: "diagnostic",
      code: "script_unrecognized",
      path: NPM_CMD
    }
  },
  {
    name: "a platform with no launcher target is a diagnostic",
    entries: {
      files: {
        [NPM_CMD]: NPM_CMD_TEXT,
        [NPM_CODEX_JS]: "#!/usr/bin/env node\n",
        [NPM_NATIVE]: PE_BYTES
      }
    },
    candidate: NPM_CMD,
    platform: "win32",
    arch: "ia32",
    expected: {
      status: "diagnostic",
      code: "platform_unsupported",
      path: NPM_CMD
    }
  },
  {
    name: "a file that is neither a binary nor a script is unreadable",
    entries: { files: { "C:\\x\\codex.exe": "just text, no magic" } },
    candidate: "C:\\x\\codex.exe",
    expected: {
      status: "diagnostic",
      code: "unreadable",
      path: "C:\\x\\codex.exe"
    }
  },
  {
    name: "a shim chain deeper than two hops is a diagnostic",
    entries: {
      files: {
        "C:\\s\\a.shim": "path = C:\\s\\b.shim\r\n",
        "C:\\s\\b.shim": "path = C:\\s\\c.shim\r\n",
        "C:\\s\\c.shim": "path = C:\\s\\d.shim\r\n",
        "C:\\s\\d.shim": "path = C:\\s\\codex.exe\r\n",
        "C:\\s\\codex.exe": PE_BYTES
      }
    },
    candidate: "C:\\s\\a.shim",
    expected: {
      status: "diagnostic",
      code: "shim_too_deep",
      path: "C:\\s\\d.shim"
    }
  }
];

for (const row of ROWS) {
  test(`resolution table: ${row.name}`, async () => {
    const ctx: TableContext = {
      files: fakeFilesOf(row.entries),
      platform: row.platform ?? WIN_CTX.platform,
      arch: row.arch ?? WIN_CTX.arch
    };
    assert.deepEqual(await resolveCandidate(row.candidate, ctx), row.expected);
  });
}
