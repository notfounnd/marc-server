/**
 * The command-line reading of a native Codex process: the session that its resume names, whether it is a headless
 * `exec` run, and the `--remote` URL it names. The command line is split here, and the callers keep only what it says.
 */
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ARGUMENT_PATTERN = /(?:"[^"]*"|'[^']*'|[^\s"'])+/g;

/** Codex options whose value is the next token, so that token is neither a command nor a session. */
const VALUE_OPTIONS: ReadonlySet<string> = new Set([
  "-c",
  "--config",
  "--enable",
  "--disable",
  "--remote",
  "--remote-auth-token-env",
  "-m",
  "--model",
  "-C",
  "--cd",
  "-p",
  "--profile",
  "-s",
  "--sandbox",
  "-a",
  "--ask-for-approval",
  "-i",
  "--image",
  "--local-provider",
  "--add-dir",
  "--color"
]);

/**
 * The session an interactive `resume <UUID>` names, or undefined. Only the first command word counts, so `exec resume`,
 * `queue`, a prompt that quotes the same text, and a `resume` without a UUID are no resume. Quotes group one argument,
 * and an option before the command is skipped with its value when it takes one. The command line is never kept.
 */
export function resumeSessionIdOf(commandLine: string): string | undefined {
  const args = argumentsOf(commandLine).slice(1);
  const command = commandIndexOf(args);
  if (command === undefined) return undefined;
  if (args[command] !== "resume") return undefined;
  const session = args[command + 1];
  if (session === undefined) return undefined;
  return UUID_PATTERN.test(session) ? session : undefined;
}

/**
 * Whether a native command line is a TUI: it has no command word (a TUI opened by hand), or its command word is
 * `resume`. Any other command word is a host-side process, never a TUI: `exec` runs headless, and `app-server` with its
 * `proxy` is the host that serves a remote client. The command word is the first argument that is not an option.
 */
export function isTuiOf(commandLine: string): boolean {
  const args = argumentsOf(commandLine).slice(1);
  const command = commandIndexOf(args);
  return command === undefined || args[command] === "resume";
}

/**
 * The client URL that the `--remote` option of a command line names before its command, or undefined. The value is the
 * next token, or the text after `--remote=`. `--remote-auth-token-env` is another option and names no URL.
 */
export function remoteOf(commandLine: string): string | undefined {
  const args = argumentsOf(commandLine).slice(1);
  const command = commandIndexOf(args) ?? args.length;
  for (let index = 0; index < command; index += 1) {
    if (args[index] === "--remote") return args[index + 1];
    if (args[index].startsWith("--remote=")) {
      return args[index].slice("--remote=".length);
    }
  }
  return undefined;
}

function argumentsOf(commandLine: string): string[] {
  const tokens = commandLine.match(ARGUMENT_PATTERN) ?? [];
  return tokens.map((token) => token.replace(/["']/g, ""));
}

function commandIndexOf(args: string[]): number | undefined {
  let index = 0;
  while (index < args.length) {
    if (!args[index].startsWith("-")) return index;
    index += optionWidthOf(args[index]);
  }
  return undefined;
}

function optionWidthOf(option: string): number {
  if (option.includes("=")) return 1;
  if (VALUE_OPTIONS.has(option)) return 2;
  return 1;
}
