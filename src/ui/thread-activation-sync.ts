import type { ThreadActivationView } from "./types.js";
import type { ServerFailure } from "./thread-activation-failures.js";

export type ActivationStatus = "loading" | "ready" | "error";

/**
 * The phases of one card action, from the click until a read that started after the daemon answered
 * arrives valid. `sending`: the request is in flight. `awaitingRead`: the daemon answered and the next
 * read decides. `retrying`: a read started after the answer failed, and the panel retries it.
 */
export type ActionPhase = "sending" | "awaitingRead" | "retrying";

/**
 * One thread's activation state. `latest` is the newest read or write settled, so an older read never
 * replaces a newer one. `answeredAt` is the number of the last read issued when the daemon answered: only
 * a read numbered after it clears the action, because a read started before the answer predates it.
 */
export type ActivationModel = {
  status: ActivationStatus;
  view?: ThreadActivationView;
  failure?: ServerFailure;
  actionFailure?: ServerFailure;
  latest: number;
  answeredAt?: number;
  actionKey?: string;
  phase?: ActionPhase;
  failures: number;
};

export const INITIAL_ACTIVATION: ActivationModel = {
  status: "loading",
  latest: 0,
  failures: 0
};

/**
 * `viewWritten` is a view returned by a write, numbered when it settles. It refreshes the view but never
 * clears the block: a write computed before the answer can settle after it, so only a read decides.
 */
export type ActivationEvent =
  | { type: "actionStarted"; actionKey: string }
  | { type: "actionAnswered"; issued: number; actionFailure?: ServerFailure }
  | { type: "actionFailureCleared" }
  | { type: "visitOpened"; issued: number }
  | { type: "viewLoaded"; seq: number; view: ThreadActivationView }
  | { type: "viewWritten"; seq: number; view: ThreadActivationView }
  | { type: "readFailed"; seq: number; failure: ServerFailure };

/** The card is blocked from its click until the action clears. A second click cannot start while it is. */
export function isBlocked(model: ActivationModel): boolean {
  return model.phase !== undefined;
}

export function isRefreshing(model: ActivationModel): boolean {
  return model.phase === "retrying";
}

/** Automatic retries after 1, 2 and 4 seconds, then every 5 seconds while the thread stays open. */
export function retryDelayMs(failures: number): number {
  if (failures > 3) return 5_000;
  return 1_000 * 2 ** (failures - 1);
}

export function reduceActivation(
  model: ActivationModel,
  event: ActivationEvent
): ActivationModel {
  if (event.type === "actionStarted")
    return startAction(model, event.actionKey);
  if (event.type === "actionAnswered") return answerAction(model, event);
  if (event.type === "actionFailureCleared")
    return { ...model, actionFailure: undefined };
  if (event.type === "visitOpened") return openVisit(model, event.issued);
  if (event.seq <= model.latest) return model;
  if (event.type === "viewLoaded")
    return settleView(model, event.seq, event.view);
  if (event.type === "viewWritten")
    return settleWritten(model, event.seq, event.view);
  return settleFailure(model, event.seq, event.failure);
}

function startAction(
  model: ActivationModel,
  actionKey: string
): ActivationModel {
  if (isBlocked(model)) return model;
  return {
    ...model,
    actionKey,
    phase: "sending",
    answeredAt: undefined,
    failure: undefined,
    actionFailure: undefined,
    failures: 0
  };
}

function answerAction(
  model: ActivationModel,
  event: { issued: number; actionFailure?: ServerFailure }
): ActivationModel {
  if (model.phase !== "sending") return model;
  return {
    ...model,
    phase: "awaitingRead",
    answeredAt: event.issued,
    actionFailure: event.actionFailure
  };
}

/**
 * A new visit drops the view and the failure of the earlier one, and sets the boundary to the newest number
 * issued, so a read from an earlier visit cannot land. The blocked action of the thread is kept.
 */
function openVisit(model: ActivationModel, issued: number): ActivationModel {
  const visit: ActivationModel = {
    ...model,
    status: "loading",
    view: undefined,
    failure: undefined,
    latest: issued
  };
  if (!isBlocked(model)) return { ...visit, actionFailure: undefined };
  return visit;
}

/** A read or write numbered after the answer decides the action. An older one only refreshes the view. */
function isAfterAnswer(model: ActivationModel, seq: number): boolean {
  return model.answeredAt !== undefined && seq > model.answeredAt;
}

function settleView(
  model: ActivationModel,
  seq: number,
  view: ThreadActivationView
): ActivationModel {
  const settled = { ...model, latest: seq, status: "ready" as const, view };
  if (!isBlocked(model)) return { ...settled, failure: undefined };
  if (!isAfterAnswer(model, seq)) return { ...settled, failure: model.failure };
  return {
    ...settled,
    failure: undefined,
    actionKey: undefined,
    phase: undefined,
    answeredAt: undefined,
    failures: 0
  };
}

/** A written view refreshes the view and the boundary. It never clears the block. */
function settleWritten(
  model: ActivationModel,
  seq: number,
  view: ThreadActivationView
): ActivationModel {
  const settled = { ...model, latest: seq, status: "ready" as const, view };
  if (isBlocked(model)) return settled;
  return { ...settled, failure: undefined };
}

function settleFailure(
  model: ActivationModel,
  seq: number,
  failure: ServerFailure
): ActivationModel {
  if (!isBlocked(model)) {
    return { ...model, latest: seq, status: "error", view: undefined, failure };
  }
  if (!isAfterAnswer(model, seq)) return { ...model, latest: seq };
  return {
    ...model,
    latest: seq,
    status: statusAfterFailure(model),
    phase: "retrying",
    failure,
    failures: model.failures + 1
  };
}

/** With no view on screen, a failed read after the answer shows its failure as an error. A held view stays. */
function statusAfterFailure(model: ActivationModel): ActivationStatus {
  if (model.view === undefined) return "error";
  return model.status;
}

/**
 * The state of every thread the panel has seen, keyed by workspace and thread. A thread keeps its blocked
 * action when the panel switches away and back. The numbering is shared, so a read started anywhere is
 * compared with a view returned by a write anywhere. Only the current visit shows a view.
 */
export class ThreadActivationStore {
  private readonly models = new Map<string, ActivationModel>();
  private counter = 0;
  private visit: string | undefined;

  model(key: string): ActivationModel {
    return this.models.get(key) ?? INITIAL_ACTIVATION;
  }

  /**
   * The model the panel may show now. While another thread is the current visit, this thread shows no view
   * and no failure, but keeps its blocked action, so the card stays blocked when the panel returns to it.
   */
  visible(key: string): ActivationModel {
    if (this.visit === key) return this.model(key);
    return {
      ...this.model(key),
      status: "loading",
      view: undefined,
      failure: undefined
    };
  }

  /** Starts a visit to `key`. Opening the thread that is already current is not a new visit. */
  open(key: string): ActivationModel {
    if (this.visit === key) return this.model(key);
    this.visit = key;
    return this.dispatch(key, { type: "visitOpened", issued: this.issued() });
  }

  /** The number of the next read or write. It is taken when the read starts, or when a write settles. */
  nextSeq(): number {
    this.counter += 1;
    return this.counter;
  }

  /** The newest number handed out so far: the boundary a daemon answer records. */
  issued(): number {
    return this.counter;
  }

  dispatch(key: string, event: ActivationEvent): ActivationModel {
    const next = reduceActivation(this.model(key), event);
    this.models.set(key, next);
    return next;
  }
}
