import { readFile } from "node:fs/promises";
import path from "node:path";
import { isRecord } from "./activation-rules.js";
import { marcDir } from "./paths.js";
import { SETTINGS_FILE } from "./workspace-settings-file.js";

/** The copy a Codex session offers: the variant that runs without the shared server, or the remote one. */
export const CODEX_COPY_MODES = ["no-daemon", "remote"] as const;

export type CodexCopyModeSetting = (typeof CODEX_COPY_MODES)[number];

export const DEFAULT_CODEX_COPY_MODE: CodexCopyModeSetting = "no-daemon";

/** The codex key a settings save may carry. An absent key means no change. */
export type CodexSettingsInput = { copyMode?: CodexCopyModeSetting };

/**
 * Parses the codex section of a settings save. Absent means no change. A present section must be an object,
 * and a present copyMode must be one of the modes, or the whole section is invalid.
 */
export function codexSettingsInputOf(
  codex: unknown
): CodexSettingsInput | "invalid" | undefined {
  if (codex === undefined) return undefined;
  if (!isRecord(codex)) return "invalid";
  if (codex.copyMode === undefined) return {};
  if (!isCodexCopyMode(codex.copyMode)) return "invalid";
  return { copyMode: codex.copyMode };
}

/** The copy mode a stored codex section holds. A missing or invalid value reads as the default. */
export function codexCopyModeOf(codex: unknown): CodexCopyModeSetting {
  if (!isRecord(codex)) return DEFAULT_CODEX_COPY_MODE;
  return isCodexCopyMode(codex.copyMode)
    ? codex.copyMode
    : DEFAULT_CODEX_COPY_MODE;
}

/**
 * The codex section to write. The section the file holds is kept as it is, and a saved copy mode replaces
 * its key. Unreadable JSON has no section to keep.
 */
export function codexSectionToWrite(
  content: string | undefined,
  input: CodexSettingsInput | undefined
): unknown {
  const kept = storedCodexSection(content);
  if (input === undefined) return kept;
  return { ...(isRecord(kept) ? kept : {}), ...input };
}

/**
 * The copy mode the daemon offers, read from the settings file. Without a workspace, or when the file is
 * missing, unreadable or holds an invalid value, the default applies. It is a preference only: it grants no
 * tool, no activation policy and no sandbox or trust change.
 */
export async function readCodexCopyMode(
  workspaceRoot?: string
): Promise<CodexCopyModeSetting> {
  if (workspaceRoot === undefined) return DEFAULT_CODEX_COPY_MODE;
  try {
    const content = await readFile(
      path.join(marcDir(workspaceRoot), SETTINGS_FILE),
      "utf8"
    );
    return codexCopyModeOf(storedCodexSection(content));
  } catch {
    return DEFAULT_CODEX_COPY_MODE;
  }
}

export function isCodexCopyMode(value: unknown): value is CodexCopyModeSetting {
  return CODEX_COPY_MODES.some((mode) => mode === value);
}

function storedCodexSection(content: string | undefined): unknown {
  if (content === undefined) return undefined;
  try {
    const parsed: unknown = JSON.parse(content);
    return isRecord(parsed) ? parsed.codex : undefined;
  } catch {
    return undefined;
  }
}
