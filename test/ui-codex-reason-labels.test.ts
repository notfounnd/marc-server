import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";

/** The row module loads dynamically, as the other sessions UI tests do, so the typecheck never reaches its JSX. */
const rowUrl = new URL("../src/ui/thread-sessions-row.tsx", import.meta.url)
  .href;
const { reasonTextOf, shortReasonOf } = (await import(rowUrl)) as {
  reasonTextOf: (reason: string | undefined) => string | undefined;
  shortReasonOf: (reason: string) => string | undefined;
};

const CATALOG = JSON.parse(
  fs.readFileSync(
    new URL("../public/locales/en_US/translation.json", import.meta.url),
    "utf8"
  )
) as Record<string, string>;

const RULES_SOURCE = fs.readFileSync(
  new URL("../src/core/session-state-codex.ts", import.meta.url),
  "utf8"
);

/** Every (state, reason) the Codex rules can emit. The source test below keeps this list whole. */
const CODEX_PAIRS: Array<{ state: string; reason: string }> = [
  { state: "conflict", reason: "resume_processes_conflict" },
  { state: "ended", reason: "host_gone" },
  { state: "ended", reason: "released" },
  { state: "online", reason: "hosted_idle" },
  { state: "online", reason: "notified" },
  { state: "online", reason: "identified_call_fresh" },
  { state: "online", reason: "listening_delegated" },
  { state: "online", reason: "listening_hosted" },
  { state: "online", reason: "resume_process_found" },
  { state: "online", reason: "turn_running" },
  { state: "reserved", reason: "reservation_active" },
  { state: "unknown", reason: "command_line_unreadable" },
  { state: "unknown", reason: "host_unproven" },
  { state: "unknown", reason: "hosted_generation_stale" },
  { state: "unknown", reason: "idle_no_call" },
  { state: "unknown", reason: "lease_expired_host_alive" },
  { state: "unknown", reason: "other_host" },
  { state: "unknown", reason: "reservation_expired_unproven" },
  { state: "unknown", reason: "table_unavailable" }
];

const GENERIC_TEXT = "Unknown session state.";

test("the list of Codex reasons is exactly the set the rules source emits", () => {
  const emitted = [
    ...RULES_SOURCE.matchAll(/outcome\(\s*"([a-z]+)",\s*"([a-z_]+)"/g)
  ].map((match) => `${match[1]} ${match[2]}`);
  const sourceSet = [...new Set(emitted)].sort();
  const listed = CODEX_PAIRS.map(
    (pair) => `${pair.state} ${pair.reason}`
  ).sort();
  assert.deepEqual(sourceSet, listed);
});

for (const pair of CODEX_PAIRS) {
  test(`${pair.reason} has a full label in the catalog, and never the generic text`, () => {
    const text = reasonTextOf(pair.reason);
    assert.notEqual(text, undefined);
    assert.notEqual(text, GENERIC_TEXT);
    assert.equal(CATALOG[text ?? ""], text);
  });
}

const SHORT_PAIRS = CODEX_PAIRS.filter(
  (pair) => pair.state === "unknown" || pair.state === "conflict"
);

for (const pair of SHORT_PAIRS) {
  test(`${pair.reason} has a short label in the catalog for its ${pair.state} row`, () => {
    const label = shortReasonOf(pair.reason);
    assert.notEqual(label, undefined);
    assert.equal(CATALOG[label ?? ""], label);
  });
}

/** The view overlay's reason: the codex queue listens, so the session shows online. It is not a rules reason. */
test("listening_queue has a full label in the catalog, and never the generic text", () => {
  const text = reasonTextOf("listening_queue");
  assert.notEqual(text, undefined);
  assert.notEqual(text, GENERIC_TEXT);
  assert.equal(CATALOG[text ?? ""], text);
});
