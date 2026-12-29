import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

/**
 * The form cannot be imported by a `.ts` test: its sections import the `@/` alias, which the main
 * typecheck does not resolve. So the busy wiring is checked in the form source instead.
 */
const SOURCE = fs.readFileSync("src/ui/thread-activation-form.tsx", "utf8");

test("the Save, stage and lead controls use only the local busy state, never the card block", () => {
  assert.match(SOURCE, /const busy = saving \|\| acting \|\| recovering;/);
  assert.match(SOURCE, /disabled=\{busy\} onClick=\{save\}/);
  assert.doesNotMatch(SOURCE, /const busy = [^;]*blocked/);
});

test("only the waiting section adds the card block to its busy state", () => {
  assert.equal(SOURCE.split("busy={busy || blocked}").length - 1, 1);
});

test("an action's failure is written by the hook, never by the form's card path", () => {
  const supervise = SOURCE.slice(
    SOURCE.indexOf("async function supervise"),
    SOURCE.indexOf("const shownFailure")
  );

  assert.match(supervise, /actOnThread\(/);
  assert.doesNotMatch(supervise, /setFailure\(serverFailureOf/);
});

test("the footer shows the local failure or the kept action failure, never both", () => {
  assert.match(
    SOURCE,
    /const shownFailure = failure \?\? threadState\.actionFailure;/
  );
});

test("save, extend or advance, lead and recover clear the kept action failure when they start", () => {
  assert.equal(SOURCE.split("clearActionFailure();").length - 1, 4);
});

test("the waiting section receives the read's failure, not the action's", () => {
  assert.match(SOURCE, /failure: threadState\.failure/);
  assert.doesNotMatch(SOURCE, /actionFailure: threadState\.actionFailure/);
});
