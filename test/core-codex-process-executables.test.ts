import assert from "node:assert/strict";
import test from "node:test";
import {
  descendantRowsOf,
  parseExecutableRows
} from "../src/core/process-table.js";

test("an executable table row carries its start instant and its path, which may contain spaces", () => {
  const read = parseExecutableRows(
    "100\t1\t1700000000000\tC:\\Users\\u\\Author Software\\nvm\\codex.exe\n"
  );
  assert.deepEqual(read, {
    status: "available",
    rows: [
      {
        pid: 100,
        ppid: 1,
        startedAt: 1700000000000,
        executablePath: "C:\\Users\\u\\Author Software\\nvm\\codex.exe"
      }
    ]
  });
});

test("empty start and path columns read as unknown, not as zero or empty text", () => {
  const read = parseExecutableRows("7\t3\t\t\n");
  assert.deepEqual(read, {
    status: "available",
    rows: [{ pid: 7, ppid: 3, startedAt: undefined, executablePath: undefined }]
  });
});

test("a malformed executable row makes the whole table unreadable", () => {
  assert.deepEqual(parseExecutableRows("7\tnot-a-pid\t1\tC:\\x.exe\n"), {
    status: "unavailable",
    reason: "invalid_output"
  });
  assert.deepEqual(parseExecutableRows("7 3 1 C:\\x.exe\n"), {
    status: "unavailable",
    reason: "invalid_output"
  });
});

test("descendants of a pid are the rows whose parent chain reaches it", () => {
  const rows = [
    { pid: 100, ppid: 1 },
    { pid: 200, ppid: 100 },
    { pid: 300, ppid: 200 },
    { pid: 400, ppid: 1 }
  ];
  assert.deepEqual(
    descendantRowsOf(rows, 100).map((row) => row.pid),
    [200, 300]
  );
});

test("a cycle in a damaged table ends the descendant walk and reaches no pid", () => {
  const rows = [
    { pid: 500, ppid: 600 },
    { pid: 600, ppid: 500 },
    { pid: 700, ppid: 1 }
  ];
  assert.deepEqual(descendantRowsOf(rows, 100), []);
});
