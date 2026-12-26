import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import {
  ENDPOINT_PATH_LIMIT,
  checkEndpoint,
  checkSocketOf,
  endpointOf,
  listenUrlOf,
  recordFileOf,
  socketBaseOf,
  socketKeyOf,
  workspaceKeyOf,
  type MakeFolder
} from "../src/daemon/codex-host-endpoint.js";

const DATA_DIR = path.join(path.sep, "state", "marc-daemon");

type BaseRow = {
  name: string;
  platform: NodeJS.Platform;
  env: NodeJS.ProcessEnv;
  home: string;
  exists: boolean;
  expected: string;
};

/** Each row declares one socket base: the platform, the environment, and whether the runtime folder exists. */
const BASE_ROWS: BaseRow[] = [
  {
    name: "Windows uses the local application data folder",
    platform: "win32",
    env: { LOCALAPPDATA: "C:\\Users\\u\\AppData\\Local" },
    home: "C:\\Users\\u",
    exists: false,
    expected: "C:\\Users\\u\\AppData\\Local\\marc\\h"
  },
  {
    name: "Windows falls back to AppData\\Local under the home folder",
    platform: "win32",
    env: {},
    home: "C:\\Users\\u",
    exists: false,
    expected: "C:\\Users\\u\\AppData\\Local\\marc\\h"
  },
  {
    name: "POSIX uses an existing XDG runtime folder",
    platform: "linux",
    env: { XDG_RUNTIME_DIR: "/run/user/1000" },
    home: "/home/u",
    exists: true,
    expected: "/run/user/1000/marc/h"
  },
  {
    name: "POSIX falls back to the home folder when the XDG folder is missing",
    platform: "linux",
    env: { XDG_RUNTIME_DIR: "/run/user/1000" },
    home: "/home/u",
    exists: false,
    expected: "/home/u/.marc/h"
  },
  {
    name: "POSIX without XDG uses the home folder",
    platform: "linux",
    env: {},
    home: "/home/u",
    exists: false,
    expected: "/home/u/.marc/h"
  }
];

test("the same workspace root gives the same key whatever its separators", () => {
  const forward = workspaceKeyOf("C:/Projetos/marc", "win32");
  const backward = workspaceKeyOf("C:\\Projetos\\marc", "win32");
  assert.equal(forward, backward);
});

test("on Windows the key ignores case, and on other platforms it keeps it", () => {
  const upper = workspaceKeyOf("C:/Projetos/MARC", "win32");
  const lower = workspaceKeyOf("C:/Projetos/marc", "win32");
  const posixUpper = workspaceKeyOf("/work/MARC", "linux");
  const posixLower = workspaceKeyOf("/work/marc", "linux");
  assert.deepEqual([upper, posixUpper === posixLower], [lower, false]);
});

test("different roots give different keys, short enough for a folder name", () => {
  const first = workspaceKeyOf("/work/one", "linux");
  const second = workspaceKeyOf("/work/two", "linux");
  assert.notEqual(first, second);
  assert.match(first, /^[0-9a-f]{16}$/);
});

test("the endpoint sits under the socket base, in a folder named by the socket key", () => {
  const base = path.join(path.sep, "short", "h");
  const key = socketKeyOf(DATA_DIR, "/work/one", "linux");
  assert.equal(endpointOf(base, key), path.join(base, key, "app.sock"));
});
test("the same workspace under two data directories gets two socket keys", () => {
  const first = socketKeyOf("/state/one", "/work/one", "linux");
  const second = socketKeyOf("/state/two", "/work/one", "linux");
  const again = socketKeyOf("/state/one", "/work/one", "linux");
  assert.notEqual(first, second);
  assert.equal(first, again);
  assert.match(first, /^[0-9a-f]{16}$/);
});
test("the record file stays under the data directory, keyed by the workspace alone", () => {
  const key = workspaceKeyOf("/work/one", "linux");
  assert.equal(
    recordFileOf(DATA_DIR, key),
    path.join(DATA_DIR, "codex-host", `${key}.host.json`)
  );
});
for (const row of BASE_ROWS) {
  test(`the socket base: ${row.name}`, () => {
    const base = socketBaseOf(row.platform, {
      env: row.env,
      home: row.home,
      isDirectory: () => row.exists
    });
    assert.equal(base, row.expected);
  });
}
test("a Windows user with a long name still leaves the socket path under the limit", () => {
  const home = `C:\\Users\\${"n".repeat(30)}`;
  const base = socketBaseOf("win32", {
    env: {},
    home,
    isDirectory: () => false
  });
  const endpoint = endpointOf(
    base,
    socketKeyOf("C:/state/marc-daemon", "C:/Projetos/marc", "win32")
  );
  assert.deepEqual(checkEndpoint(endpoint), { status: "ok", endpoint });
});

test("the socket base is made with the private mode, and the folder maker receives it", async () => {
  const made: Array<{ folder: string; options: unknown }> = [];
  const makeFolder: MakeFolder = async (folder, options) => {
    made.push({ folder, options });
  };
  const checked = await checkSocketOf(
    "/short/h",
    "/short/h/key/app.sock",
    makeFolder
  );
  assert.equal(checked.status, "ok");
  assert.deepEqual(made, [
    { folder: "/short/h", options: { recursive: true, mode: 0o700 } }
  ]);
});
test("an endpoint over the limit is refused before the base is made", async () => {
  const made: string[] = [];
  const makeFolder: MakeFolder = async (folder) => {
    made.push(folder);
  };
  const endpoint = `/short/${"x".repeat(ENDPOINT_PATH_LIMIT)}/app.sock`;
  assert.deepEqual(await checkSocketOf("/short/h", endpoint, makeFolder), {
    status: "refused",
    reason: "endpoint_path_too_long"
  });
  assert.deepEqual(made, []);
});
test("a base that cannot be made refuses the start with host_not_started", async () => {
  const makeFolder: MakeFolder = async () => {
    throw new Error("denied");
  };
  assert.deepEqual(
    await checkSocketOf("/short/h", "/short/h/key/app.sock", makeFolder),
    { status: "refused", reason: "host_not_started" }
  );
});
test("an endpoint within the socket limit is accepted", () => {
  const endpoint = "C:/state/app.sock";
  assert.deepEqual(checkEndpoint(endpoint), { status: "ok", endpoint });
});

test("an endpoint over the socket limit is refused before any process starts", () => {
  const endpoint = `C:/${"x".repeat(ENDPOINT_PATH_LIMIT)}/app.sock`;
  assert.deepEqual(checkEndpoint(endpoint), {
    status: "refused",
    reason: "endpoint_path_too_long"
  });
});

test("the listen URL uses forward slashes, the form the native unix URL was proven with", () => {
  assert.equal(
    listenUrlOf("C:\\state\\codex-host\\app.sock"),
    "unix://C:/state/codex-host/app.sock"
  );
});
