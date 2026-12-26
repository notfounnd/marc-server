// The config/read answers and the mARC MCP startup of the supervision fake App Server: the trust mode, the mcp_servers
// that the configuration reports, and how the mARC server starts in the thread that the fixture opens. Test-only.
import { THREAD_ID } from "./supervision-fake-messages.mjs";

// The projects map of config/read, keyed by the cwd the driver asked for. The trust mode is FAKE_TRUST.
export const TRUST_MODE = process.env.FAKE_TRUST ?? "trusted";
export const CONFIG_READ = {
  trusted: (params) => ({
    result: {
      config: { projects: { [params.cwd]: { trust_level: "trusted" } } }
    }
  }),
  untrusted: (params) => ({
    result: {
      config: { projects: { [params.cwd]: { trust_level: "untrusted" } } }
    }
  }),
  absent: () => ({ result: { config: { projects: {} } } }),
  "no-level": (params) => ({
    result: { config: { projects: { [params.cwd]: {} } } }
  }),
  "wrong-level": (params) => ({
    result: { config: { projects: { [params.cwd]: { trust_level: "maybe" } } } }
  }),
  unreadable: () => ({ error: { code: -32603, message: "config unreadable" } }),
  "config-missing": () => ({ result: {} }),
  // The real App Server 0.169.0 answer for a user with no project decision.
  "null-projects": () => ({ result: { config: { projects: null } } })
};

// The mcp_servers of the configuration, which Codex reports with the trust answer: two stdio servers (one with its own
// env), one HTTP server (a url, no command) and one name with a dot. Every config answer carries them.
export const MCP_SERVERS = {
  "fake-stdio": {
    command: "node",
    args: ["server.mjs"],
    env: { OWN_VAR: "kept" }
  },
  "fake-stdio-plain": { command: "node", args: ["plain.mjs"] },
  "fake-http": { url: "https://example.test/mcp" },
  "fake.dotted": { command: "node", args: ["dotted.mjs"] }
};

export function withServers(answer) {
  const config = answer.result?.config;
  if (!config) return answer;
  return {
    ...answer,
    result: {
      ...answer.result,
      config: { ...config, mcp_servers: MCP_SERVERS }
    }
  };
}

// FAKE_MCP_STATE: how the mARC MCP server starts in the thread that the fixture opens. The startup
// notifications come before the opening answer or after it, and mcpServerStatus/list answers the
// readiness request of the driver. Values:
//   connected     (default) starting and ready come before the opening answer; the list says connected
//   event-first   the list says starting; ready comes before the opening answer, as a notification
//   late-ready    the list says starting; ready comes 100 ms after the opening answer
//   never         the list says starting, and no ready ever comes
//   other-thread  ready comes for another thread only; the list says starting
//   failed        startup failed, both in the notification and in the list
//   tools-error   the list says connected with a tool catalog error
//   slow          the list says starting for FAKE_MCP_STARTING_READS reads (default 0), then connected
export const MCP_STATE = process.env.FAKE_MCP_STATE || "connected";
export const STARTING_READS = Number(process.env.FAKE_MCP_STARTING_READS ?? 0);
export let slowReads = 0;
export const MCP_NAME = "mcp-marc";
export const startupEvent = (status, threadId = THREAD_ID) => ({
  method: "mcpServer/startupStatus/updated",
  params: { threadId, name: MCP_NAME, status, error: null }
});
export const listedAs = (entry) => ({
  result: {
    data: [{ name: MCP_NAME, toolsError: null, toolCount: 0, ...entry }]
  }
});
export const MCP_LIST = {
  connected: () => listedAs({ runtimeStatus: "connected", toolCount: 28 }),
  "event-first": () => listedAs({ runtimeStatus: "starting" }),
  "late-ready": () => listedAs({ runtimeStatus: "starting" }),
  never: () => listedAs({ runtimeStatus: "starting" }),
  "other-thread": () => listedAs({ runtimeStatus: "starting" }),
  failed: () => listedAs({ runtimeStatus: "failed", toolsError: "" }),
  "tools-error": () =>
    listedAs({ runtimeStatus: "connected", toolsError: "catalog unavailable" }),
  slow: () => {
    slowReads += 1;
    if (slowReads <= STARTING_READS)
      return listedAs({ runtimeStatus: "starting" });
    return listedAs({ runtimeStatus: "connected", toolCount: 28 });
  }
};
/** The startup notifications of each MCP state, sent through the host's own writer when the thread opens. */
export function startupAtOpenOf(send) {
  return {
    connected: () => {
      send(startupEvent("starting"));
      send(startupEvent("ready"));
    },
    "event-first": () => send(startupEvent("ready")),
    "late-ready": () => setTimeout(() => send(startupEvent("ready")), 100),
    never: () => undefined,
    "other-thread": () => send(startupEvent("ready", "other-thread")),
    failed: () => send(startupEvent("failed")),
    "tools-error": () => send(startupEvent("ready")),
    slow: () => undefined
  };
}
