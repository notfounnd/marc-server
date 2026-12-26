import assert from "node:assert/strict";
import { test } from "node:test";
import {
  awaitingCard,
  cardPost,
  cardsOf,
  MINUTE_MS,
  parseReply,
  pass,
  supervisedThread
} from "./daemon-supervision-fixtures.js";

/** The policy under test keeps a card one day. A card is judged two minutes after the start. */
const JUST_BEFORE_DEADLINE_MS = 1437 * MINUTE_MS;
const PAST_DEADLINE_MS = 1441 * MINUTE_MS;

test("the startup pass expires a card past its deadline and starts nothing", async (t) => {
  const thread = await supervisedThread(t);
  const id = await awaitingCard(thread);
  thread.clock.ms += PAST_DEADLINE_MS;
  await pass(thread);
  assert.deepEqual(
    (await cardsOf(thread)).map((card) => [card.messageId, card.status]),
    [[id, "expired"]]
  );
  assert.deepEqual(thread.runs.starts, []);
});

test("an approval of a card past its deadline is refused and the card stays expired", async (t) => {
  const thread = await supervisedThread(t);
  const id = await awaitingCard(thread);
  thread.clock.ms += PAST_DEADLINE_MS;
  const reply = await cardPost(thread, "approve", id);
  assert.deepEqual(
    [
      parseReply(reply).decision,
      parseReply(reply).reason,
      parseReply(reply).status
    ],
    ["refused", "expired", "expired"]
  );
  assert.deepEqual(
    (await cardsOf(thread)).map((card) => card.status),
    ["expired"]
  );
  assert.deepEqual(thread.runs.starts, []);
});

test("an approval of a card not yet at its deadline still starts the turn", async (t) => {
  const thread = await supervisedThread(t);
  const id = await awaitingCard(thread);
  thread.clock.ms += JUST_BEFORE_DEADLINE_MS;
  const reply = await cardPost(thread, "approve", id);
  assert.equal(parseReply(reply).decision, "started");
  assert.equal(thread.runs.starts.length, 1);
});
