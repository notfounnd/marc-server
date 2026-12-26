/** The longest detail a diagnostic line keeps. Longer text is cut and marked. */
export const DIAGNOSTIC_LIMIT = 500;

/**
 * Raw text of the App Server or of a child process, made safe for a log line: control characters and runs of
 * whitespace fold to one space, and text past the limit is cut with a mark. A diagnostic never carries a raw newline,
 * so one detail stays one readable line.
 */
export function sanitizeDiagnostic(
  text: string,
  limit = DIAGNOSTIC_LIMIT
): string {
  const printable = Array.from(text, (char) =>
    isControl(char) ? " " : char
  ).join("");
  const plain = printable.replace(/\s+/g, " ").trim();
  return plain.length > limit ? `${plain.slice(0, limit)}...` : plain;
}

function isControl(char: string): boolean {
  const code = char.charCodeAt(0);
  return code < 32 || code === 127;
}
