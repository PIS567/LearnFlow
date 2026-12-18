import {
  budgetWeek,
  businessDateSchema,
  dayMinutes,
  type BudgetTemplate,
  type BudgetOverride,
  type BudgetWeek,
} from "@learnflow/schemas";
import type { BusinessDate, WorkspaceId } from "@learnflow/shared-types";
import { StorageError, type ProjectStorage } from "@learnflow/storage";
import { weekday } from "./dates";
import { nextVersion, type Environment } from "./metrics";
import { businessDay } from "./timer";

export function budgetFor(
  date: BusinessDate,
  templates: BudgetTemplate[],
  overrides: BudgetOverride[],
) {
  const override = overrides.find((r) => !r.deletedAt && r.date === date);
  if (override) return override.minutes;
  return (
    templates
      .filter((r) => r.effectiveOn <= date)
      .sort((a, b) => b.effectiveOn.localeCompare(a.effectiveOn))[0]?.minutes[
      weekday(date) - 1
    ] ?? null
  );
}

export class BudgetService {
  constructor(
    private db: ProjectStorage,
    private space: WorkspaceId,
    private env: Environment,
  ) {}
  read(raw: string) {
    const date = businessDateSchema.parse(raw);
    return this.db.transaction(this.space, async (tx) => {
      const templates = await tx.all("budgetTemplates"),
        overrides = await tx.all("budgetOverrides");
      const today = businessDay(this.env.now());
      return {
        current: templates
          .filter((t) => t.effectiveOn <= today)
          .sort((a, b) => b.effectiveOn.localeCompare(a.effectiveOn))[0],
        override: overrides.find((o) => o.date === date),
        minutes: budgetFor(date, templates, overrides),
      };
    });
  }
  saveWeek(raw: BudgetWeek, expected: string | null) {
    const minutes = budgetWeek.parse(raw);
    return this.db.transaction(this.space, async (tx) => {
      const now = this.env.now(),
        effectiveOn = businessDay(now);
      const records = await tx.all("budgetTemplates");
      const previous = records
        .filter((t) => t.effectiveOn <= effectiveOn)
        .sort((a, b) => b.effectiveOn.localeCompare(a.effectiveOn))[0];
      const current =
        previous?.effectiveOn === effectiveOn ? previous : undefined;
      const stamp = previous ? previous.id + ":" + previous.version : null;
      if (stamp !== expected) throw new StorageError("conflict");
      await tx.save("budgetTemplates", {
        id: current?.id ?? this.env.newId(),
        workspaceId: this.space,
        minutes,
        effectiveOn,
        createdAt: current?.createdAt ?? now,
        updatedAt: now,
        deletedAt: null,
        version: nextVersion(current?.version ?? "0"),
      });
    });
  }
  override(
    rawDate: string,
    rawMinutes: number | null,
    expected: string | null,
    clear = false,
  ) {
    const date = businessDateSchema.parse(rawDate),
      minutes = dayMinutes.nullable().parse(rawMinutes);
    return this.db.transaction(this.space, async (tx) => {
      const now = this.env.now();
      const old = (await tx.all("budgetOverrides")).find(
        (r) => r.date === date,
      );
      if ((old?.version ?? null) !== expected)
        throw new StorageError("conflict");
      if (clear && (!old || old.deletedAt)) return;
      await tx.save("budgetOverrides", {
        id: old?.id ?? this.env.newId(),
        workspaceId: this.space,
        date,
        minutes: clear ? old!.minutes : minutes,
        createdAt: old?.createdAt ?? now,
        updatedAt: now,
        deletedAt: clear ? now : null,
        version: nextVersion(old?.version ?? "0"),
      });
    });
  }
}
