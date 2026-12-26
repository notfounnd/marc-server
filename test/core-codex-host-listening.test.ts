import assert from "node:assert/strict";
import test from "node:test";
import {
  hostedListeningOf,
  type HostedListening
} from "../src/core/codex-host-listening.js";

const VALID: HostedListening = {
  linked: true,
  subscribed: true,
  policyEnabled: true,
  ownerGeneration: 2,
  hostGeneration: 2
};

const CASES: readonly {
  name: string;
  input: HostedListening;
  expected: boolean;
}[] = [
  {
    name: "a session with its link, its subscription, the policy and the current owner listens",
    input: VALID,
    expected: true
  },
  {
    name: "no link means it does not listen",
    input: { ...VALID, linked: false },
    expected: false
  },
  {
    name: "no subscription to its thread means it does not listen",
    input: { ...VALID, subscribed: false },
    expected: false
  },
  {
    name: "the policy off means it does not listen",
    input: { ...VALID, policyEnabled: false },
    expected: false
  },
  {
    name: "an owner of an earlier generation is not the owner",
    input: { ...VALID, ownerGeneration: 1 },
    expected: false
  },
  {
    name: "an owner with no generation is not the owner of a hosted session",
    input: { ...VALID, ownerGeneration: undefined },
    expected: false
  }
];

for (const row of CASES) {
  test(`hosted listening: ${row.name}`, () => {
    assert.equal(hostedListeningOf(row.input), row.expected);
  });
}
