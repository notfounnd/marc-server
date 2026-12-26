import {
  readCount,
  readRecord,
  type CodexUsage,
  type TokenTotals
} from "./codex-app-server-types.js";

/**
 * Maps the App Server's tokenUsage to input, cached input and output. cachedInputTokens is a subset of
 * inputTokens and reasoningOutputTokens is a subset of outputTokens, so neither is added to the other.
 * totalTokens is not read.
 */
export function usageFromNotification(
  tokenUsage: unknown
): CodexUsage | undefined {
  const record = readRecord(tokenUsage);
  const total = totalsOf(record?.total);
  const last = totalsOf(record?.last);
  if (total === undefined || last === undefined) return undefined;
  return { total, last };
}

function totalsOf(breakdown: unknown): TokenTotals | undefined {
  const record = readRecord(breakdown);
  const input = readCount(record?.inputTokens);
  const cachedInput = readCount(record?.cachedInputTokens);
  const output = readCount(record?.outputTokens);
  if (input === undefined || cachedInput === undefined) return undefined;
  if (output === undefined) return undefined;
  return { input, cachedInput, output };
}

/**
 * The tokens one turn used, from two running totals of the thread. A missing total or baseline, or a
 * counter that went down, gives undefined: unknown, never zero. Dollars are not part of this.
 */
export function tokenDeltaOf(
  previousTotal: TokenTotals | undefined,
  currentTotal: TokenTotals | undefined
): TokenTotals | undefined {
  if (previousTotal === undefined || currentTotal === undefined) {
    return undefined;
  }
  const delta: TokenTotals = {
    input: currentTotal.input - previousTotal.input,
    cachedInput: currentTotal.cachedInput - previousTotal.cachedInput,
    output: currentTotal.output - previousTotal.output
  };
  if (delta.input < 0 || delta.cachedInput < 0 || delta.output < 0) {
    return undefined;
  }
  return delta;
}
