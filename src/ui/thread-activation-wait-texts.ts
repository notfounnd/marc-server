/** The texts of a waiting card or hold for a thread policy, turn-limit or cycle-ledger reason. */
export type WaitText = { title: string; detail: string };

/** The policy, turn-limit and ledger wait texts, kept apart so the waiting model stays within its line budget. */
export const POLICY_WAIT_TEXT: Partial<Record<string, WaitText>> = {
  hosted_not_listening: {
    title: "{{agent}} is not listening yet",
    detail: "The mention is delivered once its session listens"
  },
  paused: {
    title: "Activations are paused in this workspace",
    detail: "Resume them in the workspace pause control"
  },
  policy_disabled: {
    title: "Activations are off for this thread",
    detail: "Turn the switch on and save to resume them"
  },
  policy_not_ready: {
    title: "The thread policy is not ready",
    detail: "Save it first"
  },
  turn_timeout_tampered: {
    title: "The turn time limit was edited by hand",
    detail: "Save it in workspace settings to authorize it"
  },
  turn_timeout_unreadable: {
    title: "The turn time limit cannot be read",
    detail: "Save it in workspace settings"
  },
  revision_mismatch: {
    title: "The thread policy changed since its last save",
    detail: "Save it again to count its cycles"
  },
  policy_tampered: {
    title: "The thread policy was edited by hand",
    detail: "Save it again to count its cycles"
  },
  settings_tampered: {
    title: "The cycle settings were edited by hand",
    detail: "Save them again in workspace settings"
  },
  policy_outdated: {
    title: "The thread policy needs a save",
    detail: "Save it to count its cycles"
  },
  ledger_restored: {
    title: "The cycle counters were restored from an older copy",
    detail: "Recover the state in the activation panel"
  }
};
