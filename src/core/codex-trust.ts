/**
 * The workspace trust Codex derives for a path, from the merged projects map of its App Server. It follows the
 * Codex lookup: the cwd keys come before the repository root keys, an exact key comes before a key that
 * differs only in ASCII case on Windows, and the first key that names a project decides. A project without a
 * trust level is no decision. Anything that does not read cleanly is inconsistent, and the caller refuses it.
 * Nothing here reads a file or writes a setting.
 */

export type ProjectTrustDecision =
  | "trusted"
  | "untrusted"
  | "absent"
  | "inconsistent";

/** The paths a trust lookup uses. The canonical spellings are the links resolved, when the filesystem gives them. */
export type ProjectScope = {
  /** The cwd of the turn, in native spelling. */
  cwd: string;
  /** The Git root of the cwd, when one is found. */
  repoRoot?: string;
  convention: "windows" | "posix";
  canonicalCwd?: string;
  canonicalRoot?: string;
};

const LEVELS: Readonly<Record<string, ProjectTrustDecision>> = {
  trusted: "trusted",
  untrusted: "untrusted"
};

/**
 * The trust of a scope. A projects map that is absent, or null as the real App Server answers when the user has
 * no project decision, is no decision. A projects value that is not a map (an array, a number, a string) is
 * inconsistent, and the caller refuses it.
 */
export function decideWorkspaceTrust(
  projects: unknown,
  scope: ProjectScope
): ProjectTrustDecision {
  if (projects === undefined || projects === null) return "absent";
  if (!isRecord(projects)) return "inconsistent";
  for (const key of lookupKeysOf(scope)) {
    const decision = decisionForKey(projects, key, scope.convention);
    if (decision !== undefined) return decision;
  }
  return "absent";
}

/** The lookup keys in Codex order: the cwd spellings first, then the root spellings. Repeated keys are dropped. */
function lookupKeysOf(scope: ProjectScope): string[] {
  const spellings = [
    scope.cwd,
    scope.canonicalCwd,
    scope.repoRoot,
    scope.canonicalRoot
  ];
  const keys = spellings
    .filter((spelling): spelling is string => spelling !== undefined)
    .map((spelling) => normalizeKey(spelling, scope.convention));
  return [...new Set(keys)];
}

/** The decision of one lookup key, or undefined when no project of the map matches it. */
function decisionForKey(
  projects: Readonly<Record<string, unknown>>,
  key: string,
  convention: ProjectScope["convention"]
): ProjectTrustDecision | undefined {
  if (Object.prototype.hasOwnProperty.call(projects, key)) {
    return decisionOf(projects[key]);
  }
  const matches = Object.keys(projects)
    .filter((name) => sameKey(normalizeKey(name, convention), key, convention))
    .sort();
  if (matches.length === 0) return undefined;
  const decisions = new Set(matches.map((name) => decisionOf(projects[name])));
  if (decisions.size !== 1) return "inconsistent";
  return decisionOf(projects[matches[0]]);
}

function decisionOf(entry: unknown): ProjectTrustDecision {
  if (!isRecord(entry)) return "inconsistent";
  const level = entry.trust_level;
  if (level === undefined || level === null) return "absent";
  if (typeof level !== "string") return "inconsistent";
  if (!Object.prototype.hasOwnProperty.call(LEVELS, level)) {
    return "inconsistent";
  }
  return LEVELS[level];
}

/**
 * The spelling a key is compared with: the extended-length prefix is dropped, Windows separators are
 * backslashes, and trailing separators go, except at a root.
 */
export function normalizeKey(
  spelling: string,
  convention: ProjectScope["convention"]
): string {
  const unprefixed = spelling.replace(/^\\\\\?\\(?:UNC\\)?/, "");
  const separated =
    convention === "windows" ? unprefixed.replace(/\//g, "\\") : unprefixed;
  const separator = convention === "windows" ? "\\" : "/";
  if (separated.length <= 3) return separated;
  return separated.replace(new RegExp(`${escapeRegExp(separator)}+$`), "");
}

function sameKey(
  left: string,
  right: string,
  convention: ProjectScope["convention"]
): boolean {
  if (convention === "posix") return left === right;
  return left.toLowerCase() === right.toLowerCase();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
