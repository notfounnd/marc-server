import assert from "node:assert/strict";
import test from "node:test";
import {
  nearestClaudeOf,
  type ChainEnd,
  type ChainLink,
  type ChainReading,
  type NearestClaude,
  type Ordering
} from "../src/core/client-ancestor.js";
import type { ClientKind } from "../src/core/client-kind.js";

const MCP = 3508;
const SHIM = 15208;
const CLAUDE = 16544;
const ROOT = 1;
const LEVELS = 8;

function epoch(
  pid: number,
  ppid: number,
  ms: number,
  kind: ClientKind
): ChainLink {
  return { pid, ppid, start: { kind: "epoch", ms }, kind };
}

function token(
  pid: number,
  ppid: number,
  value: string,
  kind: ClientKind
): ChainLink {
  return { pid, ppid, start: { kind: "token", token: value }, kind };
}

function reading(links: ChainLink[], end: ChainEnd = "root"): ChainReading {
  return { status: "available", links, end };
}

type Row = {
  name: string;
  ordering: Ordering;
  read: ChainReading;
  expected: NearestClaude;
};

const WIN_CLAUDE_FOUND = [
  epoch(MCP, SHIM, 2000, "other"),
  epoch(SHIM, CLAUDE, 1000, "other"),
  epoch(CLAUDE, ROOT, 500, "claude"),
  epoch(ROOT, 0, 100, "other")
];

const ROWS: Row[] = [
  {
    name: "a Claude parent is found, with its start",
    ordering: "reparented",
    read: reading([
      token(MCP, CLAUDE, "b:9", "other"),
      token(CLAUDE, ROOT, "b:4", "claude")
    ]),
    expected: {
      status: "found",
      pid: CLAUDE,
      start: { kind: "token", token: "b:4" }
    }
  },
  {
    name: "intermediate launchers of any kind are passed, the Claude above them is found",
    ordering: "start_strict",
    read: reading(WIN_CLAUDE_FOUND),
    expected: {
      status: "found",
      pid: CLAUDE,
      start: { kind: "epoch", ms: 500 }
    }
  },
  {
    name: "an unknown process before the Claude makes the chain undecidable",
    ordering: "reparented",
    read: reading([
      token(MCP, SHIM, "b:9", "other"),
      token(SHIM, CLAUDE, "b:8", "unknown"),
      token(CLAUDE, ROOT, "b:4", "claude")
    ]),
    expected: { status: "undecidable", reason: "kind_unknown" }
  },
  {
    name: "an unreadable parent before any Claude is undecidable, never none",
    ordering: "reparented",
    read: reading([token(MCP, SHIM, "b:9", "other")], "unreadable"),
    expected: { status: "undecidable", reason: "link_unreadable" }
  },
  {
    name: "a root reached with no Claude is none",
    ordering: "reparented",
    read: reading(
      [token(MCP, ROOT, "b:9", "other"), token(ROOT, 0, "b:1", "other")],
      "root"
    ),
    expected: { status: "none", reason: "chain_end" }
  },
  {
    name: "a Windows parent that is gone is none",
    ordering: "start_strict",
    read: reading([epoch(MCP, SHIM, 2000, "other")], "gone"),
    expected: { status: "none", reason: "parent_gone" }
  },
  {
    name: "a Windows ppid whose process started after the child is a stale parent: none",
    ordering: "start_strict",
    read: reading([
      epoch(MCP, CLAUDE, 2000, "other"),
      epoch(CLAUDE, ROOT, 3000, "claude")
    ]),
    expected: { status: "none", reason: "parent_gone" }
  },
  {
    name: "a Windows parent with the same millisecond as its child cannot be ordered",
    ordering: "start_strict",
    read: reading([
      epoch(MCP, CLAUDE, 2000, "other"),
      epoch(CLAUDE, ROOT, 2000, "claude")
    ]),
    expected: { status: "undecidable", reason: "start_tie" }
  },
  {
    name: "a Windows link without a start cannot be ordered",
    ordering: "start_strict",
    read: reading([
      epoch(MCP, CLAUDE, 2000, "other"),
      { pid: CLAUDE, ppid: ROOT, start: undefined, kind: "claude" }
    ]),
    expected: { status: "undecidable", reason: "start_missing" }
  },
  {
    name: "a Linux parent may start at the same tick as its child",
    ordering: "reparented",
    read: reading([
      token(MCP, CLAUDE, "b:7", "other"),
      token(CLAUDE, ROOT, "b:7", "claude")
    ]),
    expected: {
      status: "found",
      pid: CLAUDE,
      start: { kind: "token", token: "b:7" }
    }
  },
  {
    name: "a parent that does not match the child's ppid breaks the chain",
    ordering: "reparented",
    read: reading([
      token(MCP, SHIM, "b:9", "other"),
      token(CLAUDE, ROOT, "b:4", "claude")
    ]),
    expected: { status: "undecidable", reason: "chain_broken" }
  },
  {
    name: "a reading without the MCP link is undecidable",
    ordering: "reparented",
    read: reading([token(SHIM, CLAUDE, "b:8", "other")]),
    expected: { status: "undecidable", reason: "no_mcp_link" }
  },
  {
    name: "an unavailable reading is undecidable",
    ordering: "start_strict",
    read: { status: "unavailable", reason: "command_failed" },
    expected: { status: "undecidable", reason: "chain_unavailable" }
  },
  {
    name: "a Claude without a start is undecidable",
    ordering: "reparented",
    read: reading([
      token(MCP, CLAUDE, "b:9", "other"),
      { pid: CLAUDE, ppid: ROOT, start: undefined, kind: "claude" }
    ]),
    expected: { status: "undecidable", reason: "start_missing" }
  }
];

for (const row of ROWS) {
  test(`nearest Claude: ${row.name}`, () => {
    const found = nearestClaudeOf({
      pid: MCP,
      read: row.read,
      ordering: row.ordering,
      levels: LEVELS
    });
    assert.deepEqual(found, row.expected);
  });
}

const LIMIT_LINKS: ChainLink[] = Array.from(
  { length: LEVELS + 1 },
  (_, index) => token(MCP + index, MCP + index + 1, `b:${index}`, "other")
);

const LIMIT_ROWS: Array<[string, ChainEnd, NearestClaude]> = [
  [
    "without a Claude inside the limit, a cut chain is undecidable",
    "limit",
    { status: "undecidable", reason: "limit_reached" }
  ],
  [
    "without a Claude inside the limit, a root is still none",
    "root",
    { status: "none", reason: "chain_end" }
  ]
];

for (const [name, end, expected] of LIMIT_ROWS) {
  test(`nearest Claude: ${name}`, () => {
    const found = nearestClaudeOf({
      pid: MCP,
      read: reading(LIMIT_LINKS, end),
      ordering: "reparented",
      levels: LEVELS
    });
    assert.deepEqual(found, expected);
  });
}
