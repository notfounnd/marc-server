/**
 * Finds the Codex CLI a turn runs from, without any configuration. The first candidate that exists decides: the
 * resolution table reads it to its native binary, and an opaque binary is proven by the controlled probe. A
 * candidate that is broken is a diagnostic, never a silent fall through to another installation. The probe's
 * result is kept while the shim and the native binary it found keep their size and modification time.
 */

import {
  resolveCandidate,
  type CodexFiles,
  type FileFacts,
  type Resolution,
  type TableContext
} from "../core/codex-resolution.js";
import { NODE_CODEX_FS } from "./codex-fs-port.js";
import { codexTurnEnv } from "./codex-turn-env.js";
import {
  candidatesOf,
  WINDOWS_REGISTRY_PORT,
  type Candidate,
  type RegistryPort
} from "./codex-path-search.js";
import {
  probeOpaqueShim,
  NODE_PROBE_PORTS,
  type OpaqueProbeInput,
  type OpaqueProbeResult
} from "./codex-opaque-probe.js";

export type CodexResolveInput = {
  /** The cwd the turn opens in. */
  cwd: string;
  /** The daemon's environment, which the search reads for PATH and PATHEXT. */
  env: Readonly<Record<string, string | undefined>>;
  platform: NodeJS.Platform;
  arch: string;
};

export type CodexResolution =
  | {
      status: "resolved";
      nativePath: string;
      /** The manager and the source, for example "npm via PATH". */
      origin: string;
      /** The managed-install variables of a package install, and none for a standalone native. */
      packageEnv: Record<string, string>;
    }
  | {
      status: "diagnostic";
      detail: string;
      /** True when the controlled probe of an opaque shim refused: the detail is the probe's own reading. */
      probeFailed?: boolean;
    };

export interface CodexResolverPort {
  resolve(input: CodexResolveInput): Promise<CodexResolution>;
}

export type CodexResolverDeps = {
  files: CodexFiles;
  registry: RegistryPort;
  /** Proves the native child of an opaque shim. Production runs the controlled probe; tests inject a fake. */
  probe(input: OpaqueProbeInput): Promise<OpaqueProbeResult>;
};

type ProbeMemo = {
  shimSignature: string;
  nativePath: string;
  nativeSignature: string;
};

export function createCodexResolver(
  deps: CodexResolverDeps
): CodexResolverPort {
  const memo = new Map<string, ProbeMemo>();
  return {
    resolve: (input) => resolveWith(input, deps, memo)
  };
}

/** The production resolver: the real filesystem, the Windows registry, and the controlled probe. */
export const CODEX_RESOLVER: CodexResolverPort = createCodexResolver({
  files: NODE_CODEX_FS,
  registry: WINDOWS_REGISTRY_PORT,
  probe: (input) => probeOpaqueShim(input, NODE_PROBE_PORTS)
});

async function resolveWith(
  input: CodexResolveInput,
  deps: CodexResolverDeps,
  memo: Map<string, ProbeMemo>
): Promise<CodexResolution> {
  const candidates = await candidatesOf({
    env: input.env,
    platform: input.platform,
    registry: deps.registry
  });
  const first = await firstExisting(candidates, deps.files);
  if (first === undefined) {
    return {
      status: "diagnostic",
      detail: `no codex candidate exists (${candidates.length} paths tried)`
    };
  }
  const ctx: TableContext = {
    files: deps.files,
    platform: input.platform,
    arch: input.arch
  };
  const resolution = await resolveCandidate(first.path, ctx);
  return finish(resolution, first, input, deps, ctx, memo);
}

async function firstExisting(
  candidates: readonly Candidate[],
  files: CodexFiles
): Promise<Candidate | undefined> {
  for (const candidate of candidates) {
    const facts = await files.stat(candidate.path);
    if (facts?.isFile === true) return candidate;
  }
  return undefined;
}

async function finish(
  resolution: Resolution,
  candidate: Candidate,
  input: CodexResolveInput,
  deps: CodexResolverDeps,
  ctx: TableContext,
  memo: Map<string, ProbeMemo>
): Promise<CodexResolution> {
  if (resolution.status === "diagnostic") {
    return {
      status: "diagnostic",
      detail: `${resolution.code} at ${resolution.path} (${candidate.source})`
    };
  }
  if (resolution.status === "native") {
    return resolved(
      resolution.nativePath,
      resolution.manager,
      candidate,
      resolution.packageEnv
    );
  }
  return probed(resolution.path, candidate, input, deps, ctx, memo);
}

/** An opaque shim: its native child comes from the memo while both files are unchanged, and from the probe otherwise. */
async function probed(
  shimPath: string,
  candidate: Candidate,
  input: CodexResolveInput,
  deps: CodexResolverDeps,
  ctx: TableContext,
  memo: Map<string, ProbeMemo>
): Promise<CodexResolution> {
  const shimSignature = await signatureOf(shimPath, deps.files);
  const remembered = memo.get(shimPath);
  const nativePath = await rememberedNative(
    remembered,
    shimSignature,
    deps.files
  );
  const native = nativePath ?? (await probeNative(shimPath, input, deps, ctx));
  if (typeof native !== "string") {
    return { status: "diagnostic", detail: native.detail, probeFailed: true };
  }
  const nativeResolution = await resolveCandidate(native, ctx);
  if (nativeResolution.status !== "native") {
    return {
      status: "diagnostic",
      detail: `the probed child ${native} is not a native codex`,
      probeFailed: true
    };
  }
  memo.set(shimPath, {
    shimSignature,
    nativePath: nativeResolution.nativePath,
    nativeSignature: await signatureOf(nativeResolution.nativePath, deps.files)
  });
  return resolved(
    nativeResolution.nativePath,
    nativeResolution.manager,
    candidate,
    nativeResolution.packageEnv
  );
}

async function rememberedNative(
  remembered: ProbeMemo | undefined,
  shimSignature: string,
  files: CodexFiles
): Promise<string | undefined> {
  if (remembered === undefined) return undefined;
  if (remembered.shimSignature !== shimSignature) return undefined;
  const nativeSignature = await signatureOf(remembered.nativePath, files);
  if (nativeSignature !== remembered.nativeSignature) return undefined;
  return remembered.nativePath;
}

/** The probe's own refusal, carried unchanged into the resolution instead of a generic reading of it. */
type ProbeRefusal = { detail: string };

async function probeNative(
  shimPath: string,
  input: CodexResolveInput,
  deps: CodexResolverDeps,
  ctx: TableContext
): Promise<string | ProbeRefusal> {
  const result = await deps.probe({
    shimPath,
    platform: input.platform,
    env: codexTurnEnv(input.env, "codex-probe", input.platform),
    isNative: async (path) =>
      (await resolveCandidate(path, ctx)).status === "native"
  });
  if (result.status === "diagnostic") return { detail: result.detail };
  return result.nativePath;
}

function resolved(
  nativePath: string,
  manager: string,
  candidate: Candidate,
  packageEnv: Record<string, string>
): CodexResolution {
  return {
    status: "resolved",
    nativePath,
    origin: `${manager} via ${candidate.source}`,
    packageEnv
  };
}

async function signatureOf(path: string, files: CodexFiles): Promise<string> {
  const facts: FileFacts | undefined = await files.stat(path);
  if (facts === undefined) return "";
  return `${facts.size}:${facts.mtimeMs}`;
}
