import type { ChainLink } from "../src/core/client-ancestor.js";
import type { ChainDeps } from "../src/core/client-chain-os.js";
import type { ProcPort } from "../src/core/linux-proc.js";

export const BOOT = "boot-7f3a";
export const MCP = 300;
export const SHELL = 200;
export const CLAUDE = 150;
export const INIT = 1;

export type ProcSpec = {
  comm: string;
  ppid: number;
  starttime: number;
  exe?: string;
  cmdline?: string;
};

/** A fake `/proc`: each listed process has its stat, its executable and its command line, and every other path is absent. */
export function procFs(procs: Record<number, ProcSpec>): ProcPort {
  const files = new Map<string, string | undefined>([
    ["/proc/sys/kernel/random/boot_id", `${BOOT}\n`]
  ]);
  for (const [pid, spec] of Object.entries(procs)) {
    files.set(`/proc/${pid}/stat`, statOf(Number(pid), spec));
    files.set(`/proc/${pid}/cmdline`, spec.cmdline);
    files.set(`/proc/${pid}/exe`, spec.exe);
  }
  return {
    readText: async (path) => files.get(path),
    readLink: async (path) => files.get(path),
    listDir: async () => undefined
  };
}

export function statOf(pid: number, spec: ProcSpec): string {
  return `${pid} (${spec.comm}) S ${spec.ppid} 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 ${spec.starttime}`;
}

export function linuxDeps(
  procs: Record<number, ProcSpec>,
  levels = 8
): ChainDeps {
  return {
    platform: "linux",
    proc: procFs(procs),
    runner: async () => undefined,
    levels
  };
}

export const NODE_EXE = "/usr/bin/node";
export const CLI = "/usr/lib/node_modules/@anthropic-ai/claude-code/cli.js";
export const MCP_SERVER = "/srv/marc/dist/mcp/server.js";

/** The fields the rows compare. An unavailable reading has neither a walk end nor links. */
export type ReadingShape = {
  status: string;
  end?: string;
  links?: ChainLink[];
};
