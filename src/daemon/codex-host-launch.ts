/**
 * Finds the Codex CLI a workspace's host starts from, with the same resolver and version floor the supervised turns
 * use. A host starts only when the native binary is found and supported, and each refusal names its reason.
 */
import { codexTurnEnv } from "./codex-turn-env.js";
import { probeCodexExecutable } from "./codex-executable.js";
import { CODEX_RESOLVER, type CodexResolverPort } from "./codex-resolver.js";
import { DEFAULT_TURN_PORTS } from "./supervision-turn-process.js";
import type { CodexHostLaunch } from "./codex-host-process.js";

/**
 * The native Codex a host starts from, as the daemon resolved it: a local path and the managed-install variables of a
 * package install. It carries no secret, so a client may start the same native without resolving it again.
 */
export type CodexNative = {
  nativePath: string;
  packageEnv: Record<string, string>;
};

export type CodexHostLaunchResult =
  | { status: "ready"; launch: CodexHostLaunch; native: CodexNative }
  | { status: "refused"; reason: string };

/** Resolves how a workspace's host starts. Tests inject a fake; production uses the shared resolver. */
export interface CodexHostLaunchPort {
  resolve(workspaceRoot: string): Promise<CodexHostLaunchResult>;
  /**
   * The path the resolver finds now, with no version probe: a ready host checks it on each use, so it stays cheap.
   * Absent means the port cannot tell, and a ready host is kept.
   */
  executable?(workspaceRoot: string): Promise<string | undefined>;
}

/** The production launch: the shared resolver, the executable probe, and no version gate. */
export function createCodexHostLaunch(
  resolver: CodexResolverPort
): CodexHostLaunchPort {
  return {
    resolve: (workspaceRoot) => resolveLaunch(resolver, workspaceRoot),
    executable: (workspaceRoot) => resolvedPathOf(resolver, workspaceRoot)
  };
}

async function resolvedPathOf(
  resolver: CodexResolverPort,
  workspaceRoot: string
): Promise<string | undefined> {
  const resolution = await resolver.resolve({
    cwd: workspaceRoot,
    env: process.env,
    platform: process.platform,
    arch: process.arch
  });
  return resolution.status === "resolved" ? resolution.nativePath : undefined;
}

/** The production launch port, backed by the resolver the supervised turns use. */
export const CODEX_HOST_LAUNCH: CodexHostLaunchPort =
  createCodexHostLaunch(CODEX_RESOLVER);

async function resolveLaunch(
  resolver: CodexResolverPort,
  workspaceRoot: string
): Promise<CodexHostLaunchResult> {
  const resolution = await resolver.resolve({
    cwd: workspaceRoot,
    env: process.env,
    platform: process.platform,
    arch: process.arch
  });
  if (resolution.status === "diagnostic") {
    return {
      status: "refused",
      reason:
        resolution.probeFailed === true
          ? "codex_probe_failed"
          : "codex_cli_missing"
    };
  }
  const env = codexTurnEnv(
    process.env,
    undefined,
    process.platform,
    resolution.packageEnv
  );
  const probe = await probeCodexExecutable({
    executable: resolution.nativePath,
    ports: DEFAULT_TURN_PORTS,
    cwd: workspaceRoot,
    env
  });
  const native = {
    nativePath: resolution.nativePath,
    packageEnv: resolution.packageEnv
  };
  return checkedLaunch(probe, workspaceRoot, env, native);
}

function checkedLaunch(
  probe: Awaited<ReturnType<typeof probeCodexExecutable>>,
  workspaceRoot: string,
  env: Record<string, string>,
  native: CodexNative
): CodexHostLaunchResult {
  if (probe.status === "unavailable") {
    return { status: "refused", reason: "codex_probe_failed" };
  }
  return {
    status: "ready",
    launch: { command: probe.path, leading: [], cwd: workspaceRoot, env },
    native
  };
}
