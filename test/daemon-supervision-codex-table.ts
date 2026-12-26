import type { ProcessTablePort } from "../src/daemon/process-table-os.js";
import type { Run } from "./daemon-supervision-codex-harness.js";

/** The fixed instant the OS table reports for the App Server the test spawns. */
export const START_MS = Date.parse("2026-11-14T12:00:00.000Z");

/** The OS table: the newest spawned child, with a fixed start instant the card records. */
export function tableOf(run: Run): ProcessTablePort {
  return {
    list: async () => {
      const child = run.children.at(-1);
      const pid = child?.pid ?? 0;
      return {
        status: "available",
        rows: [{ pid, ppid: 1, startedAt: START_MS }]
      };
    }
  };
}
