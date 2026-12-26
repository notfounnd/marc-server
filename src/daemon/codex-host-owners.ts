/**
 * The owners a Codex host of this daemon holds. A host that stops frees the owners of its generation, and a daemon that
 * starts frees every owner of an earlier generation, since no host of that generation is theirs any more. A thread the
 * host reopens under a new generation is claimed through the registry's own acquire, so its owner moves to that
 * generation, or the thread stays off the host when another live owner holds it. Every write goes through the registry's
 * queue step.
 */
import { randomUUID } from "node:crypto";
import type { HostSession } from "../core/codex-host-record.js";
import type { SessionBinding } from "../core/session-slots.js";
import type { WorkspaceInfo } from "../core/types.js";
import { workspaceKeyOf } from "./codex-host-endpoint.js";
import type { SessionRegistry, SessionProbe } from "./session-registry.js";
import { reportHostFault } from "./codex-host-report.js";

export type HostedOwnersDeps = {
  registry: SessionRegistry;
  workspaces: () => Promise<WorkspaceInfo[]>;
  /** The probe that judges a slot's owner, the same one the views and the acquire use. */
  probeOf: (workspace: WorkspaceInfo) => SessionProbe;
  hostId: string;
  platform: NodeJS.Platform;
  /** Where a release the registry refuses is reported. The daemon log by default. */
  report?: (message: string) => void;
};

export type HostedOwners = {
  /** Frees the owners the host of one workspace key held under its generation. */
  stopped(workspaceKey: string, generation: number): Promise<void>;
  /** Frees the owners the host of one workspace key left under any earlier generation, when a new host is ready. */
  releaseOlder(workspaceKey: string, generation: number): Promise<void>;
  /** Frees every owner this daemon's hosts held under an earlier generation. */
  startup(): Promise<void>;
  /**
   * Whether a session may be reopened on the host under this generation. The session names its slot by the pair of its
   * mARC thread and its native id. Its owner already is this host's, under the same generation, or it is taken now. A
   * session another live owner holds answers false. A session with no slot holds no owner, so it answers true.
   */
  claim(
    workspaceRoot: string,
    session: HostSession,
    generation: number
  ): Promise<boolean>;
};

/** What a Codex session's own slot reads as: its binding, no slot, or a thread whose registry file cannot be read. */
type SlotRead =
  | { status: "found"; binding: SessionBinding }
  | { status: "none" }
  | { status: "unreadable"; reason: string };

export function createHostedOwners(deps: HostedOwnersDeps): HostedOwners {
  const report = deps.report ?? reportHostFault;

  async function keyMapOf(): Promise<Map<string, string>> {
    return new Map(
      (await deps.workspaces()).map((workspace): [string, string] => [
        workspace.id,
        workspaceKeyOf(workspace.rootPath, deps.platform)
      ])
    );
  }

  /**
   * The hosted owners of this host that the readable threads hold. A thread whose file cannot be read is named in the
   * report and skipped: its owners cannot be proven, and its file is neither repaired nor removed here.
   */
  async function hostedBindings(): Promise<SessionBinding[]> {
    const view = await deps.registry.readAvailable();
    if (view.status === "invalid") {
      report(
        `the registry cannot be read, so no hosted owner is freed: ${view.reason}`
      );
      return [];
    }
    for (const lost of view.invalid) {
      report(
        `thread ${lost.workspaceId}/${lost.threadId} has an unreadable registry file, so its owners are not freed: ${lost.reason}`
      );
    }
    return Object.values(view.file.slots).filter(
      (binding) =>
        binding.hostId === deps.hostId &&
        binding.owner.hostGeneration !== undefined
    );
  }

  async function releaseAll(bindings: SessionBinding[]): Promise<void> {
    for (const binding of bindings) {
      await releaseOf(binding);
    }
  }

  async function releaseOf(binding: SessionBinding): Promise<void> {
    const ownerToken = binding.owner.ownerToken;
    if (ownerToken === undefined) return;
    const answer = await deps.registry.release({
      slot: {
        workspaceId: binding.workspaceId,
        threadId: binding.threadId,
        profile: binding.profile
      },
      generation: binding.generation,
      ownerToken
    });
    if (answer.decision !== "released") {
      const outcome =
        answer.decision === "refused" ? answer.reason : answer.decision;
      report(
        `owner of ${binding.workspaceId}/${binding.threadId}/${binding.profile} was not released: ${outcome}`
      );
    }
  }

  /**
   * The slot of a Codex session: the mARC thread and its native id, both. A pair that is not complete names no slot.
   * Only the session's own thread is read, so a lost file in another thread decides nothing here. Several profiles may
   * share one mARC thread, so the native id tells their slots apart. A thread that cannot be read is not a thread with
   * no slot, and the caller answers for it differently.
   */
  async function slotOf(
    workspace: WorkspaceInfo,
    session: HostSession
  ): Promise<SlotRead> {
    if (session.threadId.length === 0) return { status: "none" };
    if (session.nativeSessionId.length === 0) return { status: "none" };
    const view = await deps.registry.read({
      workspaceId: workspace.id,
      threadId: session.threadId
    });
    if (view.status === "invalid") {
      return { status: "unreadable", reason: view.reason };
    }
    const binding = Object.values(view.file.slots).find(
      (candidate) =>
        candidate.workspaceId === workspace.id &&
        candidate.threadId === session.threadId &&
        candidate.nativeSessionId === session.nativeSessionId
    );
    return binding === undefined
      ? { status: "none" }
      : { status: "found", binding };
  }

  async function takeFor(
    workspace: WorkspaceInfo,
    binding: SessionBinding,
    generation: number
  ): Promise<boolean> {
    const answer = await deps.registry.acquire(
      {
        slot: {
          workspaceId: binding.workspaceId,
          threadId: binding.threadId,
          profile: binding.profile
        },
        expectedGeneration: binding.generation,
        hostId: deps.hostId,
        client: "codex",
        runId: randomUUID(),
        hostGeneration: generation
      },
      deps.probeOf(workspace)
    );
    return answer.decision === "acquired";
  }

  return {
    async stopped(workspaceKey, generation) {
      const keyOf = await keyMapOf();
      const bindings = await hostedBindings();
      await releaseAll(
        bindings.filter(
          (binding) =>
            binding.owner.hostGeneration === generation &&
            keyOf.get(binding.workspaceId) === workspaceKey
        )
      );
    },

    async releaseOlder(workspaceKey, generation) {
      const keyOf = await keyMapOf();
      const bindings = await hostedBindings();
      await releaseAll(
        bindings.filter((binding) => {
          const older = binding.owner.hostGeneration;
          return (
            older !== undefined &&
            older < generation &&
            keyOf.get(binding.workspaceId) === workspaceKey
          );
        })
      );
    },

    async startup() {
      await releaseAll(await hostedBindings());
    },

    async claim(workspaceRoot, session, generation) {
      const workspace = (await deps.workspaces()).find(
        (candidate) => candidate.rootPath === workspaceRoot
      );
      if (workspace === undefined) return true;
      const slot = await slotOf(workspace, session);
      if (slot.status === "none") return true;
      if (slot.status === "unreadable") {
        report(
          `thread ${workspace.id}/${session.threadId} has an unreadable registry file, so the session is not reopened on the host: ${slot.reason}`
        );
        return false;
      }
      const { binding } = slot;
      if (binding.owner.hostGeneration === generation) {
        return binding.hostId === deps.hostId;
      }
      return takeFor(workspace, binding, generation);
    }
  };
}
