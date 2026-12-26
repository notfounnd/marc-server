/**
 * The check of the Codex native binary a turn starts. The path comes from the resolver, never from a setting. Only a
 * missing or non-file executable refuses. The version is read with `--version` without a shell, a hidden window and a
 * short timeout, and it is diagnostic metadata: an answer that is missing or unknown never blocks a turn or a host.
 */

import { stat } from "node:fs/promises";
import type { TurnPorts } from "./supervision-turn-process.js";

/** The longest the version probe may take before the executable counts as invalid. */
export const CODEX_VERSION_TIMEOUT_MS = 5_000;

const VERSION_TEXT = /^codex-cli (\S+)$/;

export type CodexExecutableDetail = "codex_executable_invalid";

/** A ready probe carries its version only when the binary answered `codex-cli <version>`. It is never a gate. */
export type CodexProbe =
  | { status: "ready"; path: string; version?: string }
  | { status: "unavailable"; detail: CodexExecutableDetail };

export type CodexProbeInput = {
  executable: string;
  ports: TurnPorts;
  cwd: string;
  env: Record<string, string>;
};

/** Validates the resolved native binary before a turn. A file that is not there refuses; nothing else does. */
export async function probeCodexExecutable(
  input: CodexProbeInput
): Promise<CodexProbe> {
  if (!(await isRegularFile(input.executable))) {
    return { status: "unavailable", detail: "codex_executable_invalid" };
  }
  const version = await versionOf(input, input.executable);
  return version === undefined
    ? { status: "ready", path: input.executable }
    : { status: "ready", path: input.executable, version };
}

async function isRegularFile(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

/** Runs `--version` through the spawn port: no shell, a hidden window, and a timeout that kills the probe. */
function versionOf(
  input: CodexProbeInput,
  path: string
): Promise<string | undefined> {
  return new Promise((resolve) => {
    const child = input.ports.spawn(path, ["--version"], {
      cwd: input.cwd,
      env: input.env,
      windowsHide: true,
      shell: false,
      stdio: ["ignore", "pipe", "pipe"]
    });
    let stdout = "";
    const timer = setTimeout(() => {
      child.kill();
      resolve(undefined);
    }, CODEX_VERSION_TIMEOUT_MS);
    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.once("error", () => {
      clearTimeout(timer);
      resolve(undefined);
    });
    child.once("close", (code) => {
      clearTimeout(timer);
      resolve(code === 0 ? versionOfText(stdout) : undefined);
    });
  });
}

/** The version of `codex-cli <version>`, or undefined when the text is any other answer. */
export function versionOfText(text: string): string | undefined {
  return VERSION_TEXT.exec(text.trim())?.[1];
}
