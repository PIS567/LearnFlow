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
