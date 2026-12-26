/**
 * The lifecycle hooks of the host registry, bound to the controller and the owners. A stopped host frees the owners of
 * its generation at once, without waiting for its link to close, so a link that fails or never ends cannot keep a slot
 * held. A ready host frees the owners that earlier generations left behind before its sessions are claimed. Each step
 * that fails is reported to the daemon log, and no step stops the other.
 */
import type { HostController } from "./codex-host-controller.js";
import type { CodexHostHooks } from "./codex-host-registry.js";
import type { HostedOwners } from "./codex-host-owners.js";
import { errorText, reportHostFault } from "./codex-host-report.js";

export type HostHooksDeps = {
  controller: Pick<
    HostController,
    "generationOf" | "hostStopped" | "hostReady"
  >;
  /** Read at each hook, because the owners are bound after the registry is built. */
  owners: () => HostedOwners | undefined;
  report?: (message: string) => void;
};

export function hostHooksOf(deps: HostHooksDeps): CodexHostHooks {
  const report = deps.report ?? reportHostFault;

  async function step(
    what: string,
    run: () => Promise<unknown> | undefined
  ): Promise<void> {
    try {
      await run();
    } catch (error) {
      report(`${what} failed: ${errorText(error)}`);
    }
  }

  async function releaseStopped(
    workspaceKey: string,
    generation: number | undefined
  ): Promise<void> {
    if (generation === undefined) {
      report(
        "the owners of a stopped host were not freed: no generation was recorded for its key"
      );
      return;
    }
    await step("release of the owners of the stopped host", () =>
      deps.owners()?.stopped(workspaceKey, generation)
    );
  }

  return {
    async onReady(info) {
      await step("release of the owners of earlier generations", () =>
        deps.owners()?.releaseOlder(info.workspaceKey, info.generation)
      );
      return deps.controller.hostReady(info);
    },

    async onStopped(workspaceKey) {
      const generation = deps.controller.generationOf(workspaceKey);
      const released = releaseStopped(workspaceKey, generation);
      const closed = step("close of the host link", () =>
        deps.controller.hostStopped(workspaceKey)
      );
      await Promise.all([released, closed]);
    }
  };
}
