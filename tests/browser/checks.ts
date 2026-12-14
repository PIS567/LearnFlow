import { taskStorageCases } from "../contracts/task-storage";
import { DexieStorage } from "@learnflow/storage/dexie";
import { ProjectService, seedCategories } from "@learnflow/core";
import { entityIdSchema, utcInstantSchema } from "@learnflow/schemas";
import { projectStorageCases, project } from "../contracts/project-storage";
const env = {
  newId: () => entityIdSchema.parse(crypto.randomUUID()),
  now: () => utcInstantSchema.parse(new Date().toISOString()),
};
const seed: Parameters<DexieStorage["initialize"]>[0] = (tx, identity) =>
  seedCategories(tx, identity.workspaceId, env);
const checks = {
  async projectLifecycle() {
    const name = crypto.randomUUID();
    const db = new DexieStorage(name);
    const projectId = env.newId();
    try {
      const identity = await db.initialize(seed);
      const [category] = await db.transaction(identity.workspaceId, (tx) =>
        tx.categories.list(),
      );
      const service = new ProjectService(db, identity, env.now);
      await service.create(projectId, {
        title: "第一首曲子",
        categoryId: category.id,
        status: "PAUSED",
      });
      await service.archive(projectId, 1n);
    } finally {
      db.close();
    }
    const reopened = new DexieStorage(name);
    try {
      const identity = await reopened.initialize(seed);
      const service = new ProjectService(reopened, identity, env.now);
      const archived = await service.list("ARCHIVED");
      const restored = await service.restore(projectId, 2n);
      const edited = await service.edit(projectId, restored.version, {
        title: "第二首曲子",
      });
      await service.remove(projectId, edited.version, true);
      return {
        found: archived.some((p) => p.id === projectId),
        status: restored.status,
        title: edited.title,
        remaining: (await service.list()).length,
      };
    } finally {
      reopened.close();
    }
  },
  async contract() {
    for (const [name, verify] of Object.entries({
      ...projectStorageCases,
      ...taskStorageCases,
    })) {
      const db = new DexieStorage(crypto.randomUUID());
      try {
        await verify(db);
      } catch (error) {
        throw new Error(name, { cause: error });
      } finally {
        db.close();
      }
    }
  },
  async initialize(name: string) {
    const db = new DexieStorage(name);
    try {
      const identity = await db.initialize(seed);
      const categories = await db.transaction(identity.workspaceId, (tx) =>
        tx.categories.list(),
      );
      return { identity, ids: categories.map((c) => c.id).sort() };
    } finally {
      db.close();
    }
  },
  async failedWriteThenRetry() {
    const name = crypto.randomUUID();
    const db = new DexieStorage(name);
    const { workspaceId } = await db.initialize(seed);
    const row = { ...project, workspaceId };
    const second = { ...row, id: env.newId() };
    const put = IDBObjectStore.prototype.put;
    let writes = 0;
    IDBObjectStore.prototype.put = function (...args: Parameters<typeof put>) {
      if (this.name === "projects" && ++writes === 2)
        throw new DOMException("Simulated quota failure", "QuotaExceededError");
      return put.apply(this, args);
    };
    let failure = "";
    try {
      await db.transaction(workspaceId, async (tx) => {
        await tx.projects.put(row, null);
        await tx.projects.put(second, null);
      });
    } catch (err) {
      failure = (err as Error).name;
    } finally {
      IDBObjectStore.prototype.put = put;
    }
    const beforeRetry = await db.transaction(workspaceId, (tx) =>
      tx.projects.list(),
    );
    await db.transaction(workspaceId, (tx) => tx.projects.put(row, null));
    db.close();
    const reopened = new DexieStorage(name);
    try {
      const stored = await reopened.transaction(workspaceId, (tx) =>
        tx.projects.get(row.id),
      );
      return { failure, beforeRetry: beforeRetry.length, title: stored?.title };
    } finally {
      reopened.close();
    }
  },
  async failedBootstrap() {
    const name = crypto.randomUUID(),
      db = new DexieStorage(name);
    let first;
    try {
      await db.initialize(async (tx, identity) => {
        first = identity.workspaceId;
        await seed(tx, identity);
        throw new Error("abort init");
      });
    } catch (err) {
      if ((err as Error).message !== "abort init") throw err;
    }
    const next = await db.initialize(seed);
    db.close();
    return Boolean(first && first !== next.workspaceId);
  },
};
declare global {
  interface Window {
    storageChecks: typeof checks;
  }
}
window.storageChecks = checks;
