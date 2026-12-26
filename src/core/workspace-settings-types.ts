import type { CodexCopyModeSetting } from "./codex-copy-mode.js";

export type WorkspaceDocumentSource = {
  path: string;
  authority: "normative" | "reference";
};

/** activation.cyclesPerStage: the value in force, the file's value or the default when absent or invalid. */
/** listening.defaultOn: the workspace default for listening to a thread when a session starts on it. Off by default. */
/** codex.copyMode: the copy a Codex session offers. "no-daemon" by default; a preference, not an authorization. */
export type WorkspaceSettings = {
  memory: {
    autoRebuild: boolean;
    embeddingBatchSize: number;
    documentSources: WorkspaceDocumentSource[];
  };
  activation: { cyclesPerStage: number };
  listening: { defaultOn: boolean };
  codex: { copyMode: CodexCopyModeSetting };
};

export type WorkspaceSettingsInput = {
  memory?: { autoRebuild?: boolean; embeddingBatchSize?: number };
  activation?: { cyclesPerStage?: number };
  listening?: { defaultOn?: boolean };
  codex?: { copyMode?: CodexCopyModeSetting };
};
