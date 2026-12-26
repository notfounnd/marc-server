/**
 * The workspace trust gate of a Codex turn. Before a write-mode thread opens, the turn reads the configuration
 * that Codex itself derives for the cwd, through its own App Server, with `config/read`. The read writes nothing,
 * and only the decision and the names of the stdio MCP servers leave this module: the configuration content is never
 * logged, stored or reported.
 * Anything but a trusted decision refuses the open, so no `thread/start` or `thread/resume` is sent.
 */

import type { AppServerClient } from "./codex-app-server-client.js";
import { readRecord } from "./codex-app-server-types.js";
import {
  decideWorkspaceTrust,
  type ProjectScope,
  type ProjectTrustDecision
} from "../core/codex-trust.js";
import type { CodexTurnOutcome } from "./codex-app-server-types.js";
import { stdioServerNamesOf } from "./codex-supervisor-marker.js";

export type TrustRefusalOutcome = Extract<
  CodexTurnOutcome,
  "trust_untrusted" | "trust_absent" | "trust_unreadable"
>;

/** A refused open. Its outcome names the card reason; its message is the decision, and carries no configuration. */
export class TrustRefusal extends Error {
  readonly outcome: TrustRefusalOutcome;

  constructor(outcome: TrustRefusalOutcome, decision: ProjectTrustDecision) {
    super(`workspace trust is ${decision}`);
    this.name = "TrustRefusal";
    this.outcome = outcome;
  }
}

/** The outcome of each refused decision. A trusted decision is never refused. */
const REFUSAL_OUTCOME: Readonly<
  Record<Exclude<ProjectTrustDecision, "trusted">, TrustRefusalOutcome>
> = {
  untrusted: "trust_untrusted",
  absent: "trust_absent",
  inconsistent: "trust_unreadable"
};

/** The trust decision of the scope, and the names of the stdio MCP servers of the effective configuration. */
export interface WorkspaceConfigRead {
  decision: ProjectTrustDecision;
  stdioServers: string[];
}

/**
 * Reads the trust decision and the stdio MCP servers of the scope in one `config/read`. A failed read throws, and the
 * caller maps it. Only the names leave the read; the configuration content stays here.
 */
export async function readWorkspaceConfig(
  client: AppServerClient,
  scope: ProjectScope
): Promise<WorkspaceConfigRead> {
  const answer = await client.request("config/read", {
    cwd: scope.cwd,
    includeLayers: true
  });
  const config = readRecord(readRecord(answer)?.config);
  if (config === undefined)
    return { decision: "inconsistent", stdioServers: [] };
  return {
    decision: decideWorkspaceTrust(config.projects, scope),
    stdioServers: stdioServerNamesOf(config.mcp_servers)
  };
}

/** The trust decision of the scope alone. The hosted session reads only this, and its open sends no marker. */
export async function readWorkspaceTrust(
  client: AppServerClient,
  scope: ProjectScope
): Promise<ProjectTrustDecision> {
  return (await readWorkspaceConfig(client, scope)).decision;
}

/** The refusal of a decision that is not trusted, or undefined for a trusted one. */
export function refusalOf(
  decision: ProjectTrustDecision
): TrustRefusal | undefined {
  if (decision === "trusted") return undefined;
  return new TrustRefusal(REFUSAL_OUTCOME[decision], decision);
}
