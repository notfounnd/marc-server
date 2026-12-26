/**
 * The text a Codex approval may show. Values of sensitive keys and bearer tokens are redacted before the
 * text is cut to the panel's limit, so no secret value leaves this module.
 */

import { PERMISSION_SUMMARY_CHARS } from "../core/supervision-permissions.js";

/** Each rule replaces the secret part of a match and keeps the words that name it. The rules run in order. */
const REDACTIONS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\b(Bearer|Basic)\s+\S+/gi, "$1 [redacted]"],
  [
    // The dash must start a word, so the "secret" of "sk-secret-value" is not taken for a flag.
    /((?<=^|\s)--?(?:token|password|passwd|secret|authorization|api[_-]?key)\s+)\S+/gi,
    "$1[redacted]"
  ],
  [
    // The optional opening quote stays in the kept part, so a JSON pair keeps its quotes.
    /((?:token|password|passwd|secret|authorization|api[_-]?key)\w*["']?\s*[=:]\s*["']?)[^\s"',;]+/gi,
    "$1[redacted]"
  ]
];

/** The text of a value: a string as it is, an object as JSON, and anything else as no text. */
export function textOfValue(value: unknown): string | undefined {
  if (typeof value === "string") return value;
  if (typeof value !== "object" || value === null) return undefined;
  return JSON.stringify(value);
}

/** The redacted preview of a value, cut to the panel's limit, or undefined when the value has no text. */
export function redactedPreview(value: unknown): string | undefined {
  const text = textOfValue(value);
  if (text === undefined) return undefined;
  const redacted = REDACTIONS.reduce(
    (current, [pattern, replacement]) => current.replace(pattern, replacement),
    text
  );
  return redacted.slice(0, PERMISSION_SUMMARY_CHARS);
}
