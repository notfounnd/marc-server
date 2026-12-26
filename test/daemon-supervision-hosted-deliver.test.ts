import assert from "node:assert/strict";
import { test } from "node:test";
import type { SupervisionRecord } from "../src/core/activation-supervision-types.js";
import type { HostedListeningPort } from "../src/core/codex-host-listening.js";
import type { SessionBinding } from "../src/core/session-slots.js";
import {
  deliverHosted,
  HOSTED_REASON
} from "../src/daemon/supervision-hosted-deliver.js";
import {
  hostedStartOf,
  type HostedDeps
} from "../src/daemon/supervision-hosted-start.js";
import { startRefusalOf } from "../src/daemon/supervision-start-rules.js";
import type { ThreadFile } from "../src/daemon/thread-store.js";
import {
  ACCEPT,
  BOUND,
  DONE,
  GRANTED,
  PENDING,
  PROMPT,
  REFUSE,
  RUN_ID,
  RUN_ID_2,
  SCOPE,
  SENT,
  SILENT,
  SLOT,
  STARTING,
  THROW,
  UNAVAILABLE,
  deliveringWith,
  endOf,
  fileWith,
  hostOf,
  startOf,
  storeOf,
  type DeliverCall,
  type EndView
} from "./daemon-supervision-hosted-deliver-fixtures.js";

type Scenario = {
  name: string;
  port: (calls: DeliverCall[]) => HostedListeningPort;
  prompt: string | undefined;
  record: SupervisionRecord;
  calls: DeliverCall[];
  end: EndView;
  /** The bindings of the recipient's slot in the thread file: none, one, or a pending one. */
  bindings: SessionBinding[];
};

const SCENARIOS: Scenario[] = [
  {
    name: "an accepted delivery ends the card done",
    port: deliveringWith(ACCEPT),
    prompt: PROMPT,
    record: STARTING,
    bindings: [BOUND],
    calls: [SENT],
    end: DONE
  },
  {
    name: "a refused delivery ends the card failed with the refusal",
    port: deliveringWith(REFUSE),
    prompt: PROMPT,
    record: STARTING,
    bindings: [BOUND],
    calls: [SENT],
    end: {
      status: "failed",
      reason: HOSTED_REASON.refused,
      detail: "The thread is busy"
    }
  },
  {
    name: "a delivery that throws ends the card failed, with no second try",
    port: deliveringWith(THROW),
    prompt: PROMPT,
    record: STARTING,
    bindings: [BOUND],
    calls: [SENT],
    end: UNAVAILABLE
  },
  {
    name: "a channel without delivery ends the card failed",
    port: SILENT,
    prompt: PROMPT,
    record: STARTING,
    bindings: [BOUND],
    calls: [],
    end: UNAVAILABLE
  },
  {
    name: "a prompt that cannot be read ends the card failed before any send",
    port: deliveringWith(ACCEPT),
    prompt: undefined,
    record: STARTING,
    bindings: [BOUND],
    calls: [],
    end: UNAVAILABLE
  },
  {
    name: "a slot without a binding ends the card failed, with no send",
    port: deliveringWith(ACCEPT),
    prompt: PROMPT,
    record: STARTING,
    bindings: [],
    calls: [],
    end: UNAVAILABLE
  },
  {
    name: "a slot whose native id is still pending ends the card failed, with no send",
    port: deliveringWith(ACCEPT),
    prompt: PROMPT,
    record: STARTING,
    bindings: [PENDING],
    calls: [],
    end: UNAVAILABLE
  },
  {
    name: "a card that is no longer starting is left alone",
    port: deliveringWith(ACCEPT),
    prompt: PROMPT,
    record: { ...STARTING, status: "done" },
    bindings: [BOUND],
    calls: [],
    end: DONE
  }
];

for (const scenario of SCENARIOS) {
  test(`hosted delivery: ${scenario.name}`, async () => {
    const calls: DeliverCall[] = [];
    const { store, services } = storeOf(
      fileWith([scenario.record], scenario.bindings)
    );
    const host = hostOf(services, scenario.port(calls));
    await deliverHosted(host, SCOPE, scenario.record, {
      prompt: async () => scenario.prompt
    });
    assert.deepEqual(calls, scenario.calls);
    assert.deepEqual(endOf(store.file), scenario.end);
  });
}

test("two listeners on one mention deliver once and debit once", async () => {
  const applied: ThreadFile[] = [];
  const deps: HostedDeps = {
    judge: () => GRANTED,
    apply: (file) => {
      applied.push(file);
      return file;
    }
  };
  const first = await hostedStartOf(startOf(fileWith([]), RUN_ID), deps);
  const started = first.value.started as SupervisionRecord;
  const afterStart = first.file as ThreadFile;
  const second = await hostedStartOf(startOf(afterStart, RUN_ID_2), deps);

  const calls: DeliverCall[] = [];
  const bound = { ...afterStart, slots: { [SLOT]: BOUND } } as ThreadFile;
  const { store, services } = storeOf(bound);
  const host = hostOf(services, deliveringWith(ACCEPT)(calls));
  await deliverHosted(host, SCOPE, started, {
    prompt: async () => PROMPT
  });
  await deliverHosted(host, SCOPE, started, {
    prompt: async () => PROMPT
  });

  assert.equal(first.value.response.decision, "started");
  assert.deepEqual(second.value.response, {
    decision: "refused",
    reason: "already_recorded"
  });
  assert.equal(startRefusalOf("approve", started, 2), "not_awaiting");
  assert.equal(applied.length, 1);
  assert.equal(calls.length, 1);
  assert.deepEqual(endOf(store.file), DONE);
});
