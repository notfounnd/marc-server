/** The raw option values of `marc wait`, as the argument parser reads them. */
export type WaitValues = Record<string, string | boolean>;

export function textOption(
  values: WaitValues,
  key: string
): string | undefined {
  const value = values[key];
  if (value === true) throw new Error(`--${key} needs a value.`);
  return typeof value === "string" ? value : undefined;
}

export function requiredOption(values: WaitValues, key: string): string {
  const value = textOption(values, key);
  if (!value) throw new Error(`--${key} is required.`);
  return value;
}

export function integerOption(
  values: WaitValues,
  key: string,
  fallback: number,
  min: number,
  max: number
): number {
  const raw = textOption(values, key);
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`--${key} must be an integer from ${min} to ${max}.`);
  }
  return value;
}
