/**
 * The resolution table of a Codex CLI candidate: the file a path finally runs, and whether that file is the
 * native binary. Each candidate kind has one handler in a dispatch table. Nothing here runs a candidate, a shell
 * or a script, and every read goes through the file port. A binary decides nothing on its own: it is native only
 * when its package manifest or its official standalone layout names it. Any other binary is opaque, and the
 * caller must prove its target by observation.
 */

import { posix, win32 } from "node:path";
import {
  managedEnvOf,
  managerOf,
  isPnpmStorePath,
  nativeTargetOf,
  type PackageManager
} from "./codex-package-layout.js";

/**
 * The path operations of one platform. It is the type of the imported `posix` value, so it does not depend on a
 * type name exported by the Node typings, and `win32` has the same shape.
 */
type PathOps = typeof posix;

export type FileFacts = { isFile: boolean; size: number; mtimeMs: number };

/** The file reads the table makes. Each answer is undefined when the file cannot be read. */
export type CodexFiles = {
  stat(path: string): Promise<FileFacts | undefined>;
  realpath(path: string): Promise<string | undefined>;
  head(path: string, length: number): Promise<Uint8Array | undefined>;
  text(path: string): Promise<string | undefined>;
};

export type TableContext = {
  files: CodexFiles;
  platform: string;
  arch: string;
};

export type ManagerName = "native" | "scoop" | PackageManager;

export type DiagnosticCode =
  | "unreadable"
  | "shim_unresolved"
  | "shim_too_deep"
  | "script_unrecognized"
  | "package_missing"
  | "platform_unsupported"
  | "package_native_missing"
  | "native_unverified";

export type Resolution =
  | {
      status: "native";
      nativePath: string;
      manager: ManagerName;
      packageEnv: Record<string, string>;
    }
  | { status: "opaque"; path: string }
  | { status: "diagnostic"; code: DiagnosticCode; path: string };

/** A shim may point to another shim, but no further than this. */
const MAX_SHIM_DEPTH = 2;

/** The magic numbers that open a native executable: PE, ELF, Mach-O (both byte orders, fat) and Java class. */
const BINARY_MAGICS: readonly (readonly number[])[] = [
  [0x4d, 0x5a],
  [0x7f, 0x45, 0x4c, 0x46],
  [0xfe, 0xed, 0xfa, 0xce],
  [0xfe, 0xed, 0xfa, 0xcf],
  [0xce, 0xfa, 0xed, 0xfe],
  [0xcf, 0xfa, 0xed, 0xfe],
  [0xca, 0xfe, 0xba, 0xbe]
];

const SCRIPT_EXTENSIONS = [".cmd", ".bat", ".ps1"];

/** The official standalone layout: the file sits directly in a release or in `current`. */
const LEGACY_LAYOUT =
  /[\\/]standalone[\\/](?:releases[\\/][^\\/]+|current)[\\/]codex(?:\.exe)?$/i;

/**
 * The launcher's reference to the CLI package, as a script names it. The captured prefix may hold shell or
 * batch variables (`%~dp0`, `$basedir`), which are removed before the path is resolved from the script.
 */
const CODEX_JS_REFERENCE = /([^"'\s]*)@openai[\\/]codex[\\/]bin[\\/]codex\.js/;
const SCRIPT_VARIABLES = /%~?dp0%?|\$\{?basedir\}?|\$PSScriptRoot/gi;
const SHIM_TARGET = /^\s*path\s*=\s*"?([^"\r\n]+?)"?\s*$/im;

type Kind = "binary" | "script" | "shim" | "unreadable";

type Job = {
  path: string;
  real: string;
  depth: number;
  ctx: TableContext;
};

type Handler = (job: Job) => Promise<Resolution>;

/** The path operations of a platform, so Windows and POSIX paths resolve the same way on any host. */
export function pathOpsOf(platform: string): PathOps {
  if (platform === "win32") return win32;
  return posix;
}

