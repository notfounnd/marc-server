import assert from "node:assert/strict";
import test from "node:test";
import { parseStartedProcessRows } from "../src/core/process-table.js";
import { startRowsOfPosix } from "../src/daemon/process-table-os.js";

const PARSE_ROWS: Array<{
  name: string;
  output: string;
  expected: unknown;
}> = [
  {
    name: "a row with its start keeps it, and a row without one keeps only its pid and parent",
    output: "10 1 1000\n11 10\n",
    expected: {
      status: "available",
      rows: [
        { pid: 10, ppid: 1, startedAt: 1000 },
        { pid: 11, ppid: 10 }
      ]
    }
  },
  {
    name: "a start that is not an integer makes the table unavailable",
    output: "10 1 soon\n",
    expected: { status: "unavailable", reason: "invalid_output" }
  },
  {
    name: "four fields make the table unavailable",
    output: "10 1 1000 9\n",
    expected: { status: "unavailable", reason: "invalid_output" }
  },
  {
    name: "an empty listing is unavailable",
    output: "\n",
    expected: { status: "unavailable", reason: "empty_output" }
  }
];

for (const row of PARSE_ROWS) {
  test(`started process rows: ${row.name}`, () => {
    assert.deepEqual(parseStartedProcessRows(row.output), row.expected);
  });
}

test("a posix start is converted to epoch milliseconds, with a single-digit day", () => {
  const output = [
    "  10     1 Sat Nov 14 20:00:00 2026",
    "  11     1 Sat Nov  4 08:00:00 2026"
  ].join("\n");
  assert.equal(
    startRowsOfPosix(output),
    [
      `10 1 ${Date.parse("Sat Nov 14 20:00:00 2026")}`,
      `11 1 ${Date.parse("Sat Nov 4 08:00:00 2026")}`
    ].join("\n")
  );
});

test("a posix start that does not parse keeps the pid and parent only", () => {
  assert.equal(startRowsOfPosix("  12     1 soon"), "12 1");
});

test("a malformed posix line keeps the table unreadable", () => {
  assert.deepEqual(
    parseStartedProcessRows(startRowsOfPosix("not a process row")),
    { status: "unavailable", reason: "invalid_output" }
  );
});
