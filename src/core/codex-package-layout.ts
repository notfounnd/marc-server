/**
 * The layout facts of the Codex CLI packages, as its own launcher (`bin/codex.js`) defines them: the target of
 * each platform and architecture, the platform package that carries the native binary, and the managed-install
 * variables the launcher sets for the native process. Nothing here reads a file or starts a process.
 */

/** The variables a managed Codex install sets for its native process. Inherited copies are always dropped. */
export const CODEX_MANAGED_VARIABLES: readonly string[] = [
  "CODEX_MANAGED_PACKAGE_ROOT",
  "CODEX_MANAGED_BY_NPM",
  "CODEX_MANAGED_BY_BUN",
  "CODEX_MANAGED_BY_PNPM",
  "CODEX_MANAGED_BY_VITE_PLUS"
];

export type PackageManager = "npm" | "pnpm" | "bun";

export type NativeTarget = {
  triple: string;
  platformPackage: string;
  executable: string;
};

const TRIPLE_BY_PLATFORM: Readonly<
  Record<string, Readonly<Record<string, string | undefined>> | undefined>
> = {
  linux: {
    x64: "x86_64-unknown-linux-musl",
    arm64: "aarch64-unknown-linux-musl"
  },
  darwin: { x64: "x86_64-apple-darwin", arm64: "aarch64-apple-darwin" },
  win32: { x64: "x86_64-pc-windows-msvc", arm64: "aarch64-pc-windows-msvc" }
};

const PLATFORM_PACKAGE_BY_TRIPLE: Readonly<Record<string, string>> = {
  "x86_64-unknown-linux-musl": "@openai/codex-linux-x64",
  "aarch64-unknown-linux-musl": "@openai/codex-linux-arm64",
  "x86_64-apple-darwin": "@openai/codex-darwin-x64",
  "aarch64-apple-darwin": "@openai/codex-darwin-arm64",
  "x86_64-pc-windows-msvc": "@openai/codex-win32-x64",
  "aarch64-pc-windows-msvc": "@openai/codex-win32-arm64"
};

const VARIABLE_BY_MANAGER: Readonly<Record<PackageManager, string>> = {
  npm: "CODEX_MANAGED_BY_NPM",
  pnpm: "CODEX_MANAGED_BY_PNPM",
  bun: "CODEX_MANAGED_BY_BUN"
};

/** The native target of a platform and architecture, or undefined when the launcher has none. */
export function nativeTargetOf(
  platform: string,
  arch: string
): NativeTarget | undefined {
  const triple = TRIPLE_BY_PLATFORM[platform]?.[arch];
  if (triple === undefined) return undefined;
  return {
    triple,
    platformPackage: PLATFORM_PACKAGE_BY_TRIPLE[triple],
    executable: platform === "win32" ? "codex.exe" : "codex"
  };
}

/** The variables of a managed install: the package root, and the one flag of its package manager. */
export function managedEnvOf(
  packageRoot: string,
  manager: PackageManager
): Record<string, string> {
  return {
    CODEX_MANAGED_PACKAGE_ROOT: packageRoot,
    [VARIABLE_BY_MANAGER[manager]]: "1"
  };
}

/** The package manager of an install, by its layout: pnpm's store, bun's global folder, and npm otherwise. */
export function managerOf(
  packageRoot: string,
  pnpmOwned: boolean
): PackageManager {
  if (pnpmOwned) return "pnpm";
  if (/[\\/]\.bun[\\/]install[\\/]global[\\/]/.test(packageRoot)) return "bun";
  return "npm";
}

/** True when a path runs through pnpm's content-addressed store, which only pnpm lays out. */
export function isPnpmStorePath(path: string): boolean {
  return /[\\/]\.pnpm[\\/]/.test(path);
}

export function isManagedVariable(name: string): boolean {
  return CODEX_MANAGED_VARIABLES.includes(name.toUpperCase());
}
