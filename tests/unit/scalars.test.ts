import { expect, test } from "vitest";
import {
  businessDateSchema,
  durationSecondsSchema,
  decimalValueSchema,
  revisionStringSchema,
  decodeProject,
  encodeProject,
  utcInstantSchema,
} from "@learnflow/schemas";
import { project } from "../contracts/project-storage";
test("domain/JSON preserves int64 revisions and fixed-point settings exactly", () => {
  const entity = { ...project, version: 9223372036854775807n };
  const json = JSON.stringify(encodeProject(entity));
  expect(decodeProject(JSON.parse(json))).toEqual(entity);
  expect(revisionStringSchema.safeParse("9223372036854775808").success).toBe(
    false,
  );
});
test("UTC instants, local calendar dates, elapsed seconds and fixed-point input have separate contracts", () => {
  expect(businessDateSchema.safeParse("2025-02-29").success).toBe(false);
  expect(utcInstantSchema.safeParse("2024-02-29T23:59:59").success).toBe(false);
  expect(durationSecondsSchema.parse(0)).toBe(0);
  expect(durationSecondsSchema.safeParse(-1).success).toBe(false);
  expect(durationSecondsSchema.safeParse(1.2).success).toBe(false);
  for (const invalid of [1.1, "1e3", "1.12345", "1000000000000", "Infinity"]) {
    expect(decimalValueSchema.safeParse(invalid).success).toBe(false);
  }
});
