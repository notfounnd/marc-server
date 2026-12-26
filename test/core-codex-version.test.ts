import assert from "node:assert/strict";
import test from "node:test";
import {
  CODEX_MINIMUM_VERSION,
  compareSemVer,
  isSupportedCodexVersion,
  parseSemVer
} from "../src/core/codex-version.js";

const ORDERING: ReadonlyArray<readonly [string, string, number]> = [
  ["0.167.2", "0.167.2", 0],
  ["0.169.0", "0.167.2", 1],
  ["0.167.10", "0.167.9", 1],
  ["0.167.2-rc.1", "0.167.2", -1],
  ["0.167.2-alpha.10", "0.167.2-alpha.9", 1],
  ["1.0.0", "0.999.999", 1]
];

for (const [left, right, sign] of ORDERING) {
  test(`${left} against ${right} has sign ${sign}`, () => {
    const a = parseSemVer(left);
    const b = parseSemVer(right);
    assert.ok(a !== undefined && b !== undefined);
    assert.equal(Math.sign(compareSemVer(a, b)), sign);
  });
}

const SUPPORT: ReadonlyArray<readonly [string, boolean]> = [
  ["0.167.2", true],
  ["0.169.0", true],
  ["0.167.1", false],
  ["0.166.9", false],
  ["0.167.2-rc.1", false],
  ["codex-cli 0.169.0", false],
  ["not a version", false]
];

for (const [version, supported] of SUPPORT) {
  test(`the version text "${version}" is supported: ${supported}`, () => {
    assert.equal(isSupportedCodexVersion(version), supported);
  });
}

test("the floor is 0.167.2, the version the supervised turns were proven with", () => {
  assert.equal(CODEX_MINIMUM_VERSION, "0.167.2");
});

test("build metadata is ignored when a version is read", () => {
  assert.deepEqual(parseSemVer("0.167.2+build.7"), {
    major: 0,
    minor: 167,
    patch: 2,
    prerelease: []
  });
});
