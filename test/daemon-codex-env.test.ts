import assert from "node:assert/strict";
import test from "node:test";
import { codexTurnEnv } from "../src/daemon/codex-turn-env.js";

const INHERITED = {
  HOME: "C:\\Users\\u",
  CLAUDECODE: "1",
  CODEX_HOME: "C:\\Users\\u\\.codex",
  CODEX_MANAGED_PACKAGE_ROOT: "C:\\old\\root",
  CODEX_MANAGED_BY_NPM: "1",
  CODEX_MANAGED_BY_PNPM: "1"
};

test("a native binary gets no managed-install variable, and an inherited one is dropped", () => {
  const env = codexTurnEnv(INHERITED, "run-1", "win32");
  assert.equal(env.HOME, "C:\\Users\\u");
  assert.equal(env.CODEX_HOME, "C:\\Users\\u\\.codex");
  assert.equal(env.CLAUDECODE, undefined);
  assert.equal(env.CODEX_MANAGED_PACKAGE_ROOT, undefined);
  assert.equal(env.CODEX_MANAGED_BY_NPM, undefined);
  assert.equal(env.CODEX_MANAGED_BY_PNPM, undefined);
  assert.equal(env.MARC_SUPERVISOR_RUN_ID, "run-1");
});

test("a package install gets exactly its own managed context, and the inherited copies are gone", () => {
  const env = codexTurnEnv(INHERITED, "run-2", "win32", {
    CODEX_MANAGED_PACKAGE_ROOT: "C:\\new\\root",
    CODEX_MANAGED_BY_BUN: "1"
  });
  assert.equal(env.CODEX_MANAGED_PACKAGE_ROOT, "C:\\new\\root");
  assert.equal(env.CODEX_MANAGED_BY_BUN, "1");
  assert.equal(env.CODEX_MANAGED_BY_NPM, undefined);
  assert.equal(env.CODEX_MANAGED_BY_PNPM, undefined);
});
