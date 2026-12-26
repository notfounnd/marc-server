import type { ActivationHostTarget } from "./activation-supervision-view.js";
import {
  POLICY_WAIT_TEXT,
  type WaitText
} from "./thread-activation-wait-texts.js";
import type {
  ActivationHoldView,
  ActivationHostPermissionView,
  ActivationPermissionView,
  ActivationSupervisionCard,
  ActivationSupervisionStatus,
  ThreadActivationView,
  Translate
} from "./types.js";

/** The kinds of item the waiting section lists. The first four ask for an action; the rest only tell. */
export type WaitingKind =
  | "permission"
  | "host_permission"
  | "start"
  | "continue"
  | "retry"
  | "stopped"
  | "running"
  | "waiting"
  | "hold";

/** The kinds that come from a card. A permission row and a hold row have their own shapes. */
export type CardKind = Exclude<
  WaitingKind,
  "permission" | "host_permission" | "hold"
>;

/** One row. Its key is unique within the section, so a re-render keeps the same row. */
export type WaitingItem =
  | {
      kind: "permission";
      key: string;
      card: ActivationSupervisionCard;
      request: ActivationPermissionView;
    }
  | {
      kind: "host_permission";
      key: string;
      request: ActivationHostPermissionView;
    }
  | { kind: "hold"; key: string; hold: ActivationHoldView }
  | { kind: CardKind; key: string; card: ActivationSupervisionCard };

/** The kinds that ask for a human action. Only these count on the ⚡ button. */
const ACTIONABLE: readonly WaitingKind[] = [
  "permission",
  "host_permission",
  "start",
  "continue",
  "retry"
];

/** The order of the section: open permission requests, starts, failures with an action, turns, then waits. */
const RANK: Record<WaitingKind, number> = {
  permission: 0,
  host_permission: 0,
  start: 1,
  continue: 2,
  retry: 2,
  stopped: 3,
  running: 3,
  waiting: 4,
  hold: 4
};

/** Dispatch table: the kind a card shows as. A status not listed has no row in the section. */
const CARD_KIND: Partial<
  Record<
    ActivationSupervisionStatus,
    (card: ActivationSupervisionCard) => CardKind
  >
> = {
  awaiting_confirmation: () => "start",
  waiting: () => "waiting",
  starting: () => "running",
  running: () => "running",
  failed: failedKindOf
};

/** A timed-out failure offers Continue; any other failure that Retry accepts offers Retry. */
function failedKindOf(card: ActivationSupervisionCard): CardKind {
  if (card.canContinue && card.reason === "timeout") return "continue";
  if (card.canRetry && card.reason !== "timeout") return "retry";
  return "stopped";
}

function itemsOfCard(card: ActivationSupervisionCard): WaitingItem[] {
  if (card.status === "running" && card.permissions.length > 0) {
    return card.permissions.map(
      (request): WaitingItem => ({
        kind: "permission",
        key: `permission:${card.messageId}:${card.recipient}:${request.requestId}`,
        card,
        request
      })
    );
  }
  const kindOf = CARD_KIND[card.status];
  if (kindOf === undefined) return [];
  const kind = kindOf(card);
  return [{ kind, key: `${kind}:${card.messageId}:${card.recipient}`, card }];
}

function holdItemOf(hold: ActivationHoldView): WaitingItem {
  return {
    kind: "hold",
    key: `hold:${hold.messageId}:${hold.recipient}`,
    hold
  };
}

function hostItemOf(request: ActivationHostPermissionView): WaitingItem {
  return {
    kind: "host_permission",
    key: `host_permission:${request.requestId}`,
    request
  };
}

/**
 * The rows of the waiting section, in their order. A card with open permission requests lists one row per
 * request; a card without requests lists one row. Final states have no row. Holds are rows without an action.
 * Each open host request of the thread lists one row of its own.
 */
