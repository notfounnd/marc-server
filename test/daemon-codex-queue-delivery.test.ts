import assert from "node:assert/strict";
import { test } from "node:test";
import type { SupervisionRecord } from "../src/core/activation-supervision-types.js";
import {
  QUEUE_REASON,
  type QueueListeningPort
} from "../src/core/codex-queue-port.js";
import { deliverHosted } from "../src/daemon/supervision-hosted-deliver.js";
import {
  ACCEPT,
  BOUND,
  DONE,
  NATIVE,
  PROMPT,
  SCOPE,
  STARTING,
  deliveringWith,
  endOf,
  fileWith,
  hostOf,
  storeOf,
  type DeliverCall
} from "./daemon-supervision-hosted-deliver-fixtures.js";

const FAILED_DETAIL =
  "The Codex queue did not take the message, so it was not sent again.";

/** A card started on the queue route: the same starting card, marked as a delivery to a TUI without remote. */
const QUEUED: SupervisionRecord = {
  ...STARTING,
  turn: {
    generation: 1,
    mode: "resume",
    fingerprint: "fingerprint-1",
    continuation: false,
    hosted: true,
    queue: true
  }
};

type QueueCall = { nativeSessionId: string; text: string };

/** A queue port that records each text it is handed, and answers the given verdict. */
function queueOf(calls: QueueCall[], answer: boolean): QueueListeningPort {
  return {
    deliver: async (_root, nativeSessionId, text) => {
      calls.push({ nativeSessionId, text });
      return answer;
    }
  };
}

test("a queued card goes to the Codex queue once, ends done, and never reaches the App Server", async () => {
  const queued: QueueCall[] = [];
  const hosted: DeliverCall[] = [];
  const { store, services } = storeOf(fileWith([QUEUED], [BOUND]));
  const host = hostOf(services, deliveringWith(ACCEPT)(hosted));
  const deps = { prompt: async () => PROMPT, queue: queueOf(queued, true) };
  await deliverHosted(host, SCOPE, QUEUED, deps);
  await deliverHosted(host, SCOPE, QUEUED, deps);
  assert.deepEqual(queued, [{ nativeSessionId: NATIVE, text: PROMPT }]);
  assert.deepEqual(hosted, []);
  assert.deepEqual(endOf(store.file), DONE);
});

test("a refused queue command ends the card failed with queue_unavailable, and it is not sent again", async () => {
  const queued: QueueCall[] = [];
  const { store, services } = storeOf(fileWith([QUEUED], [BOUND]));
  const host = hostOf(services, deliveringWith(ACCEPT)([]));
  const deps = { prompt: async () => PROMPT, queue: queueOf(queued, false) };
  await deliverHosted(host, SCOPE, QUEUED, deps);
  await deliverHosted(host, SCOPE, QUEUED, deps);
  assert.deepEqual(endOf(store.file), {
    status: "failed",
    reason: QUEUE_REASON.unavailable,
    detail: FAILED_DETAIL
  });
  assert.equal(queued.length, 1);
});

test("a queued card without a queue port fails as queue_unavailable, and nothing is sent", async () => {
  const hosted: DeliverCall[] = [];
  const { store, services } = storeOf(fileWith([QUEUED], [BOUND]));
  const host = hostOf(services, deliveringWith(ACCEPT)(hosted));
  await deliverHosted(host, SCOPE, QUEUED, { prompt: async () => PROMPT });
  assert.deepEqual(endOf(store.file), {
    status: "failed",
    reason: QUEUE_REASON.unavailable,
    detail: FAILED_DETAIL
  });
  assert.deepEqual(hosted, []);
});

test("the prompt reader receives the queue route for a queued card, and the hosted route otherwise", async () => {
  const routes: string[] = [];
  const { services } = storeOf(fileWith([QUEUED], [BOUND]));
  const host = hostOf(services, deliveringWith(ACCEPT)([]));
  const prompt = async (
    _host: unknown,
    _scope: unknown,
    _record: unknown,
    route: string
  ) => {
    routes.push(route);
    return PROMPT;
  };
  await deliverHosted(host, SCOPE, QUEUED, {
    prompt,
    queue: queueOf([], true)
  } as Parameters<typeof deliverHosted>[3]);
  assert.deepEqual(routes, ["queue"]);
});
