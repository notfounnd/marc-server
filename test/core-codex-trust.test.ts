import assert from "node:assert/strict";
import test from "node:test";
import {
  decideWorkspaceTrust,
  type ProjectScope,
  type ProjectTrustDecision
} from "../src/core/codex-trust.js";

const WINDOWS_SCOPE: ProjectScope = {
  cwd: "C:\\Work\\app\\pkg",
  repoRoot: "C:\\Work\\app",
  convention: "windows"
};

const POSIX_SCOPE: ProjectScope = {
  cwd: "/work/app/pkg",
  repoRoot: "/work/app",
  convention: "posix"
};

const TRUSTED = { trust_level: "trusted" };
const UNTRUSTED = { trust_level: "untrusted" };

/** Each row: the projects map of config/read, the scope of the turn, and the decision Codex derives. */
const CASES: ReadonlyArray<
  readonly [string, unknown, ProjectScope, ProjectTrustDecision]
> = [
  [
    "the cwd is trusted",
    { "C:\\Work\\app\\pkg": TRUSTED },
    WINDOWS_SCOPE,
    "trusted"
  ],
  [
    "the root is trusted when the cwd has no entry",
    { "C:\\Work\\app": TRUSTED },
    WINDOWS_SCOPE,
    "trusted"
  ],
  [
    "a cwd entry overrides a trusted root",
    { "C:\\Work\\app": TRUSTED, "C:\\Work\\app\\pkg": UNTRUSTED },
    WINDOWS_SCOPE,
    "untrusted"
  ],
  [
    "a cwd entry without a trust level is no decision, even under a trusted root",
    { "C:\\Work\\app": TRUSTED, "C:\\Work\\app\\pkg": {} },
    WINDOWS_SCOPE,
    "absent"
  ],
  [
    "no entry for the cwd or the root is no decision",
    { "D:\\other": TRUSTED },
    WINDOWS_SCOPE,
    "absent"
  ],
  ["an absent projects map is no decision", undefined, WINDOWS_SCOPE, "absent"],
  [
    "a null projects map is no decision, as the real App Server answers without any project",
    null,
    WINDOWS_SCOPE,
    "absent"
  ],
  ["a projects array is inconsistent", [], WINDOWS_SCOPE, "inconsistent"],
  ["a projects number is inconsistent", 7, WINDOWS_SCOPE, "inconsistent"],
  [
    "a project whose trust level is not a string is inconsistent",
    { "C:\\Work\\app\\pkg": { trust_level: 1 } },
    WINDOWS_SCOPE,
    "inconsistent"
  ],
  [
    "a projects value that is not a map is inconsistent",
    "trusted",
    WINDOWS_SCOPE,
    "inconsistent"
  ],
  [
    "a trust level Codex does not know is inconsistent",
    { "C:\\Work\\app\\pkg": { trust_level: "maybe" } },
    WINDOWS_SCOPE,
    "inconsistent"
  ],
  [
    "an entry that is not a map is inconsistent",
    { "C:\\Work\\app\\pkg": "trusted" },
    WINDOWS_SCOPE,
    "inconsistent"
  ],
  [
    "a Windows key that differs only in case matches the cwd",
    { "c:\\work\\APP\\pkg": TRUSTED },
    WINDOWS_SCOPE,
    "trusted"
  ],
  [
    "an extended-length key matches the cwd",
    { "\\\\?\\C:\\Work\\app\\pkg": TRUSTED },
    WINDOWS_SCOPE,
    "trusted"
  ],
  [
    "an exact key wins over a case-only duplicate",
    { "C:\\Work\\app\\pkg": TRUSTED, "c:\\work\\app\\pkg": UNTRUSTED },
    WINDOWS_SCOPE,
    "trusted"
  ],
  [
    "case-only duplicates with different decisions are ambiguous and inconsistent",
    { "c:\\work\\app\\PKG": TRUSTED, "C:\\WORK\\app\\pkg": UNTRUSTED },
    { cwd: "C:\\work\\app\\pkg", convention: "windows" },
    "inconsistent"
  ],
  [
    "POSIX keys are case-sensitive",
    { "/WORK/app/pkg": TRUSTED },
    POSIX_SCOPE,
    "absent"
  ],
  [
    "a POSIX cwd is trusted by its exact key",
    { "/work/app/pkg": TRUSTED },
    POSIX_SCOPE,
    "trusted"
  ]
];

for (const [name, projects, scope, expected] of CASES) {
  test(`trust decision: ${name}`, () => {
    assert.equal(decideWorkspaceTrust(projects, scope), expected);
  });
}

test("the canonical spelling of the cwd is a key too, after the original", () => {
  const scope: ProjectScope = {
    cwd: "C:\\Work\\LINK",
    convention: "windows",
    canonicalCwd: "C:\\Real\\pkg"
  };
  assert.equal(
    decideWorkspaceTrust({ "C:\\Real\\pkg": TRUSTED }, scope),
    "trusted"
  );
});
