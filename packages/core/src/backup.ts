import {
  decodeCategory,
  backupFormat,
  backupTables,
  BackupError,
  validateBackup,
  type Backup,
} from "@learnflow/schemas";
import type { BackupStorage } from "@learnflow/storage";
import type { WorkspaceId, UtcInstant } from "@learnflow/shared-types";
import { matchesPreset, nameKey, presetCount } from "./categories";

function checkTemplates(data: Backup["data"]) {
  const system = data.categories.filter((c) => c.isSystem);
  if (
    system.length !== presetCount ||
    system.some((c) => c.deletedAt || !matchesPreset(decodeCategory(c)))
  )
    throw new BackupError("categories：内置类别不完整或已损坏。");
  const names = new Set<string>();
  for (const [index, c] of data.categories.entries()) {
    if (c.deletedAt) continue;
    const key = nameKey(c.name);
    if (names.has(key))
      throw new BackupError("categories." + index + ".name：类别名称重复。");
    names.add(key);
  }
}

export class BackupService {
  constructor(
    private readonly storage: BackupStorage,
    private readonly workspaceId: WorkspaceId,
    private readonly now: () => UtcInstant,
  ) {}
  private normalize(data: Backup["data"]) {
    const counts = Object.fromEntries(
      backupTables.map((k) => [k, data[k].length]),
    );
    const backup = validateBackup({
      formatVersion: backupFormat,
      exportedAt: this.now(),
      workspaceId: this.workspaceId,
      counts,
      data,
    });
    checkTemplates(backup.data);
    return backup;
  }
  async exportJson() {
    return JSON.stringify(
      this.normalize(await this.storage.snapshot(this.workspaceId)),
    );
  }
  async preview(text: string) {
    let input: unknown;
    try {
      input = JSON.parse(text);
    } catch {
      throw new BackupError("JSON 无法读取，请检查文件是否完整。");
    }
    const { data, counts, exportedAt } = validateBackup(input);
    checkTemplates(data);
    for (const key of backupTables) {
      for (const row of data[key]) row.workspaceId = this.workspaceId;
      data[key].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    }
    const expected = JSON.stringify(data);
    const inspect = (current: Backup["data"]) => {
      const local = this.normalize(current).data;
      if (JSON.stringify(local) === expected) return "duplicate";
      if (
        backupTables.some((key) =>
          key === "categories"
            ? local.categories.some((c) => !c.isSystem)
            : local[key].length > 0,
        )
      )
        throw new BackupError(
          "目标空间已有数据，无法覆盖。请使用空白浏览器配置恢复。",
        );
      return "empty";
    };
    const before = await this.storage.snapshot(this.workspaceId);
    const duplicate = inspect(before) === "duplicate";
    return {
      counts,
      exportedAt,
      target: this.workspaceId,
      duplicate,
      confirm: async () => {
        await this.storage.restore(this.workspaceId, (current) => {
          if (inspect(current) === "duplicate") return;
          if (JSON.stringify(before) !== JSON.stringify(current))
            throw new BackupError("目标已改变，请重新预览。");
          return data;
        });
      },
    };
  }
}
