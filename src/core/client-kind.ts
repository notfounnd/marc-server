/**
 * The kind of one process of a client chain. `claude` is the Claude Code client, `other` is any process that is not
 * one, and `unknown` is a process whose kind cannot be decided from its facts. A chain that meets `unknown` before a
 * Claude process is undecidable: the climb never skips it.
 */
export type ClientKind = "claude" | "other" | "unknown";

/** The executable path of a process, when the reader could read it. */
export type ExecutableFact =
  | { status: "read"; path: string }
  | { status: "unreadable" };

/**
 * The script files a node or bun process names: every argument that is a `.js`, `.mjs` or `.cjs` file, read from its
 * command line in memory. A hook or loader given with `-r` or `--import` is one of them, so the classifier judges all
 * of them. `read` with no paths means the command line was read and names no script file; `unreadable` means it could
 * not be read.
 */
export type ScriptFact =
  | { status: "read"; paths: string[] }
  | { status: "unreadable" };

/** The facts one process gives to the classifier. The command line itself is never a fact here. */
export type KindFacts = {
  image: string;
  executable: ExecutableFact;
  script: ScriptFact;
};

const SCRIPT_HOSTS: ReadonlySet<string> = new Set(["node", "bun"]);
const PACKAGE_RUN = ["@anthropic-ai", "claude-code"];
const SCRIPT_FILE = /\.[cm]?js$/;

/**
 * The image of an executable path: its file name without `.exe`, in lower case. A ` (deleted)` suffix, which Linux adds
 * after an update replaced the file, is dropped first.
 */
export function imageOfExecutable(path: string): string {
  const name =
    path
      .replace(/ \(deleted\)$/, "")
      .split(/[\\/]/)
      .pop() ?? "";
  return name.toLowerCase().replace(/\.exe$/, "");
}

/**
 * True when the process is a node or bun process. The executable decides when it is read, because a runtime can rename
 * its process title (node reports `node-MainThread`, `npm exec` rewrites its title); the image name is the fallback.
 */
export function isScriptHostOf(
  image: string,
  executable: ExecutableFact
): boolean {
  const host =
    executable.status === "read" ? imageOfExecutable(executable.path) : image;
  return SCRIPT_HOSTS.has(host);
}

/** True for an argument that names a JavaScript module file. A package name such as `@anthropic-ai/claude-code` is not one. */
export function isScriptFile(argument: string): boolean {
  return SCRIPT_FILE.test(argument.toLowerCase());
}

/**
 * Classifies one process. The image is the process name without `.exe`, in lower case. Claude is the image `claude`,
 * an executable inside `@anthropic-ai/claude-code` or a `claude/versions/<version>` path, or a node or bun process
 * one of whose script files is inside `@anthropic-ai/claude-code`. Path segments match strictly, so a script under a
 * folder that is only named `claude` is not Claude.
 */
export function clientKindOf(facts: KindFacts): ClientKind {
  if (facts.image === "claude") return "claude";
  if (facts.executable.status === "unreadable") return "unknown";
  if (isNativeClaudePath(facts.executable.path)) return "claude";
  if (!isScriptHostOf(facts.image, facts.executable)) return "other";
  return kindOfScript(facts.script);
}

/** The path split into its segments, in lower case, with both separators accepted and empty segments dropped. */
export function segmentsOf(path: string): string[] {
  return path
    .toLowerCase()
    .split(/[\\/]+/)
    .filter((segment) => segment !== "");
}

/** True when the path runs through the Claude Code package folder as two whole segments. */
export function isClaudePackagePath(path: string): boolean {
  return hasRun(segmentsOf(path), PACKAGE_RUN);
}

function isNativeClaudePath(path: string): boolean {
  if (isClaudePackagePath(path)) return true;
  return hasVersionedRun(segmentsOf(path));
}

function kindOfScript(script: ScriptFact): ClientKind {
  if (script.status === "unreadable") return "unknown";
  return script.paths.some(isClaudeScriptPath) ? "claude" : "other";
}

function isClaudeScriptPath(path: string): boolean {
  return isScriptFile(path) && isClaudePackagePath(path);
}

function hasRun(segments: readonly string[], run: readonly string[]): boolean {
  return segments.some((_, index) =>
    run.every((part, offset) => segments[index + offset] === part)
  );
}

/** A `claude` segment, then `versions`, then a version segment after them. */
function hasVersionedRun(segments: readonly string[]): boolean {
  return segments.some(
    (segment, index) =>
      segment === "claude" &&
      segments[index + 1] === "versions" &&
      index + 2 < segments.length
  );
}
