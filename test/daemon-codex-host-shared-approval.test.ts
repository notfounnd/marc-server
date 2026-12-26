import assert from "node:assert/strict";
import { test } from "node:test";
import { keyOf } from "../src/daemon/codex-app-server-approvals.js";
import {
  CODEX,
  NATIVE_SESSION,
  TIMEOUT
} from "./daemon-supervision-hosted-fixtures.js";
import {
  PANEL,
  answersOf,
  decideOnPanel,
  openRequest,
  openRow,
  readUntil,
  requestIdsOf,
  resolvedOf,
  reviewDenied,
  rowOf,
  rowsOf,
  sharedThread
} from "./daemon-codex-host-shared-fixtures.js";

/** How long the human has to answer, on the daemon's clock. The scenarios move that clock, never the real one. */
const WINDOW_MS = 1_000;

test(
  "a human request lists in the thread's host permissions under its slot's profile, and a panel allow reaches the host as accept",
  TIMEOUT,
  async (t) => {
    const { thread, tui, answersFile } = await sharedThread(t, WINDOW_MS);
    const id = await openRequest(tui, NATIVE_SESSION);
    assert.ok(requestIdsOf(tui).includes(id));
    const row = await openRow(thread, id);
    assert.equal(row.recipient, CODEX);
    const reply = await decideOnPanel(thread, row, "allow");
    assert.equal(reply.status, 200);
    const answers = await readUntil(
      () => answersOf(answersFile),
      (list) => list.length > 0
    );
    assert.deepEqual(answers, [
      {
        requestId: id,
        from: PANEL,
        first: true,
        result: { decision: "accept" }
      }
    ]);
    await readUntil(
      () => rowsOf(thread),
      (listed) => rowOf(listed, id) === undefined
    );
  }
);

test(
  "a client answers first: the request leaves the panel, a late panel allow reaches no host, and the answering client gets no resolved notice",
  TIMEOUT,
  async (t) => {
    const { thread, tui, answersFile } = await sharedThread(t, WINDOW_MS);
    const id = await openRequest(tui, NATIVE_SESSION);
    const row = await openRow(thread, id);
    tui.answer(id, { decision: "accept" });
    await readUntil(
      () => rowsOf(thread),
      (listed) => rowOf(listed, id) === undefined
    );
    const late = await decideOnPanel(thread, row, "allow");
    assert.equal(late.status, 409);
    const probe = await openRequest(tui, NATIVE_SESSION);
    await openRow(thread, probe);
    tui.answer(probe, { decision: "accept" });
    const answers = await readUntil(
      () => answersOf(answersFile),
      (list) => list.some((entry) => entry.requestId === probe)
    );
    assert.deepEqual(answers, [
      {
        requestId: id,
        from: "tui",
        first: true,
        result: { decision: "accept" }
      },
      {
        requestId: probe,
        from: "tui",
        first: true,
        result: { decision: "accept" }
      }
    ]);
    assert.deepEqual(resolvedOf(tui, id), []);
  }
);

test(
  "the panel answers first: the host records the panel's accept, and the other client gets serverRequest/resolved",
  TIMEOUT,
  async (t) => {
    const { thread, tui, answersFile } = await sharedThread(t, WINDOW_MS);
    const id = await openRequest(tui, NATIVE_SESSION);
    const row = await openRow(thread, id);
    const reply = await decideOnPanel(thread, row, "allow");
    assert.equal(reply.status, 200);
    const answers = await readUntil(
      () => answersOf(answersFile),
      (list) => list.length > 0
    );
    assert.deepEqual(answers, [
      {
        requestId: id,
        from: PANEL,
        first: true,
        result: { decision: "accept" }
      }
    ]);
    const resolved = await readUntil(
      () => resolvedOf(tui, id),
      (found) => found.length > 0
    );
    assert.deepEqual(resolved, [{ threadId: NATIVE_SESSION, requestId: id }]);
  }
);

test(
  "nobody answers: the host gets decline when the window closes, and the panel drops the request",
  TIMEOUT,
  async (t) => {
    const { thread, tui, answersFile } = await sharedThread(t, WINDOW_MS);
    const id = await openRequest(tui, NATIVE_SESSION);
    await openRow(thread, id);
    thread.daemon.clock.ms += WINDOW_MS - 1;
    assert.ok(rowOf(await rowsOf(thread), id) !== undefined);
    thread.daemon.clock.ms += 1;
    await readUntil(
      () => rowsOf(thread),
      (listed) => rowOf(listed, id) === undefined
    );
    const answers = await readUntil(
      () => answersOf(answersFile),
      (list) => list.length > 0
    );
    assert.deepEqual(answers, [
      {
        requestId: id,
        from: PANEL,
        first: true,
        result: { decision: "decline" }
      }
    ]);
  }
);

test(
  "an automatic denial opens no panel request and is not listed, while the next human request is",
  TIMEOUT,
  async (t) => {
    const { thread, tui, answersFile } = await sharedThread(t, WINDOW_MS);
    await reviewDenied(tui, NATIVE_SESSION);
    const id = await openRequest(tui, NATIVE_SESSION);
    const rows = await readUntil(
      () => rowsOf(thread),
      (listed) => rowOf(listed, id) !== undefined
    );
    assert.deepEqual(
      rows.map((row) => row.host.nativeRequestKey),
      [keyOf(id)]
    );
    assert.deepEqual(answersOf(answersFile), []);
  }
);