export function waitingItemsOf(
  view:
    | Pick<ThreadActivationView, "supervision" | "holds" | "hostPermissions">
    | undefined
): WaitingItem[] {
  const cards = (view?.supervision ?? []).flatMap(itemsOfCard);
  const hosts = (view?.hostPermissions ?? []).map(hostItemOf);
  const holds = (view?.holds ?? []).map(holdItemOf);
  return [...cards, ...hosts, ...holds].sort(
    (a, b) => RANK[a.kind] - RANK[b.kind]
  );
}

/** The number on the section title and on the ⚡ button: only the rows that ask for an action. */
export function waitingCountOf(
  view:
    | Pick<ThreadActivationView, "supervision" | "holds" | "hostPermissions">
    | undefined
): number {
  return waitingItemsOf(view).filter((item) => ACTIONABLE.includes(item.kind))
    .length;
}

export const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

/** A time span as a message key and its count: whole hours from one hour on, minutes below that. */
export type DurationText = { key: string; count: number };

export function durationOf(ms: number): DurationText {
  if (ms >= HOUR_MS)
    return { key: "{{count}} h", count: Math.floor(ms / HOUR_MS) };
  return {
    key: "{{count}} min",
    count: Math.max(0, Math.ceil(ms / MINUTE_MS))
  };
}

/** The en-US title of a failed card, by the reason the turn recorded. Unknown reasons read as a plain failure. */
const FAILURE_TITLE: Partial<Record<string, string>> = {
  timeout: "{{agent}} stopped at the time limit",
  crashed: "{{agent}} stopped unexpectedly",
  invalid_output: "The client's result could not be read",
  session_not_found: "The linked session no longer exists",
  auth: "The client is not signed in",
  client_missing: "The client is not installed on this machine",
  codex_cli_missing:
    "Codex CLI not found. Install the Codex CLI and try again.",
  codex_probe_failed:
    "Codex CLI did not pass its startup check. Check that it starts in a terminal and try again.",
  codex_capability_missing:
    "The Codex CLI does not offer a feature this turn needs. Update the Codex CLI and try again.",
  codex_workspace_untrusted: "Codex marks this folder as untrusted.",
  codex_workspace_not_approved:
    "This folder isn't approved in Codex yet. Open Codex here once and confirm.",
  codex_required_mcp_failed:
    "The turn did not start because a required tool server did not start in Codex. Check that Codex starts in a terminal, then try again.",
  hosted_refused: "The Codex session did not accept the message",
  hosted_unavailable: "The Codex session could not receive the message",
  queue_unavailable: "The Codex queue could not deliver the message",
  delivery_uncertain: "Delivery to the Codex session is uncertain",
  revoked: "The start was revoked before the turn began",
  error: "The turn failed"
};

export function failureTitleKeyOf(reason: string | undefined): string {
  return FAILURE_TITLE[reason ?? ""] ?? "The turn failed";
}

export type { WaitText };

/** The en-US text of a wait, by the reason the daemon recorded. Unknown reasons read as a plain wait. */
const WAIT_TEXT: Partial<Record<string, WaitText>> = {
  busy: {
    title: "{{agent}} is busy",
    detail: "It will be checked again when the turn ends"
  },
  not_listening: {
    title: "{{agent}} is open but not listening",
    detail: "Wake it in its terminal, or close it to start it from here"
  },
  checking_sessions: {
    title: "Checking sessions",
    detail: "The daemon just started · this takes up to 45 s"
  },
  other_host: {
    title: "{{agent}} is open on another machine",
    detail: "Only that machine can wake it"
  },
  identity_unverified: {
    title: "{{agent}}'s session could not be verified",
    detail:
      "mARC will not start a second session while the open one is unverified"
  },
  unknown: {
    title: "{{agent}}'s session state is unclear",
    detail:
      "Check its sessions in the sessions menu. The mention is checked again on its own."
  },
  conflict: {
    title: "{{agent}} has conflicting sessions",
    detail:
      "Check its sessions in the sessions menu. The mention is checked again on its own."
  },
  budget_exhausted: {
    title: "This stage used all its cycles",
    detail: "Add cycles or advance the stage"
  },
  workspace_paused: {
    title: "Activations are paused in this workspace",
    detail: "Resume them in the workspace pause control"
  },
  ledger_lost: {
    title: "The thread state file is missing",
    detail: "Recover the state in the activation panel"
  },
  ledger_invalid: {
    title: "The thread state file cannot be read",
    detail: "Recover the state in the activation panel"
  },
  ...POLICY_WAIT_TEXT
};

