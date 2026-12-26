/**
 * The Codex CLI candidates, in the order the resolver tries them: the PATH of the daemon's process, then the
 * Windows PATH that the installers write to the registry, then the official installer locations. On Windows
 * each directory is tried with each PATHEXT extension, in PATHEXT order. The App Server daemon's private
 * package, the desktop app and WSL are never candidates.
 */

import { execFile } from "node:child_process";
import { pathOpsOf } from "../core/codex-resolution.js";

export type CandidateSource = "PATH" | "registry PATH" | "official location";

export type Candidate = { path: string; source: CandidateSource };

/** The raw `Path` values of the Windows registry: the user's first, then the machine's. Empty when unreadable. */
export type RegistryPort = {
  readPathValues(): Promise<string[]>;
};

export type SearchInput = {
  env: Readonly<Record<string, string | undefined>>;
  platform: string;
  registry: RegistryPort;
};

const REGISTRY_KEYS = [
  "HKCU\\Environment",
  "HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment"
];

/** The candidates of a search, in order, without repeats. */
export async function candidatesOf(input: SearchInput): Promise<Candidate[]> {
  const processCandidates = pathCandidates(
    input,
    splitPath(valueOf(input.env, "PATH", input.platform), input.platform),
    "PATH"
  );
  const registryDirs =
    input.platform === "win32"
      ? expandedDirs(await input.registry.readPathValues(), input.env)
      : [];
  const registryCandidates = pathCandidates(
    input,
    registryDirs,
    "registry PATH"
  );
  const official = officialCandidates(input);
  return uniqueByPath(
    [...processCandidates, ...registryCandidates, ...official],
    input.platform
  );
}

/** The directories of the registry values: each `%NAME%` is expanded from the daemon's environment, and an unknown name stays. */
function expandedDirs(
  values: readonly string[],
  env: Readonly<Record<string, string | undefined>>
): string[] {
  return values.flatMap((value) =>
    value
      .replace(/%([^%]+)%/g, (whole, name: string) => {
        const expanded = valueOf(env, name, "win32");
        return expanded === undefined ? whole : expanded;
      })
      .split(";")
      .map((dir) => dir.trim())
      .filter((dir) => dir.length > 0)
  );
}

function pathCandidates(
  input: SearchInput,
  dirs: readonly string[],
  source: CandidateSource
): Candidate[] {
  const ops = pathOpsOf(input.platform);
  const names = executableNames(input);
  return dirs.flatMap((dir) =>
    names.map((name) => ({ path: ops.join(dir, name), source }))
  );
}

/** The file names a bare `codex` resolves to: each PATHEXT extension on Windows, the bare name elsewhere. */
function executableNames(input: SearchInput): string[] {
  if (input.platform !== "win32") return ["codex"];
  const extensions = (
    valueOf(input.env, "PATHEXT", "win32") ?? ".COM;.EXE;.BAT;.CMD"
  )
    .split(";")
    .map((extension) => extension.trim())
    .filter((extension) => extension.length > 0);
  return extensions.map((extension) => `codex${extension}`);
}

/** The official locations of the installers: the installer's own folder, the standalone current release, and the default prefixes. */
function officialCandidates(input: SearchInput): Candidate[] {
  const ops = pathOpsOf(input.platform);
  const env = input.env;
  const home = valueOf(
    env,
    input.platform === "win32" ? "USERPROFILE" : "HOME",
    input.platform
  );
  const codexHome =
    valueOf(env, "CODEX_HOME", input.platform) ??
    (home === undefined ? undefined : ops.join(home, ".codex"));
  const standalone =
    codexHome === undefined
      ? []
      : [
          ops.join(codexHome, "packages", "standalone", "current", "bin"),
          ops.join(codexHome, "packages", "standalone", "current")
        ];
  const installDir = valueOf(env, "CODEX_INSTALL_DIR", input.platform);
  const dirs =
    input.platform === "win32"
      ? [installDir, windowsInstallerDir(env, ops), ...standalone]
      : [
          installDir,
          home === undefined ? undefined : ops.join(home, ".local", "bin"),
          ...standalone,
          "/opt/homebrew/bin",
          "/usr/local/bin"
        ];
  const names = input.platform === "win32" ? ["codex.exe"] : ["codex"];
  return dirs
    .filter((dir): dir is string => dir !== undefined)
    .flatMap((dir) =>
      names.map((name) => ({
        path: ops.join(dir, name),
        source: "official location" as const
      }))
    );
}

function windowsInstallerDir(
  env: Readonly<Record<string, string | undefined>>,
  ops: ReturnType<typeof pathOpsOf>
): string | undefined {
  const localAppData = valueOf(env, "LOCALAPPDATA", "win32");
  if (localAppData === undefined) return undefined;
  return ops.join(localAppData, "Programs", "OpenAI", "Codex", "bin");
}

function splitPath(value: string | undefined, platform: string): string[] {
  if (value === undefined) return [];
  const separator = platform === "win32" ? ";" : ":";
  return value
    .split(separator)
    .map((dir) => dir.trim())
    .filter((dir) => dir.length > 0);
}

/** An environment value. Windows names are case-insensitive, so `Path` and `PATH` read the same value. */
function valueOf(
  env: Readonly<Record<string, string | undefined>>,
  name: string,
  platform: string
): string | undefined {
  if (platform !== "win32") return env[name];
  const key = Object.keys(env).find(
    (candidate) => candidate.toUpperCase() === name.toUpperCase()
  );
  return key === undefined ? undefined : env[key];
}

/** The first candidate of each path, in order. Windows paths are compared without case. */
function uniqueByPath(
  candidates: readonly Candidate[],
  platform: string
): Candidate[] {
  const seen = new Set<string>();
  return candidates.filter((candidate) => {
    const key =
      platform === "win32" ? candidate.path.toLowerCase() : candidate.path;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * The Windows registry reader: `reg.exe query` on the user's and the machine's environment keys, without a
 * shell. Any failure reads as no values, so the search falls back to the other sources.
 */
export const WINDOWS_REGISTRY_PORT: RegistryPort = {
  readPathValues: async () => {
    const outputs = await Promise.all(REGISTRY_KEYS.map(queryKey));
    return outputs.flatMap((output) => pathValuesOf(output));
  }
};

function queryKey(key: string): Promise<string> {
  return new Promise((resolve) => {
    execFile(
      "reg.exe",
      ["query", key, "/v", "Path"],
      {
        shell: false,
        windowsHide: true,
        timeout: 5_000,
        maxBuffer: 1024 * 1024
      },
      (error, stdout) => resolve(error ? "" : stdout)
    );
  });
}

/** The `Path` values of a `reg query` output: `    Path    REG_EXPAND_SZ    <value>`. */
export function pathValuesOf(output: string): string[] {
  return output
    .split(/\r?\n/)
    .map((line) => /^\s+path\s+REG_(?:EXPAND_)?SZ\s+(.*?)\s*$/i.exec(line))
    .flatMap((match) => (match === null ? [] : [match[1]]));
}
