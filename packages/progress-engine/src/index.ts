// All calculations use units of 1/10000, including negative legacy facts.
const scale = 10000n;
function scaled(value: string) {
  const [whole, fraction = ""] = value.replace(/^-/, "").split(".");
  return (
    (value.startsWith("-") ? -1n : 1n) *
    (BigInt(whole) * scale + BigInt(fraction.padEnd(4, "0")))
  );
}
function round(n: bigint, d: bigint): bigint {
  return n < 0n ? -round(-n, d) : (n + d / 2n) / d;
}
function display(n: bigint) {
  const positive = n < 0n ? -n : n;
  return (
    (n < 0n ? "-" : "") +
    String(positive / scale) +
    ("." + String(positive % scale).padStart(4, "0"))
      .replace(/0+$/, "")
      .replace(/\.$/, "")
  );
}
type Sample = {
  id: string;
  occurredAt: string;
  value: string;
  deletedAt: string | null;
};
export function aggregate(
  metric: {
    aggregation: "SUM" | "AVERAGE" | "LATEST" | "MIN" | "MAX";
    targetValue: string | null;
  },
  samples: Sample[],
) {
  const live = [
    ...new Map(
      samples.filter((s) => !s.deletedAt).map((s) => [s.id, s]),
    ).values(),
  ].sort((a, b) =>
    a.occurredAt === b.occurredAt
      ? a.id < b.id
        ? -1
        : 1
      : a.occurredAt < b.occurredAt
        ? -1
        : 1,
  );
  if (!live.length) return { actual: null, percent: null, reached: false };
  const op = metric.aggregation;
  const sum = live
    .map((s) => scaled(s.value))
    .reduce((a, v) =>
      op === "LATEST"
        ? v
        : op === "MAX"
          ? v > a
            ? v
            : a
          : op === "MIN"
            ? v < a
              ? v
              : a
            : a + v,
    );
  const count = op === "AVERAGE" ? BigInt(live.length) : 1n;
  const goal = metric.targetValue ? scaled(metric.targetValue) * count : 0n;
  return {
    actual: display(round(sum, count)),
    percent: goal > 0n ? Number(round(sum * 100n, goal)) : null,
    reached: goal > 0n && sum >= goal,
  };
}

export function goalRatio(actual: string | null, target: string | null) {
  if (actual === null || target === null || scaled(target) <= 0n) return null;
  return Number(round(scaled(actual) * 10000n, scaled(target))) / 100;
}

export function sumGoalValues(values: string[]) {
  return values.length
    ? display(values.reduce((sum, value) => sum + scaled(value), 0n))
    : null;
}

export function goalWeightedPercent(
  shares: { percent: number; weight: number }[],
) {
  const total = shares.reduce((sum, share) => sum + share.weight, 0);
  const earned = shares.reduce(
    (sum, share) =>
      sum +
      Math.round(Math.min(100, Math.max(0, share.percent)) * 100) *
        share.weight,
    0,
  );
  return Math.round(earned / total) / 100;
}