const WAIT_FALLBACK: WaitText = {
  title: "{{agent}} is waiting",
  detail: "Nothing to do until the cause clears"
};

export function waitTextOf(reason: string | undefined): WaitText {
  return WAIT_TEXT[reason ?? ""] ?? WAIT_FALLBACK;
}

/** The en-US detail of an identity hold, by the check that failed. A code not listed keeps the general detail. */
const IDENTITY_DETAIL: Partial<Record<string, string>> = {
  no_pid: "The listener did not say which process it is",
  no_binding: "No session holds this slot yet",
  session_mismatch: "A different session holds this slot",
  no_client_pid: "The slot does not record its client process",
  process_table_unavailable: "The process table could not be read",
  not_descendant: "The listener does not run under the slot's client",
  agents_unavailable: "The client list could not be read",
  start_mismatch: "The slot's client is not running, or started again"
};

/**
 * The text of a hold row. An identity hold whose recorded check is listed names the check that failed; any
 * other hold, a hold without a check, or an unknown check keeps the general text of its reason.
 */
export function holdTextOf(
  hold: Pick<ActivationHoldView, "reason" | "identityCheck">
): WaitText {
  const text = waitTextOf(hold.reason);
  if (hold.reason !== "identity_unverified") return text;
  const detail = IDENTITY_DETAIL[hold.identityCheck ?? ""];
  if (detail === undefined) return text;
  return { title: text.title, detail };
}

/** The card actions the daemon names, and the permission decisions the panel sends. */
export type CardAction = "approve" | "decline" | "retry" | "continue";
export type PermissionDecision = "allow" | "deny";

export function supervisionPathOf(
  workspaceId: string,
  threadId: string,
  action: CardAction
): string {
  return `${threadBase(workspaceId, threadId)}/activation/supervision/${action}`;
}

/** A span of time as its text: "23 h" or "42 min", translated through its key. */
export function timeText(t: Translate, ms: number): string {
  const duration = durationOf(ms);
  return t(duration.key, { count: duration.count });
}

export function permissionPathOf(
  workspaceId: string,
  threadId: string,
  requestId: string
): string {
  const path = `${threadBase(workspaceId, threadId)}/activation/supervision/permissions`;
  return `${path}/${encodeURIComponent(requestId)}`;
}

/** The permission decision the panel sends: its request, its decision, and the host target of a host request. */
export type PermissionActInput = {
  requestId: string;
  decision: PermissionDecision;
  host?: ActivationHostTarget;
};

/**
 * A permission decision names its request. A host request also names its host target, which the daemon reads
 * from the body to answer the host. The daemon accepts only the panel's own decision.
 */
export function permissionRequest(
  act: PermissionActInput,
  workspaceId: string,
  threadId: string
): { path: string; body: unknown } {
  const path = permissionPathOf(workspaceId, threadId, act.requestId);
  if (act.host === undefined) return { path, body: { decision: act.decision } };
  return { path, body: { decision: act.decision, host: act.host } };
}

function threadBase(workspaceId: string, threadId: string): string {
  return `/api/workspaces/${encodeURIComponent(workspaceId)}/threads/${encodeURIComponent(threadId)}`;
}

/** Every key of this module, for the catalog test. Table keys are not literal t() calls. */
export const WAITING_LABEL_KEYS: string[] = [
  "Waiting for you",
  "Codex session",
  "{{count}} h",
  "{{count}} min",
  ...Object.values(FAILURE_TITLE).filter(
    (text): text is string => text !== undefined
  ),
  "The turn failed",
  ...Object.values(WAIT_TEXT).flatMap((text) =>
    text === undefined ? [] : [text.title, text.detail]
  ),
  WAIT_FALLBACK.title,
  WAIT_FALLBACK.detail,
  ...Object.values(IDENTITY_DETAIL).filter(
    (text): text is string => text !== undefined
  )
];
