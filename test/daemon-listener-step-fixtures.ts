import type { SessionBinding } from "../src/core/session-slots.js";
import { slotKey } from "../src/core/session-slots.js";
import type { ProcessTableRead } from "../src/core/process-table.js";
import type { ArmFacts, EnrollFacts } from "../src/daemon/listener-steps.js";
import { confirmStep, enrollStep } from "../src/daemon/listener-steps.js";
import type { ThreadFile } from "../src/daemon/thread-store.js";

export const THREAD = "thread-listener";
export const CODEX = "codex-software-architect";
export const PRINCIPAL = "session-codex";
export const HELPER_A = "helper-session-a";
export const HELPER_B = "helper-session-b";
export const HOST_ID = "host-1";
export const HOST_PID = 4100;
export const HOST_START = 1000;
export const WAITER_PID = 4200;
export const NOW = Date.parse("2026-11-14T12:00:00.000Z");

export const LIVE_TABLE: ProcessTableRead = {
  status: "available",
  rows: [
    { pid: WAITER_PID, ppid: HOST_PID },
    { pid: HOST_PID, ppid: 1, startedAt: HOST_START }
  ]
};

/** A binding of the recipient's slot, owned by the host, at generation 1 unless a test changes it. */
export function bindingOf(
  overrides: Partial<SessionBinding> = {}
): SessionBinding {
  return {
    workspaceId: "ws",
    threadId: THREAD,
    profile: CODEX,
    client: "codex",
    nativeSessionId: PRINCIPAL,
    hostId: HOST_ID,
    origin: "open",
    generation: 1,
    owner: { clientPid: HOST_PID, clientStartedAt: HOST_START },
    boundAt: "2026-11-14T11:00:00.000Z",
    conflicts: [],
    ...overrides
  };
}

export function fileWith(binding: SessionBinding): ThreadFile {
  const key = slotKey({ workspaceId: "ws", threadId: THREAD, profile: CODEX });
  return {
    version: 1,
    generation: 0,
    slots: { [key]: binding },
    createdAt: "2026-11-14T11:00:00.000Z"
  } as ThreadFile;
}

/** The slot's binding for a recipient, read from the file of the same step, as the routes read it. */
export function bindingsOf(
  file: ThreadFile
): (recipient: string) => SessionBinding | undefined {
  return (recipient) =>
    file.slots[
      slotKey({ workspaceId: "ws", threadId: THREAD, profile: recipient })
    ];
}

export function enrollmentFor(helper: string): EnrollFacts {
  return {
    helperSessionId: helper,
    recipient: CODEX,
    hostId: HOST_ID,
    hostPid: HOST_PID,
    hostStartedAt: HOST_START
  };
}

/** Enrolls one helper with a fixed enrollment id, then returns the file with the enrollment written. */
export function enrolled(
  file: ThreadFile,
  helper: string,
  enrollmentId: string
): ThreadFile {
  const step = enrollStep(file, enrollmentFor(helper), NOW, () => enrollmentId);
  return step.file as ThreadFile;
}

/** The principal confirms an enrollment, then returns the file with the delegation written. */
export function confirmed(
  file: ThreadFile,
  enrollmentId: string,
  at = NOW
): ThreadFile {
  const step = confirmStep(
    file,
    { principalSessionId: PRINCIPAL, enrollmentId },
    bindingsOf(file),
    at
  );
  return step.file as ThreadFile;
}

export function armFacts(overrides: Partial<ArmFacts> = {}): ArmFacts {
  return {
    helperSessionId: HELPER_A,
    recipient: CODEX,
    ppid: HOST_PID,
    table: LIVE_TABLE,
    ...overrides
  };
}
