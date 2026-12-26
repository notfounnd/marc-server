/**
 * Starts the host of each workspace that a live Codex client names, once when the daemon starts. A client connected to
 * a host the previous daemon ran reconnects to the same URL, so that host must listen again before the client can. The
 * process table is read here only, at the start. A presence or view read never starts a host, and the host's own start
 * is deduplicated by the registry, so a second call for a workspace that is starting starts nothing.
 */
import type { CodexProcessesRead } from "../core/process-table.js";
import type { WorkspaceInfo } from "../core/types.js";

export type HostedClientRecoveryDeps = {
  workspaces(): Promise<WorkspaceInfo[]>;
  endpointOf(workspaceRoot: string): string;
  readResumes(): Promise<CodexProcessesRead>;
  ensure(workspaceRoot: string): Promise<unknown>;
};

/** The ids of the workspaces whose host was asked to start. An unreadable reading starts nothing. */
export async function recoverHostedClients(
  deps: HostedClientRecoveryDeps
): Promise<string[]> {
  const read = await deps.readResumes();
  if (read.status !== "available") return [];
  const remotes = new Set(
    read.resumes.flatMap((resume) =>
      resume.remote === undefined ? [] : [resume.remote]
    )
  );
  const started: string[] = [];
  for (const workspace of await deps.workspaces()) {
    if (!remotes.has(deps.endpointOf(workspace.rootPath))) continue;
    await deps.ensure(workspace.rootPath);
    started.push(workspace.id);
  }
  return started;
}
