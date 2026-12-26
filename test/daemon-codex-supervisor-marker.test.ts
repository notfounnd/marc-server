import assert from "node:assert/strict";
import test from "node:test";
import {
  openRequestOf,
  type CodexTurnRequest
} from "../src/daemon/codex-app-server-turn.js";
import {
  stdioServerNamesOf,
  supervisorMarkerConfig
} from "../src/daemon/codex-supervisor-marker.js";

const MARKER = "MARC_SUPERVISOR_RUN_ID";

/** The mcp_servers of a configuration: two stdio servers, one with its own env, one HTTP, one with a dot, one not a table. */
const MCP_SERVERS = {
  "mcp-marc": {
    command: "node",
    args: ["server.mjs"],
    env: { CODEX_MCP_PROTOCOL_VERSION: "2025-06-18" }
  },
  "context-mode": { command: "npx", args: ["context-mode"], enabled: false },
  "remote-http": { url: "https://example.test/mcp" },
  "dotted.name": { command: "node" },
  plain: "not a table"
};

/** The fields of a turn request that the open reads. The rest of the request is not used by the open. */
function requestOf(
  fields: Partial<Pick<CodexTurnRequest, "runId" | "threadId">>
): CodexTurnRequest {
  return {
    cwd: "C:/workspace",
    model: "gpt-test",
    sandbox: "workspace-write",
    reasoningEffort: "high",
    ...fields
  } as unknown as CodexTurnRequest;
}

test("the stdio names keep the servers with a command, and leave out HTTP, dotted names and non-tables", () => {
  assert.deepEqual(stdioServerNamesOf(MCP_SERVERS), [
    "mcp-marc",
    "context-mode"
  ]);
  assert.deepEqual(stdioServerNamesOf(undefined), []);
  assert.deepEqual(stdioServerNamesOf([]), []);
});

test("the marker is one override per listed server, and none without a run id", () => {
  assert.deepEqual(supervisorMarkerConfig("run-1", ["mcp-marc"]), {
    [`mcp_servers.mcp-marc.env.${MARKER}`]: "run-1"
  });
  assert.deepEqual(supervisorMarkerConfig(undefined, ["mcp-marc"]), {});
  assert.deepEqual(supervisorMarkerConfig("run-1", []), {});
});

test("thread/start carries the marker of each stdio server and keeps the reasoning effort", () => {
  const names = stdioServerNamesOf(MCP_SERVERS);
  const open = openRequestOf(requestOf({ runId: "run-1" }), names);
  assert.equal(open.method, "thread/start");
  assert.deepEqual(open.params.config, {
    model_reasoning_effort: "high",
    [`mcp_servers.mcp-marc.env.${MARKER}`]: "run-1",
    [`mcp_servers.context-mode.env.${MARKER}`]: "run-1"
  });
});

test("thread/resume carries only the markers, with the thread id, and no reasoning effort", () => {
  const names = stdioServerNamesOf(MCP_SERVERS);
  const open = openRequestOf(
    requestOf({ runId: "run-1", threadId: "thread-1" }),
    names
  );
  assert.equal(open.method, "thread/resume");
  assert.equal(open.params.threadId, "thread-1");
  assert.deepEqual(open.params.config, {
    [`mcp_servers.mcp-marc.env.${MARKER}`]: "run-1",
    [`mcp_servers.context-mode.env.${MARKER}`]: "run-1"
  });
});

test("the servers that are left out never receive an override", () => {
  const open = openRequestOf(
    requestOf({ runId: "run-1" }),
    stdioServerNamesOf(MCP_SERVERS)
  );
  const keys = Object.keys(open.params.config as Record<string, unknown>);
  assert.equal(
    keys.some((key) => key.includes("remote-http")),
    false
  );
  assert.equal(
    keys.some((key) => key.includes("dotted")),
    false
  );
});

test("without a run id there is no override: thread/start keeps only the reasoning effort, and resume sends no config", () => {
  const names = stdioServerNamesOf(MCP_SERVERS);
  const start = openRequestOf(requestOf({}), names);
  assert.deepEqual(start.params.config, { model_reasoning_effort: "high" });
  const resume = openRequestOf(requestOf({ threadId: "thread-1" }), names);
  assert.equal("config" in resume.params, false);
});

test("a resume with no stdio server sends no config even with a run id", () => {
  const resume = openRequestOf(
    requestOf({ runId: "run-1", threadId: "thread-1" }),
    []
  );
  assert.equal("config" in resume.params, false);
});
