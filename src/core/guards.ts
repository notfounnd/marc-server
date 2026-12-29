export type MessageGuardRule = "empty" | "chars" | "lines" | "long_lines";

/**
 * A refusal names its rule and its reason, and the observed value and limit when the rule measures
 * one. `threshold` is the length a line must exceed to count as long.
 */
export type MessageRefusal = {
  ok: false;
  rule: MessageGuardRule;
  reason: string;
  value?: number;
  limit?: number;
  threshold?: number;
};

export type MessageGuardResult = { ok: true } | MessageRefusal;

export const MAX_MESSAGE_CHARS = 2400;
export const MAX_MESSAGE_LINES = 30;
export const MAX_LONG_LINES = 6;
export const LONG_LINE_CHARS = 180;

export const MESSAGE_STYLE_GUIDE = [
  "Keep messages useful, readable, and complete.",
  "Use bullets or short labeled sections when a message has multiple points.",
  "Do not remove important context just to make a message shorter.",
  "Avoid dense paragraphs; split scope, decisions, validation, risks, and next steps when relevant.",
  "Use artifact metadata for long plans, logs, reviews, or detailed analysis.",
  "Mention what changed, what matters, validation performed, and any blocker."
];

/**
 * The message rules, checked in a fixed order: empty, characters, lines, long lines. The observed
 * value is the trimmed length or count the rule measured. Pure: the composer shows the same reasons.
 */
export function validateMessageBody(body: string): MessageGuardResult {
  const trimmed = body.trim();
  if (!trimmed) {
    return { ok: false, rule: "empty", reason: "Message body is empty." };
  }
  // Each refusal below is typed as MessageRefusal: the rule is always set, so no caller needs a fallback.

  const lines = trimmed.split(/\r?\n/);
  const longLines = lines.filter((line) => line.length > LONG_LINE_CHARS);

  if (trimmed.length > MAX_MESSAGE_CHARS) {
    return refusal(
      "chars",
      `Message is too long (${trimmed.length} chars). Keep it under ${MAX_MESSAGE_CHARS} chars or attach an artifact.`,
      trimmed.length,
      MAX_MESSAGE_CHARS
    );
  }

  if (lines.length > MAX_MESSAGE_LINES) {
    return refusal(
      "lines",
      `Message has too many lines (${lines.length}). Keep it under ${MAX_MESSAGE_LINES} lines or attach an artifact.`,
      lines.length,
      MAX_MESSAGE_LINES
    );
  }

  if (longLines.length > MAX_LONG_LINES) {
    return {
      ...refusal(
        "long_lines",
        `Message has ${longLines.length} lines over ${LONG_LINE_CHARS} chars; the limit is ${MAX_LONG_LINES}. Split them into shorter sentences or attach an artifact.`,
        longLines.length,
        MAX_LONG_LINES
      ),
      threshold: LONG_LINE_CHARS
    };
  }

  return { ok: true };
}

function refusal(
  rule: MessageGuardRule,
  reason: string,
  value: number,
  limit: number
): MessageRefusal {
  return { ok: false, rule, reason, value, limit };
}
