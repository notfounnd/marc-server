import assert from "node:assert/strict";
import test from "node:test";
import {
  createCodexResolver,
  type CodexResolveInput,
  type CodexResolverDeps
} from "../src/daemon/codex-resolver.js";
import type {
  OpaqueProbeInput,
  OpaqueProbeResult
} from "../src/daemon/codex-opaque-probe.js";
import { fakeFilesOf, PE_BYTES, type FakeEntries } from "./codex-fake-files.js";

const PATH_A = "C:\\pathA";
const PATH_B = "C:\\pathB";
const REGISTRY_DIR = "C:\\Local\\Tools";
const STANDALONE =
  "C:\\Users\\u\\.codex\\packages\\standalone\\current\\codex.exe";
const MANIFEST = '{"entrypoint":"codex.exe"}';

/** The fake filesystem spells the extensions as PATHEXT does here, in lower case. */
const INPUT: CodexResolveInput = {
  cwd: "C:\\Work\\app",
  env: {
    PATH: `${PATH_A};${PATH_B}`,
    PATHEXT: ".com;.exe;.bat;.cmd",
    LOCALAPPDATA: "C:\\Local",
    USERPROFILE: "C:\\Users\\u"
  },
  platform: "win32",
  arch: "x64"
};

/** A native install in a folder: its manifest and its binary. */
function nativeIn(dir: string): Record<string, string | Uint8Array> {
  return {
    [`${dir}\\codex-package.json`]: MANIFEST,
    [`${dir}\\codex.exe`]: PE_BYTES
  };
}

const NO_REGISTRY = { readPathValues: async () => [] };
const REGISTRY_WITH_TOOLS = {
  readPathValues: async () => ["%LOCALAPPDATA%\\Tools;C:\\Unused"]
};

const NO_PROBE: OpaqueProbeResult = {
  status: "diagnostic",
  code: "probe_failed",
  detail: "the probe is not expected in this case"
};

type Options = {
  registry?: CodexResolverDeps["registry"];
  probe?: (input: OpaqueProbeInput) => Promise<OpaqueProbeResult>;
};

function resolverWith(files: FakeEntries["files"], options: Options = {}) {
  return createCodexResolver({
    files: fakeFilesOf({ files }),
    registry: options.registry ?? NO_REGISTRY,
    probe: options.probe ?? (async () => NO_PROBE)
  });
}

test("the first PATH candidate that exists decides, and the origin names PATH", async () => {
  const resolution = await resolverWith(nativeIn(PATH_A)).resolve(INPUT);
  assert.deepEqual(resolution, {
    status: "resolved",
    nativePath: `${PATH_A}\\codex.exe`,
    origin: "native via PATH",
    packageEnv: {}
  });
});

test("the registry PATH is searched after the process PATH, with its variables expanded", async () => {
  const resolution = await resolverWith(nativeIn(REGISTRY_DIR), {
    registry: REGISTRY_WITH_TOOLS
  }).resolve(INPUT);
  assert.deepEqual(resolution, {
    status: "resolved",
    nativePath: `${REGISTRY_DIR}\\codex.exe`,
    origin: "native via registry PATH",
    packageEnv: {}
  });
});

test("the official installer location is searched last", async () => {
  const resolution = await resolverWith({ [STANDALONE]: PE_BYTES }).resolve(
    INPUT
  );
  assert.deepEqual(resolution, {
    status: "resolved",
    nativePath: STANDALONE,
    origin: "native via official location",
    packageEnv: {}
  });
});

test("the App Server daemon's private package is never a candidate", async () => {
  const resolution = await resolverWith({
    "C:\\Users\\u\\.codex\\packages\\app-server-daemon\\current\\bin\\codex.exe":
      PE_BYTES,
    "C:\\Users\\u\\.codex\\packages\\app-server-daemon\\current\\bin\\codex-package.json":
      MANIFEST
  }).resolve(INPUT);
  assert.deepEqual(resolution, {
    status: "diagnostic",
    detail: "no codex candidate exists (11 paths tried)"
  });
});

test("a broken first candidate is a diagnostic, and no other installation is chosen", async () => {
  const resolution = await resolverWith({
    [`${PATH_A}\\codex.exe`]: "plain text, not a binary",
    ...nativeIn(PATH_B)
  }).resolve(INPUT);
  assert.deepEqual(resolution, {
    status: "diagnostic",
    detail: "unreadable at C:\\pathA\\codex.exe (PATH)"
  });
});

test("the first PATHEXT extension in a folder decides, before any later one", async () => {
  const resolution = await resolverWith({
    [`${PATH_A}\\codex.cmd`]: "@echo off\r\nnode something.js\r\n",
    ...nativeIn(PATH_A)
  }).resolve({ ...INPUT, env: { ...INPUT.env, PATHEXT: ".cmd;.exe" } });
  assert.deepEqual(resolution, {
    status: "diagnostic",
    detail: "script_unrecognized at C:\\pathA\\codex.cmd (PATH)"
  });
});

test("an opaque first candidate is proven by the probe, and the proof is kept while the files are unchanged", async () => {
  const calls: string[] = [];
  const resolver = resolverWith(
    { [`${PATH_A}\\codex.exe`]: PE_BYTES, ...nativeIn("C:\\native") },
    {
      probe: async (input) => {
        calls.push(input.shimPath);
        return { status: "found", nativePath: "C:\\native\\codex.exe" };
      }
    }
  );
  const first = await resolver.resolve(INPUT);
  const second = await resolver.resolve(INPUT);
  assert.deepEqual(first, {
    status: "resolved",
    nativePath: "C:\\native\\codex.exe",
    origin: "native via PATH",
    packageEnv: {}
  });
  assert.deepEqual(second, first);
  assert.deepEqual(calls, [`${PATH_A}\\codex.exe`]);
});

test("a probe refusal is carried into the resolution unchanged and flagged as a probe failure, not as a missing CLI", async () => {
  const resolution = await resolverWith(
    { [`${PATH_A}\\codex.exe`]: PE_BYTES },
    {
      probe: async () => ({
        status: "diagnostic",
        code: "probe_ambiguous",
        detail: "0 native descendants"
      })
    }
  ).resolve(INPUT);
  assert.deepEqual(resolution, {
    status: "diagnostic",
    detail: "0 native descendants",
    probeFailed: true
  });
});

test("the probe runs with the turn's environment: no Claude variable reaches the shim", async () => {
  let seen: Readonly<Record<string, string | undefined>> | undefined;
  const resolver = resolverWith(
    { [`${PATH_A}\\codex.exe`]: PE_BYTES, ...nativeIn("C:\\native") },
    {
      probe: async (input) => {
        seen = input.env;
        return { status: "found", nativePath: "C:\\native\\codex.exe" };
      }
    }
  );
  await resolver.resolve({ ...INPUT, env: { ...INPUT.env, CLAUDECODE: "1" } });
  assert.equal(seen?.CLAUDECODE, undefined);
  assert.equal(seen?.PATH, INPUT.env.PATH);
});

test("no candidate on any source is a diagnostic that counts the paths tried", async () => {
  const resolution = await resolverWith({}).resolve({
    ...INPUT,
    env: { PATH: "", PATHEXT: ".exe" }
  });
  assert.deepEqual(resolution, {
    status: "diagnostic",
    detail: "no codex candidate exists (0 paths tried)"
  });
});
