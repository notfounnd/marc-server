import type { Translate } from "./types.js";

const GENERIC_FAILURE = "Could not copy the command";

/**
 * What a remote copy needs from its surroundings. `writeText` is the browser's plain text write, and `notify` shows
 * the notice of the outcome. Tests inject both.
 */
export type RemoteCopy = {
  writeText: (text: string) => Promise<void>;
  notify: (message: string, kind?: "error") => void;
  t: Translate;
};

/**
 * Copies the `marc codex-open` line that the daemon built for the slot. The line is already known, so the write starts
 * inside the click and no request is awaited. The line itself starts the server when someone runs it, from any folder.
 */
export function copyRemoteCommand(copy: RemoteCopy, line: string): void {
  void copy.writeText(line).then(
    () => copy.notify(copy.t("Command copied")),
    () => copy.notify(copy.t(GENERIC_FAILURE), "error")
  );
}

/** Every label the remote copy path can show, for the catalog test. */
export const COPY_LABEL_KEYS: string[] = [
  "Command copied",
  "Could not copy the command"
];
