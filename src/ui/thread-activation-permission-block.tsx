import * as React from "react";
import { Button } from "./common.js";
import {
  timeText,
  type PermissionDecision
} from "./thread-activation-waiting-model.js";
import type { ActivationPermissionView, Translate } from "./types.js";

/**
 * The block of one open permission request: its title, its summary, its timing, and the Allow and Deny
 * buttons. A run's card and a host row show this same block. The extra node is the row's own action, if any.
 */
export function PermissionBlock({
  request,
  busy,
  now,
  t,
  onDecide,
  extra
}: {
  request: ActivationPermissionView;
  busy: boolean;
  now: number;
  t: Translate;
  onDecide: (decision: PermissionDecision) => void;
  extra?: React.ReactNode;
}) {
  return (
    <div className="activation-perm">
      <strong>{t("Allow {{tool}}?", { tool: request.toolName })}</strong>
      <code>{request.summary}</code>
      <span className="activation-detail">
        {t("Asked {{time}} ago", {
          time: timeText(t, now - Date.parse(request.createdAt))
        })}
        {" · "}
        {t("denied in {{time}} without an answer", {
          time: timeText(t, Date.parse(request.expiresAt) - now)
        })}
      </span>
      <div className="activation-actions">
        <Button
          variant="primary"
          disabled={busy}
          onClick={() => onDecide("allow")}
        >
          {t("Allow")}
        </Button>
        <Button
          variant="secondary"
          className="activation-danger"
          disabled={busy}
          onClick={() => onDecide("deny")}
        >
          {t("Deny")}
        </Button>
        {extra}
      </div>
    </div>
  );
}
