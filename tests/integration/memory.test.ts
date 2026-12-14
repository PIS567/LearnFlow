import { taskStorageCases } from "../contracts/task-storage";
import { test } from "vitest";
import { MemoryProjectStorage } from "@learnflow/storage";
import { projectStorageCases } from "../contracts/project-storage";
for (const [name, verify] of Object.entries({
  ...projectStorageCases,
  ...taskStorageCases,
})) {
  test(name, () => verify(new MemoryProjectStorage()));
}
