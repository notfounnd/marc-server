import assert from "node:assert/strict";
import test from "node:test";
import {
  busyOn,
  markTurn,
  type BusyTurns
} from "../src/daemon/codex-host-busy.js";

type HostTurns = { busyTurns?: BusyTurns };

/** The busy bookkeeping the host controller keeps: a turn start and end, per native session. */
test("a turn on one session makes only that session busy", () => {
  const state: HostTurns = {};
  markTurn(state, "started", "native-a", "turn-1");
  assert.equal(busyOn(state.busyTurns, "native-a"), true);
  assert.equal(busyOn(state.busyTurns, "native-b"), false);
});

test("a session stays busy while any of its turns runs, and is idle once the last one ends", () => {
  const state: HostTurns = {};
  markTurn(state, "started", "native-a", "turn-1");
  markTurn(state, "started", "native-a", "turn-2");
  markTurn(state, "ended", "native-a", "turn-1");
  assert.equal(busyOn(state.busyTurns, "native-a"), true);
  markTurn(state, "ended", "native-a", "turn-2");
  assert.equal(busyOn(state.busyTurns, "native-a"), false);
});

test("an end with no start of its own changes nothing, and does not mark the session busy", () => {
  const state: HostTurns = {};
  markTurn(state, "ended", "native-a", "turn-9");
  assert.equal(busyOn(state.busyTurns, "native-a"), false);
  assert.equal(state.busyTurns?.size ?? 0, 0);
});

test("a repeated start of the same turn counts once, so one end is enough to clear it", () => {
  const state: HostTurns = {};
  markTurn(state, "started", "native-a", "turn-1");
  markTurn(state, "started", "native-a", "turn-1");
  markTurn(state, "ended", "native-a", "turn-1");
  assert.equal(busyOn(state.busyTurns, "native-a"), false);
});

test("a notification with no host state, or no session, changes nothing", () => {
  markTurn(undefined, "started", "native-a", "turn-1");
  const state: HostTurns = {};
  markTurn(state, "started", undefined, "turn-1");
  assert.equal(state.busyTurns, undefined);
  assert.equal(busyOn(undefined, "native-a"), false);
});
