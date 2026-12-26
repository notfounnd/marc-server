/**
 * The supervisor marker of a Codex turn, carried to the MCP servers. Codex gives a stdio MCP child only a fixed list of
 * variables, so the marker that the App Server receives never reaches the mARC MCP server or the tools it runs. A
 * thread opened by a supervised turn therefore overrides `mcp_servers.<name>.env.MARC_SUPERVISOR_RUN_ID` for each stdio
 * server. Codex merges the override key by key over the user's configuration, so the user's own env table stays.
 */

const MARKER = "MARC_SUPERVISOR_RUN_ID";

/**
 * The names of the stdio servers of the effective configuration. A server without a command (HTTP) is left out, and so
 * is a name with a dot, because the override key would be split at the dot.
 */
export function stdioServerNamesOf(mcpServers: unknown): string[] {
  if (!isRecord(mcpServers)) return [];
  return Object.entries(mcpServers)
    .filter(([name, server]) => !name.includes(".") && hasCommand(server))
    .map(([name]) => name);
}

/** The config overrides that name the run in every listed server. Without a run id there are none. */
export function supervisorMarkerConfig(
  runId: string | undefined,
  names: readonly string[]
): Record<string, string> {
  if (runId === undefined) return {};
  return Object.fromEntries(
    names.map((name) => [`mcp_servers.${name}.env.${MARKER}`, runId])
  );
}

function hasCommand(server: unknown): boolean {
  return isRecord(server) && typeof server.command === "string";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
