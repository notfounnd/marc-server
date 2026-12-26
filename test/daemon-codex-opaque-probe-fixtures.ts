import { EventEmitter } from "node:events";
import type { ChildProcess, SpawnOptions } from "node:child_process";
import { PassThrough } from "node:stream";
import {
  probeOpaqueShim,
  type OpaqueProbePorts
} from "../src/daemon/codex-opaque-probe.js";
import {
  descendantRowsOf,
  type ExecutableRow
} from "../src/core/process-table.js";

export const SHIM = "C:\\nvm\\codex.exe";
export const NATIVE_A = "C:\\instA\\codex.exe";
export const NATIVE_B = "C:\\instB\\codex.exe";
export const NATIVE_C = "C:\\instC\\codex.exe";
export const NATIVES = [NATIVE_A, NATIVE_B, NATIVE_C];

/** The rows of one shim tree (pid 1000) beside another install's tree (pid 2000), both at version 0.169.0. */
export function tableRows(): ExecutableRow[] {
  return [
    { pid: 1000, ppid: 1, startedAt: 111, executablePath: SHIM },
    {
      pid: 1001,
      ppid: 1000,
      startedAt: 112,
      executablePath: "C:\\Windows\\cmd.exe"
    },
    {
      pid: 1002,
      ppid: 1001,
      startedAt: 113,
      executablePath: "C:\\node\\node.exe"
    },
    { pid: 1003, ppid: 1002, startedAt: 114, executablePath: NATIVE_A },
    {
      pid: 2000,
      ppid: 1,
      startedAt: 210,
      executablePath: "C:\\shimB\\codex.exe"
    },
    { pid: 2003, ppid: 2000, startedAt: 214, executablePath: NATIVE_B }
  ];
}

/** Answers `initialize` the way the App Server does, or never answers at all. */
export const ANSWERS: Record<
  "answers" | "silent",
  (line: Record<string, unknown>, out: PassThrough) => void
> = {
  answers: (message, out) => {
    out.write(`${JSON.stringify({ id: message.id, result: {} })}\n`);
  },
  silent: () => undefined
};

export type Setup = {
  rows: ExecutableRow[];
  /** Runs after each table reading, so a test can change the table between the two readings. */
  onRead: () => void;
  readings: number;
  spawned: {
    command: string;
    args: readonly string[];
    options: SpawnOptions;
  }[];
  methods: string[];
  killed: number[];
  killedPids: number[];
  removed: string[];
  timers: { fire: () => void; ms: number }[];
  timerRegistered: { promise: Promise<void>; raise: () => void };
  /** The order of the folder creations and the spawns, so a test can prove the home existed before the shim. */
  order: string[];
  made: string[];
  /** When true, creating a folder fails, as a denied or full temporary folder would. */
  makeDirOutcome: "ok" | "denied";
};

/** A promise the test awaits, and the function that settles it. */
export function signal(): { promise: Promise<void>; raise: () => void } {
  let raise: () => void = () => undefined;
  const promise = new Promise<void>((resolve) => {
    raise = resolve;
  });
  return { promise, raise };
}

/** What the directory creation does: it succeeds, or it is denied, as the scenario declares. */
export const DIR_BY_OUTCOME: Record<"ok" | "denied", () => void> = {
  ok: () => undefined,
  denied: () => {
    throw new Error("denied");
  }
};

/** The start instant a native child reports at the second reading, by pid. Other pids keep their own. */
export const START_OVERRIDE_BY_PID: Record<number, { startedAt: number }> = {
  1003: { startedAt: 999 }
};

export function setupOf(rows: ExecutableRow[] = tableRows()): Setup {
  return {
    rows,
    onRead: () => undefined,
    readings: 0,
    spawned: [],
    methods: [],
    killed: [],
    killedPids: [],
    removed: [],
    timers: [],
    timerRegistered: signal(),
    order: [],
    made: [],
    makeDirOutcome: "ok"
  };
}

/** A fake App Server child: it records each request, answers as its mode says, and exits when its stdin ends. */
export function childOf(
  setup: Setup,
  mode: "answers" | "silent",
  pid: number,
  onEnd: () => void
): ChildProcess {
  const stdout = new PassThrough();
  const stdin = new PassThrough();
  let pending = "";
  stdin.on("data", (chunk: Buffer) => {
    pending += chunk.toString("utf8");
    const lines = pending.split("\n");
    pending = lines.pop() ?? "";
    for (const line of lines) {
      const message = JSON.parse(line) as Record<string, unknown>;
      setup.methods.push(String(message.method));
      ANSWERS[mode](message, stdout);
    }
  });
  const child = new EventEmitter();
  Object.assign(child, {
    pid,
    stdin,
    stdout,
    stderr: null,
    exitCode: null as number | null,
    signalCode: null,
    kill: () => true
  });
  stdin.on("finish", () => {
    Object.assign(child, { exitCode: 0 });
    onEnd();
    child.emit("exit", 0, null);
  });
  return child as unknown as ChildProcess;
}

export function portsOf(setup: Setup, child: ChildProcess): OpaqueProbePorts {
  return {
    spawn: (command, args, options) => {
      setup.order.push("spawn");
      setup.spawned.push({ command, args, options });
      queueMicrotask(() => child.emit("spawn"));
      return child;
    },
    table: async () => {
      setup.readings += 1;
      const rows = [...setup.rows];
      setup.onRead();
      return { status: "available", rows };
    },
    makeTempDir: async () => "C:\\tmp\\marc-codex-probe-1",
    makeDir: async (path) => {
      setup.order.push(`makedir ${path}`);
      DIR_BY_OUTCOME[setup.makeDirOutcome]();
      setup.made.push(path);
    },
    removeDir: async (path) => {
      setup.removed.push(path);
    },
    killTree: (_child, pid) => {
      setup.killed.push(pid);
    },
    killPid: (pid) => {
      setup.killedPids.push(pid);
    },
    setTimer: (fire, ms) => {
      setup.timers.push({ fire, ms });
      setup.timerRegistered.raise();
      return setup.timers.length;
    },
    clearTimer: () => undefined
  };
}

export const NATIVES_ONLY = async (path: string) => NATIVES.includes(path);

export function probeWith(
  setup: Setup,
  mode: "answers" | "silent" = "answers"
) {
  const child = childOf(setup, mode, 1000, () => {
    const tree = descendantRowsOf(setup.rows, 1000).map((row) => row.pid);
    setup.rows = setup.rows.filter(
      (row) => row.pid !== 1000 && !tree.includes(row.pid)
    );
  });
  return probeOpaqueShim(
    {
      shimPath: SHIM,
      platform: "win32",
      env: { PATH: "C:\\Windows" },
      isNative: NATIVES_ONLY
    },
    portsOf(setup, child)
  );
}