/** Resolves one candidate path to the file it runs. Shims are followed, up to a fixed depth. */
export async function resolveCandidate(
  path: string,
  ctx: TableContext,
  depth = 0
): Promise<Resolution> {
  if (depth > MAX_SHIM_DEPTH) return diagnostic("shim_too_deep", path);
  const real = await ctx.files.realpath(path);
  if (real === undefined) return diagnostic("unreadable", path);
  const kind = await kindOf(real, ctx.files);
  return HANDLERS[kind]({ path, real, depth, ctx });
}

const HANDLERS: Readonly<Record<Kind, Handler>> = {
  binary: binaryHandler,
  script: scriptHandler,
  shim: shimHandler,
  unreadable: ({ path }) => Promise.resolve(diagnostic("unreadable", path))
};

async function kindOf(real: string, files: CodexFiles): Promise<Kind> {
  if (real.toLowerCase().endsWith(".shim")) return "shim";
  const head = await files.head(real, 4);
  if (head === undefined) return "unreadable";
  if (isBinaryHead(head)) return "binary";
  if (startsWithShebang(head) || hasScriptExtension(real)) return "script";
  return "unreadable";
}

async function binaryHandler({ real, ctx }: Job): Promise<Resolution> {
  const manifested = await nativeByManifest(real, ctx);
  if (manifested !== undefined) return manifested;
  if (LEGACY_LAYOUT.test(real)) return nativeOf(real, "native", {});
  return { status: "opaque", path: real };
}

/** A binary is native when a manifest in its folder, or in the folder above, names it as the entrypoint. */
async function nativeByManifest(
  real: string,
  ctx: TableContext
): Promise<Resolution | undefined> {
  const ops = pathOpsOf(ctx.platform);
  const folder = ops.dirname(real);
  for (const dir of [folder, ops.dirname(folder)]) {
    const entrypoint = await entrypointOf(
      ops.join(dir, "codex-package.json"),
      ctx.files
    );
    if (entrypoint === undefined) continue;
    const target = await ctx.files.realpath(ops.join(dir, entrypoint));
    if (target === real) return nativeOf(real, "native", {});
  }
  return undefined;
}

async function entrypointOf(
  manifest: string,
  files: CodexFiles
): Promise<string | undefined> {
  const text = await files.text(manifest);
  if (text === undefined) return undefined;
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value !== "object" || value === null) return undefined;
    const entrypoint = (value as Record<string, unknown>).entrypoint;
    return typeof entrypoint === "string" ? entrypoint : undefined;
  } catch {
    return undefined;
  }
}

async function scriptHandler({ path, real, ctx }: Job): Promise<Resolution> {
  const ops = pathOpsOf(ctx.platform);
  const direct = packageRootOfCodexJs(real, ops);
  if (direct !== undefined) return packageNative(direct, path, ctx);
  const text = (await ctx.files.text(real)) ?? "";
  const reference = codexJsReferenceOf(text);
  if (reference === undefined) return diagnostic("script_unrecognized", path);
  const target = await ctx.files.realpath(
    ops.resolve(ops.dirname(real), reference)
  );
  if (target === undefined) return diagnostic("package_missing", path);
  const root = packageRootOfCodexJs(target, ops);
  if (root === undefined) return diagnostic("package_missing", path);
  return packageNative(root, path, ctx);
}

async function shimHandler({
  path,
  real,
  depth,
  ctx
}: Job): Promise<Resolution> {
  const text = await ctx.files.text(real);
  const target = text === undefined ? undefined : shimTargetOf(text);
  if (target === undefined) return diagnostic("shim_unresolved", path);
  const ops = pathOpsOf(ctx.platform);
  const absolute = ops.isAbsolute(target)
    ? target
    : ops.resolve(ops.dirname(real), target);
  return resolveCandidate(absolute, ctx, depth + 1);
}

