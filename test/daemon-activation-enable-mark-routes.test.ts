import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { test } from "node:test";
import { ARCHITECT } from "./daemon-session-http-fixtures.js";
import {
  awaitingCard,
  editState,
  pass,
  postIn,
  SECOND,
  stateFileOf,
  stateOf
} from "./daemon-supervision-fixtures.js";
import {
  cardIdsOf,
  cardOf,
  disabledThread,
  mentionOf,
  savePolicy
} from "./daemon-activation-enable-mark-fixtures.js";

test("a mention made before the policy is switched on never becomes a card, and a later one does", async (t) => {
  const thread = await disabledThread(t);
  const before = await postIn(thread, ARCHITECT, mentionOf(SECOND));
  await savePolicy(thread, true);
  await pass(thread);
  assert.deepEqual(await cardIdsOf(thread), []);
  const after = await awaitingCard(thread);
  assert.deepEqual(await cardIdsOf(thread), [after]);
  assert.notEqual(after, before.id);
});

test("saving an enabled policy again keeps its mark, so a mention between two saves becomes a card", async (t) => {
  const thread = await disabledThread(t);
  const background = await postIn(
    thread,
    ARCHITECT,
    "Background without a mention."
  );
  await savePolicy(thread, true);
  const mark = (await stateOf(thread)).activation?.enabledThrough;
  assert.equal(mark?.messageId, background.id);
  const between = await postIn(thread, ARCHITECT, mentionOf(SECOND));
  await savePolicy(thread, true);
  await pass(thread);
  assert.deepEqual((await stateOf(thread)).activation?.enabledThrough, mark);
  assert.deepEqual(await cardIdsOf(thread), [between.id]);
});

test("switching the policy on, off and on again: a mention made while it was off never becomes a card", async (t) => {
  const thread = await disabledThread(t);
  await postIn(thread, ARCHITECT, "Background without a mention.");
  await savePolicy(thread, true);
  const before = (await stateOf(thread)).activation;
  assert.ok(before);
  await savePolicy(thread, false);
  const off = (await stateOf(thread)).activation;
  assert.deepEqual(off, { ...before, enabled: false });
  await postIn(thread, ARCHITECT, mentionOf(SECOND));
  await savePolicy(thread, true);
  await pass(thread);
  assert.deepEqual(await cardIdsOf(thread), []);
  const later = await awaitingCard(thread);
  assert.deepEqual(await cardIdsOf(thread), [later]);
});

test("a pending card from before the mark expires as before_enable, and the floor moves past it", async (t) => {
  const thread = await disabledThread(t);
  await postIn(thread, ARCHITECT, "Background without a mention.");
  await savePolicy(thread, true);
  const id = await awaitingCard(thread);
  await savePolicy(thread, false);
  await savePolicy(thread, true);
  const card = await cardOf(thread, id);
  assert.equal(card?.status, "expired");
  assert.equal(card?.reason, "before_enable");
  assert.equal(
    (await stateOf(thread)).supervision?.floors[SECOND],
    card?.messageAt
  );
  await pass(thread);
  assert.deepEqual(await cardIdsOf(thread), [id]);
  const later = await awaitingCard(thread);
  assert.equal((await cardOf(thread, later))?.status, "awaiting_confirmation");
});

test("an old file without the flag, switched on while its policy file is off, is treated as a switch on", async (t) => {
  const thread = await disabledThread(t);
  await postIn(thread, ARCHITECT, "Background without a mention.");
  await savePolicy(thread, true);
  const id = await awaitingCard(thread);
  await savePolicy(thread, false);
  await editState(thread, (file) => {
    const activation = file.activation;
    assert.ok(activation);
    delete activation.enabled;
    delete activation.enabledThrough;
  });
  await savePolicy(thread, true);
  assert.equal((await cardOf(thread, id))?.status, "expired");
  assert.equal(
    (await stateOf(thread)).activation?.enabledThrough?.messageId,
    id
  );
});

test("an old file whose policy file is still on keeps no mark, so its mentions behave as before", async (t) => {
  const thread = await disabledThread(t);
  await savePolicy(thread, true);
  await editState(thread, (file) => {
    const activation = file.activation;
    assert.ok(activation);
    delete activation.enabled;
    delete activation.enabledThrough;
  });
  await savePolicy(thread, true);
  assert.equal((await stateOf(thread)).activation?.enabledThrough, undefined);
  const id = await awaitingCard(thread);
  assert.deepEqual(await cardIdsOf(thread), [id]);
});

test("a mark whose message is no longer listed falls back to its instant: a mention at or before it stays out", async (t) => {
  const thread = await disabledThread(t);
  const old = await postIn(thread, ARCHITECT, mentionOf(SECOND));
  await savePolicy(thread, true);
  await editState(thread, (file) => {
    const activation = file.activation;
    assert.ok(activation);
    activation.enabledThrough = {
      messageId: "msg_not_listed",
      at: new Date(Date.parse(old.timestamp) + 1000).toISOString()
    };
  });
  await pass(thread);
  assert.deepEqual(await cardIdsOf(thread), []);
});

test("a mark whose message is no longer listed falls back to its instant: a mention after it becomes a card", async (t) => {
  const thread = await disabledThread(t);
  const old = await postIn(thread, ARCHITECT, mentionOf(SECOND));
  await savePolicy(thread, true);
  await editState(thread, (file) => {
    const activation = file.activation;
    assert.ok(activation);
    activation.enabledThrough = {
      messageId: "msg_not_listed",
      at: new Date(Date.parse(old.timestamp) - 1000).toISOString()
    };
  });
  await pass(thread);
  assert.deepEqual(await cardIdsOf(thread), [old.id]);
});

test("a switch-off of a thread that never enabled writes no state file", async (t) => {
  const thread = await disabledThread(t);
  await savePolicy(thread, false);
  await assert.rejects(fs.access(stateFileOf(thread)));
});
