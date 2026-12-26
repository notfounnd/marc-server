import assert from "node:assert/strict";
import test from "node:test";
import type { ReservationRequest } from "../src/core/activation-reservation-types.js";
import type { SessionBinding } from "../src/core/session-slots.js";
import {
  withHandoff,
  withHandoffIfDelegated
} from "../src/daemon/activation-handoff-write.js";
import type { ThreadFile } from "../src/daemon/thread-store.js";

const AT = "2026-11-18T12:00:00.000Z";
const NOW = Date.parse(AT);
const NATIVE = "native-a";
const REQUEST: ReservationRequest = {
  messageId: "msg-1",
  recipient: "codex-dev",
  holder: NATIVE,
  runId: "run-1"
};

/** A terminal session: its owner is the TUI process, with no hosted generation. */
const TUI_OWNER = { clientPid: 300, clientStartedAt: 5_000 };

function bindingOf(
  owner: SessionBinding["owner"],
  extra: Partial<SessionBinding> = {}
): SessionBinding {
  return {
    workspaceId: "ws-1",
    threadId: "thread-1",
    profile: "codex-dev",
    client: "codex",
    nativeSessionId: NATIVE,
    hostId: "host-a",
    origin: "open",
    generation: 1,
    owner,
    boundAt: "2026-11-18T10:00:00.000Z",
    conflicts: [],
    ...extra
  };
}

/** A thread file holding one binding for the recipient. The grant itself is the caller's flag, not the file. */
function fileOf(binding: SessionBinding): ThreadFile {
  return {
    version: 1,
    generation: 1,
    slots: { "thread-1:codex-dev": binding }
  } as unknown as ThreadFile;
}

test("a delegated grant made by this call writes the marker with the binding's generation and the owner's process", () => {
  const next = withHandoffIfDelegated(
    fileOf(bindingOf(TUI_OWNER)),
    REQUEST,
    true
  );
  assert.deepEqual(next?.handoffs, [
    {
      runId: "run-1",
      messageId: "msg-1",
      nativeSessionId: NATIVE,
      generation: 1,
      host: { pid: 300, startedAt: 5_000 },
      at: next?.handoffs?.[0]?.at
    }
  ]);
});

test("a grant that this call did not make writes nothing: a replay, a refusal or an earlier grant", () => {
  const file = fileOf(bindingOf(TUI_OWNER));
  assert.equal(withHandoffIfDelegated(file, REQUEST, false), file);
});

test("a hosted session writes no marker: its busy fact comes from the host", () => {
  const file = fileOf(bindingOf({ ...TUI_OWNER, hostGeneration: 3 }));
  assert.equal(withHandoffIfDelegated(file, REQUEST, true), file);
});

test("a binding whose session is not the reservation's holder writes no marker", () => {
  const file = fileOf(bindingOf(TUI_OWNER, { nativeSessionId: "native-b" }));
  assert.equal(withHandoffIfDelegated(file, REQUEST, true), file);
});

test("a binding with no owner process writes no marker: the proof has no process to check", () => {
  const file = fileOf(bindingOf({}));
  assert.equal(withHandoffIfDelegated(file, REQUEST, true), file);
});

test("writing the same run twice keeps one marker", () => {
  const once = withHandoff(fileOf(bindingOf(TUI_OWNER)), REQUEST, AT, NOW);
  const twice = withHandoff(once, REQUEST, AT, NOW);
  assert.equal(twice.handoffs?.length, 1);
});

test("an absent thread file stays absent", () => {
  assert.equal(withHandoffIfDelegated(undefined, REQUEST, true), undefined);
});
