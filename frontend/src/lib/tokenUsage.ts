export function providerTokenUsageLabel(value: unknown) {
  const record = asRecord(value);
  const usage = asRecord(record?.token_usage) ?? record;
  if (!usage) return "";
  const providerUsage = asRecord(usage.provider_usage);
  const providerTotal = positiveNumber(
    firstDefined(usage.provider_total_tokens, usage.total_tokens, providerUsage?.total_tokens)
  );
  const estimatedTotal = positiveNumber(usage.estimated_total_tokens);
  const totalLabel = providerTotal
    ? `Token ${formatInteger(providerTotal)}`
    : estimatedTotal
      ? `估算 Token ${formatInteger(estimatedTotal)}`
      : "";
  const elapsed = positiveNumber(usage.elapsed_seconds);
  return [
    totalLabel,
    elapsed ? `耗时 ${formatDecimal(elapsed)} 秒` : ""
  ].filter(Boolean).join("，");
}

function firstDefined(...values: unknown[]) {
  return values.find((value) => value !== undefined && value !== null && value !== "");
}

function positiveNumber(value: unknown) {
  const number = Number(value ?? 0);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

function formatInteger(value: number) {
  return Math.round(value).toLocaleString("zh-CN");
}

function formatDecimal(value: number) {
  return value >= 10 ? Math.round(value).toLocaleString("zh-CN") : value.toFixed(1);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}
