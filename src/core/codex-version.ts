/**
 * Semantic versions of the Codex CLI. The supervised turns need 0.167.2 or later. Versions compare by
 * semver precedence: a prerelease sorts before its release, and numeric identifiers compare as numbers.
 * Nothing here reads a file or starts a process.
 */

/** The lowest Codex CLI version the supervised turns support. */
export const CODEX_MINIMUM_VERSION = "0.167.2";

export type SemVer = {
  major: number;
  minor: number;
  patch: number;
  prerelease: readonly string[];
};

const SEMVER =
  /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;
const NUMERIC = /^\d+$/;
const MINIMUM: SemVer = { major: 0, minor: 167, patch: 2, prerelease: [] };

/** The semver of a version text, or undefined when the text is not one. Build metadata is ignored. */
export function parseSemVer(text: string): SemVer | undefined {
  const match = SEMVER.exec(text.trim());
  if (match === null) return undefined;
  const [, major, minor, patch, prerelease] = match;
  return {
    major: Number(major),
    minor: Number(minor),
    patch: Number(patch),
    prerelease: prerelease === undefined ? [] : prerelease.split(".")
  };
}

/** Negative when left precedes right, zero when they are equal, positive when left follows right. */
export function compareSemVer(left: SemVer, right: SemVer): number {
  const core = [
    left.major - right.major,
    left.minor - right.minor,
    left.patch - right.patch
  ].find((difference) => difference !== 0);
  if (core !== undefined) return core;
  return comparePrerelease(left.prerelease, right.prerelease);
}

/** True when the version text is a semver at or above the floor. A text that is not a semver is never supported. */
export function isSupportedCodexVersion(text: string): boolean {
  const version = parseSemVer(text);
  if (version === undefined) return false;
  return compareSemVer(version, MINIMUM) >= 0;
}

function comparePrerelease(
  left: readonly string[],
  right: readonly string[]
): number {
  if (left.length === 0 && right.length === 0) return 0;
  if (left.length === 0) return 1;
  if (right.length === 0) return -1;
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const difference = compareIdentifier(left[index], right[index]);
    if (difference !== 0) return difference;
  }
  return 0;
}

function compareIdentifier(
  left: string | undefined,
  right: string | undefined
): number {
  if (left === right) return 0;
  if (left === undefined) return -1;
  if (right === undefined) return 1;
  const leftNumeric = NUMERIC.test(left);
  const rightNumeric = NUMERIC.test(right);
  if (leftNumeric && rightNumeric) return Number(left) - Number(right);
  if (leftNumeric) return -1;
  if (rightNumeric) return 1;
  return left < right ? -1 : 1;
}
