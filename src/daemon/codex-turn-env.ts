/**
 * The environment of a Codex App Server. It keeps what the user's own Codex configuration needs to load
 * (HOME, USERPROFILE, CODEX_HOME and APPDATA among them), drops every CLAUDE* variable and the daemon token,
 * and names the supervised run, as the headless launch does. Any managed-install variable the daemon inherited
 * is dropped too: the managed context is the one the resolver found for this install, and nothing else.
 */

import { isStrippedVariable } from "../core/agent-launch.js";
import { isManagedVariable } from "../core/codex-package-layout.js";

export function codexTurnEnv(
  base: Record<string, string | undefined>,
  runId: string | undefined,
  platform: NodeJS.Platform,
  packageEnv: Readonly<Record<string, string>> = {}
): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(base)) {
    if (value === undefined) continue;
    if (isStrippedVariable(name, platform)) continue;
    if (isManagedVariable(name)) continue;
    env[name] = value;
  }
  Object.assign(env, packageEnv);
  if (runId !== undefined) env.MARC_SUPERVISOR_RUN_ID = runId;
  return env;
}
