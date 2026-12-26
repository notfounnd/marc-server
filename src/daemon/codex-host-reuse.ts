/**
 * The reuse check of a ready Codex host, on each use of it. The resolver's executable is compared with the one the host
 * started with, and the host is replaced only when the change is proven and no use holds it. The check runs one at a
 * time per entry: a use that arrives during a decision waits for it, and never returns early as ready. The uses are
 * read again just before the old host stops; a doubt at any step keeps the host.
 */
import type { HostUse } from "../core/codex-host-policy.js";
import {
  readyOf,
  type HostAnswer,
  type HostEntry
} from "./codex-host-entry.js";
import type { CodexHostLaunchPort } from "./codex-host-launch.js";
import {
  executableSignatureOf,
  isInUse,
  replacementOf
} from "./codex-host-replacement.js";

export { executableSignatureOf } from "./codex-host-replacement.js";

export type HostReuseDeps = {
  launch: CodexHostLaunchPort;
  usageOf(workspaceKey: string, endpoint: string): Promise<HostUse>;
  stop(entry: HostEntry): Promise<void>;
  start(entry: HostEntry): Promise<HostAnswer>;
};

/** The reuse of one registry, bound once to its launch, its uses, its stop and its start. */
export function hostReuseOf(
  launch: CodexHostLaunchPort,
  usageOf: HostReuseDeps["usageOf"],
  stop: HostReuseDeps["stop"],
  start: HostReuseDeps["start"]
): (entry: HostEntry, again: () => Promise<HostAnswer>) => Promise<HostAnswer> {
  const deps: HostReuseDeps = { launch, usageOf, stop, start };
  return (entry, again) => reuseOf(deps, entry, again);
}

/**
 * The answer of a use of a ready host. A refused start after a replacement is the answer, so no ready host that is not
 * running is ever returned. When the host stopped meanwhile, the use starts it again.
 */
export async function reuseOf(
  deps: HostReuseDeps,
  entry: HostEntry,
  again: () => Promise<HostAnswer>
): Promise<HostAnswer> {
  entry.replacing ??= replaceIfChanged(deps, entry).finally(() => {
    entry.replacing = undefined;
  });
  const refused = await entry.replacing;
  if (refused !== undefined) return refused;
  if (entry.phase === "ready") return readyOf(entry);
  return again();
}

async function replaceIfChanged(
  deps: HostReuseDeps,
  entry: HostEntry
): Promise<HostAnswer | undefined> {
  const verdict = await replacementOf({
    current: entry.executable,
    resolved: await deps.launch.executable?.(entry.root),
    signatureOf: executableSignatureOf,
    usage: () => usageOf(deps, entry)
  });
  if (verdict.action === "keep") return undefined;
  const reconfirmed = await usageOf(deps, entry);
  if (reconfirmed === undefined || isInUse(reconfirmed)) return undefined;
  await deps.stop(entry);
  const answer = await deps.start(entry);
  return answer.status === "refused" ? answer : undefined;
}

/** The host's current uses, or undefined when they cannot be read, which never proves the host idle. */
async function usageOf(
  deps: HostReuseDeps,
  entry: HostEntry
): Promise<HostUse | undefined> {
  try {
    return await deps.usageOf(entry.key, entry.endpoint);
  } catch {
    return undefined;
  }
}
