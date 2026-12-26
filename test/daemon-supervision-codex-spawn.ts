import { spawn, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { TurnPorts } from "../src/daemon/supervision-turn-process.js";
import { ManualTimers } from "./manual-scheduler.js";
import { FAKE_THREAD_ID } from "./daemon-codex-app-server-fixtures.js";

export const FAKE_APP_SERVER = fileURLToPath(
  new URL("./fixtures/supervision-fake-codex-appserver.mjs", import.meta.url)
);

export type ProbeKind = "fixture" | "wrong-version" | "old-version";

export type Run = {
  scenario: string;
  logFile: string;
  children: ChildProcess[];
  probe: ProbeKind;
  trust: string;
  missingMethod: string;
  /** How the mARC MCP server starts in the fixture: one of the FAKE_MCP_STATE values of the fixture. */
  mcpState: string;
  /** The arguments of each spawn, in order, so a test can read the argv the executor used. */
  spawnArgs: string[][];
};

/** The node arguments of each spawn, by probe kind. Turns always run the fixture. */
const SPAWN_ARGV: Record<ProbeKind, (args: readonly string[]) => string[]> = {
  fixture: (args) => [FAKE_APP_SERVER, ...args],
  "wrong-version": () => ["-e", "process.stdout.write('not codex\\n')"],
  "old-version": () => ["-e", "process.stdout.write('codex-cli 0.166.0\\n')"]
};

/** A spawn port that runs the fixture for any command, as the real App Server would be run. */
export function fixturePorts(run: Run): TurnPorts {
  // The turn's deadline and heartbeat timers never fire on their own: a test that needs one fires it by hand.
  const timers = new ManualTimers();
  return {
    spawn: (_command, args, options) => {
      run.spawnArgs.push([...args]);
      const env = {
        ...options.env,
        FAKE_SCENARIO: run.scenario,
        FAKE_LOG_FILE: run.logFile,
        FAKE_THREAD_ID,
        FAKE_TRUST: run.trust,
        FAKE_MISSING_METHOD: run.missingMethod,
        FAKE_MCP_STATE: run.mcpState
      };
      const child = spawn(process.execPath, SPAWN_ARGV[run.probe](args), {
        ...options,
        env
      });
      run.children.push(child);
      return child;
    },
    now: () => Date.now(),
    setTimer: (fire, ms) => timers.setTimer(fire, ms),
    clearTimer: (handle) => (handle as { cancel(): void }).cancel(),
    heartbeatMs: 60 * 60 * 1000
  };
}
