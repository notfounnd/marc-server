import * as React from "react";
import { PermissionBlock } from "./thread-activation-permission-block.js";
import { ActingNote, permissionKeyOf } from "./thread-activation-acting.js";
import type { WaitingItem } from "./thread-activation-waiting-model.js";
import type { RowContext } from "./thread-activation-waiting-rows.js";

/**
 * The row of one open host request: the name of its Codex session's profile, or "Codex session" when no slot
 * names it, then the block a run's request shows. The decision names the host target the daemon answers.
 */
export function hostPermissionRow(item: WaitingItem, context: RowContext) {
  if (item.kind !== "host_permission") return null;
  const { t, busy, onAct, now } = context;
  const { request } = item;
  return (
    <>
      <span className="activation-detail">
        {request.recipient ?? t("Codex session")}
      </span>
      <PermissionBlock
        request={request}
        busy={busy}
        now={now}
        t={t}
        onDecide={(decision) =>
          onAct({
            kind: "permission",
            requestId: request.requestId,
            decision,
            host: request.host
          })
        }
        extra={
          <ActingNote
            pending={context.pending}
            actionKey={permissionKeyOf(request.requestId)}
            t={t}
          />
        }
      />
    </>
  );
}
