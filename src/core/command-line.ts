import { isScriptFile, type ScriptFact } from "./client-kind.js";

/**
 * The tokens of a Windows command line: a quoted token without its quotes, or a run of non-space characters. The
 * PowerShell reader splits its command line with the same expression, so both readers agree on the script.
 */
const TOKEN_PATTERN = /"([^"]*)"|(\S+)/g;

/** The tokens of one command line, the executable first. The text is not kept by any caller. */
export function splitCommandLine(commandLine: string): string[] {
  return [...commandLine.matchAll(TOKEN_PATTERN)].map(
    (match) => match[1] ?? match[2] ?? ""
  );
}

/**
 * The script files of a node or bun process: every argument after the executable that is a `.js`, `.mjs` or `.cjs`
 * file. The first such argument is not always the script: `node -r ./hook.js cli.js` runs a hook before the script, so
 * all of them are kept for the classifier. A process with no such argument runs no script file.
 */
export function scriptsOfArguments(args: readonly string[]): ScriptFact {
  return { status: "read", paths: args.filter(isScriptFile) };
}
