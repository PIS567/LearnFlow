import { CategoryService, seedCategories } from "@learnflow/core";
import { entityIdSchema, utcInstantSchema } from "@learnflow/schemas";
import { DexieStorage } from "@learnflow/storage/dexie";
export const newId = () => entityIdSchema.parse(crypto.randomUUID());
const environment = {
  newId,
  now: () => utcInstantSchema.parse(new Date().toISOString()),
};
const storage = new DexieStorage();
export async function openCategories() {
  const identity = await storage.initialize((tx, local) =>
    seedCategories(tx, local.workspaceId, environment),
  );
  return new CategoryService(storage, identity.workspaceId, environment);
}
