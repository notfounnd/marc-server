/**
 * What a stale-owner release reads of a workspace's host entry, and the bound it frees below. The registry hands out the
 * view; the copy route reads it and the owners' bound in the same synchronous step, before it reads the bindings.
 */
import type { HostPhase } from "../core/codex-host-policy.js";
import { workspaceKeyOf } from "./codex-host-endpoint.js";

/** The phase of a host entry and the generation it last ran under. */
export type EntryView = { phase: HostPhase; generation: number };

/** The entry of a workspace, found by its key among the registry's entries, or undefined when the key has none. */
export function viewOfKey(
  entries: ReadonlyMap<string, EntryView>,
  workspaceRoot: string,
  platform: NodeJS.Platform
): EntryView | undefined {
  return entries.get(workspaceKeyOf(workspaceRoot, platform));
}

/**
 * The generation below which a hosted owner of the key is dead, or undefined when nothing may be freed. A ready host
 * frees the owners of its earlier generations. Any other entry keeps the generation of its last host, which is dead, and
 * a start takes a larger number, so the owners up to that generation are dead and the next start's owners are not.
 */
export function staleBoundOf(view: EntryView | undefined): number | undefined {
  if (view === undefined) return undefined;
  return view.phase === "ready" ? view.generation : view.generation + 1;
}