/** The native binary of a CLI package: the platform package for this target, then the package's own vendor folder. */
async function packageNative(
  root: string,
  path: string,
  ctx: TableContext
): Promise<Resolution> {
  const ops = pathOpsOf(ctx.platform);
  const target = nativeTargetOf(ctx.platform, ctx.arch);
  if (target === undefined) return diagnostic("platform_unsupported", path);
  const vendor = await vendorOf(root, target.platformPackage, ctx);
  const native = await ctx.files.realpath(
    ops.join(vendor, target.triple, "bin", target.executable)
  );
  if (native === undefined) return diagnostic("package_native_missing", path);
  const head = await ctx.files.head(native, 4);
  if (head === undefined || !isBinaryHead(head)) {
    return diagnostic("native_unverified", path);
  }
  const realRoot = (await ctx.files.realpath(root)) ?? root;
  const manager = managerOf(realRoot, isPnpmStorePath(realRoot));
  return nativeOf(native, manager, managedEnvOf(realRoot, manager));
}

/**
 * The vendor folder that holds the native binary. The platform package is searched the way Node resolves a
 * package from the launcher: each ancestor folder's node_modules, so flat, nested and pnpm layouts all work.
 */
async function vendorOf(
  root: string,
  platformPackage: string,
  ctx: TableContext
): Promise<string> {
  const ops = pathOpsOf(ctx.platform);
  const segments = platformPackage.split("/");
  for (const dir of ancestorsOf(root, ops)) {
    const packageRoot = ops.join(dir, "node_modules", ...segments);
    const manifest = await ctx.files.stat(
      ops.join(packageRoot, "package.json")
    );
    if (manifest !== undefined) return ops.join(packageRoot, "vendor");
  }
  return ops.join(root, "vendor");
}

function ancestorsOf(dir: string, ops: PathOps): string[] {
  const chain = [dir];
  let current = dir;
  let parent = ops.dirname(dir);
  while (parent !== current) {
    chain.push(parent);
    current = parent;
    parent = ops.dirname(current);
  }
  return chain;
}

/** The package root of a `codex.js` file that the launcher itself is: `<root>/bin/codex.js`. */
function packageRootOfCodexJs(file: string, ops: PathOps): string | undefined {
  if (ops.basename(file) !== "codex.js") return undefined;
  const bin = ops.dirname(file);
  if (ops.basename(bin) !== "bin") return undefined;
  const root = ops.dirname(bin);
  if (ops.basename(root) !== "codex") return undefined;
  return root;
}

/** The path of `codex.js` a script names, relative to the script, or undefined when it names none. */
export function codexJsReferenceOf(text: string): string | undefined {
  const match = CODEX_JS_REFERENCE.exec(text);
  if (match === null) return undefined;
  const prefix = match[1]
    .replace(SCRIPT_VARIABLES, "")
    .replace(/\\/g, "/")
    .replace(/^\/+/, "");
  return `${prefix}@openai/codex/bin/codex.js`;
}

/** The target path of a Scoop shim, which names it in a `path = ...` line. */
export function shimTargetOf(text: string): string | undefined {
  return SHIM_TARGET.exec(text)?.[1];
}

function nativeOf(
  nativePath: string,
  manager: ManagerName,
  packageEnv: Record<string, string>
): Resolution {
  return { status: "native", nativePath, manager, packageEnv };
}

function diagnostic(code: DiagnosticCode, path: string): Resolution {
  return { status: "diagnostic", code, path };
}

function isBinaryHead(head: Uint8Array): boolean {
  return BINARY_MAGICS.some((magic) =>
    magic.every((byte, index) => head[index] === byte)
  );
}

function startsWithShebang(head: Uint8Array): boolean {
  return head[0] === 0x23 && head[1] === 0x21;
}

function hasScriptExtension(real: string): boolean {
  const lower = real.toLowerCase();
  return SCRIPT_EXTENSIONS.some((extension) => lower.endsWith(extension));
}
