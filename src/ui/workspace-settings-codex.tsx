import * as React from "react";
import type { Translate } from "./types.js";
import { SwitchSettingField } from "./workspace-settings-switch.js";

/** The Codex remote mode as the workspace memory actions hand it over: the value in force, and the save. */
export type WorkspaceCodexRemote = {
  value: boolean | undefined;
  save: (remote: boolean) => Promise<void>;
};

/** A fixed hint, as the listening sibling has: the two states are both in the text, so it never changes with the switch. */
const CODEX_REMOTE_HINT =
  "Off: Copy opens Codex without the App Server. On: Copy connects Codex to the daemon's App Server.";

/**
 * The Codex remote mode, a row under the listening default. It only chooses the command that Copy gives: off
 * opens Codex on its own, on connects to the session the daemon hosts. It grants no tool, no activation policy
 * and no sandbox or trust change. It saves on each switch.
 */
export function CodexRemoteModeField({
  remote,
  onSave,
  t
}: {
  remote: boolean;
  onSave: (remote: boolean) => Promise<void>;
  t: Translate;
}) {
  return (
    <SwitchSettingField
      id="workspace-codex-remote-mode"
      title="Codex remote mode"
      hint={CODEX_REMOTE_HINT}
      checked={remote}
      onSave={onSave}
      t={t}
    />
  );
}
