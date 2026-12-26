import fs from "node:fs/promises";
import path from "node:path";
import type { DaemonRuntimeState } from "../core/types.js";
import { writeFileAtomically } from "../core/write-coordination.js";
import { createSerializer } from "./registry-file.js";

/**
 * The daemon's runtime state file, daemon.json. Patches, writes and removals share one queue, so a patch never
 * writes back a state that another operation has replaced, and no patch recreates the file after a removal.
 * Writes are atomic, so a reader never sees a file cut short by a write in progress.
 */
const stateQueue = createSerializer();

export function daemonStatePath(dataDir: string): string {
  return path.join(dataDir, "daemon.json");
}

/** The text of the state file, or undefined when the file does not exist. Any other read error still throws. */
async function readStateText(statePath: string): Promise<string | undefined> {
  try {
    return await fs.readFile(statePath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

/**
 * A missing file reads as absent. A file that is not valid JSON throws its SyntaxError, so the status and the
 * open paths see the damage instead of a daemon that looks stopped.
 */
export async function readDaemonRuntimeState(
  dataDir: string
): Promise<DaemonRuntimeState | undefined> {
  const text = await readStateText(daemonStatePath(dataDir));
  if (text === undefined) return undefined;
  const parsed = JSON.parse(text) as Partial<DaemonRuntimeState>;
  if (parsed.version !== 1 || typeof parsed.pid !== "number") return undefined;
  return parsed as DaemonRuntimeState;
}

/**
 * A patch merges into a complete state. A file that is not valid JSON has none, so the patch writes nothing and
 * returns without error. Any other read error still propagates.
 */
async function readStateForPatch(
  dataDir: string
): Promise<DaemonRuntimeState | undefined> {
  try {
    return await readDaemonRuntimeState(dataDir);
  } catch (error) {
    if (error instanceof SyntaxError) return undefined;
    throw error;
  }
}

async function writeStateFile(state: DaemonRuntimeState): Promise<void> {
  await writeFileAtomically(
    daemonStatePath(state.dataDir),
    `${JSON.stringify(state, null, 2)}\n`
  );
}

export function writeDaemonRuntimeState(
  state: DaemonRuntimeState
): Promise<void> {
  return stateQueue(() => writeStateFile(state));
}

export function patchDaemonRuntimeState(
  dataDir: string,
  patch: Partial<
    Pick<DaemonRuntimeState, "lastActivityAt" | "activeUiClients" | "leases">
  >
): Promise<void> {
  return stateQueue(async () => {
    const state = await readStateForPatch(dataDir);
    if (!state) return;
    await writeStateFile({ ...state, ...patch });
  });
}

export function removeDaemonRuntimeState(dataDir: string): Promise<void> {
  return stateQueue(() =>
    fs.rm(daemonStatePath(dataDir), { force: true }).then(() => undefined)
  );
}
