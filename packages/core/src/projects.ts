import {
  editableStatusSchema,
  projectInputSchema,
  projectPatchSchema,
} from "@learnflow/schemas";
import type { ProjectInput, ProjectPatch } from "@learnflow/schemas";
import type {
  EntityId,
  LearningProject,
  PersonalWorkspace,
  UtcInstant,
} from "@learnflow/shared-types";
import {
  StorageError,
  type ProjectStorage,
  type ProjectTransaction,
} from "@learnflow/storage";
import { snapshotTemplate } from "./categories";

type Status = LearningProject["status"];
type OpenStatus = Exclude<Status, "ARCHIVED">;
export class ProjectError extends Error {
  constructor(
    readonly code:
      | "missing-project"
      | "missing-category"
      | "archived"
      | "not-archived"
      | "restore-status-required",
    readonly field?: "categoryId" | "status",
  ) {
    super(code);
  }
}
async function requireCategory(tx: ProjectTransaction, id: EntityId) {
  const category = await tx.categories.get(id);
  if (!category) throw new ProjectError("missing-category", "categoryId");
  return category;
}

export class ProjectService {
  constructor(
    private readonly storage: ProjectStorage,
    private readonly identity: PersonalWorkspace,
    private readonly now: () => UtcInstant,
  ) {}

  async create(id: EntityId, input: ProjectInput) {
    return this.storage.transaction(this.identity.workspaceId, (tx) =>
      this.createIn(tx, id, input),
    );
  }

  async createIn(tx: ProjectTransaction, id: EntityId, input: ProjectInput) {
    const { attributes, ...fields } = projectInputSchema.parse(input);
    const { workspaceId, userId } = this.identity;
    const category = await requireCategory(tx, fields.categoryId);
    const time = this.now();
    const project: LearningProject = {
      ...fields,
      id,
      workspaceId,
      createdBy: userId,
      version: 1n,
      createdAt: time,
      updatedAt: time,
      deletedAt: null,
      settings: {
        attributesV1: attributes,
        template: snapshotTemplate(category),
      },
    };
    await tx.projects.put(project, null);
    return project;
  }
  get(id: EntityId) {
    return this.storage.transaction(this.identity.workspaceId, (tx) =>
      tx.projects.get(id),
    );
  }
  list(status?: Status | "all") {
    return this.storage.transaction(this.identity.workspaceId, async (tx) =>
      (await tx.projects.list())
        .filter(
          (p) =>
            status === "all" ||
            (status ? p.status === status : p.status !== "ARCHIVED"),
        )
        .sort(
          (a, b) =>
            b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id),
        ),
    );
  }
  // Resolve the parent in the same transaction as its project-scoped detail query.
  readContents<T>(
    id: EntityId,
    read: (project: LearningProject, tx: ProjectTransaction) => Promise<T> | T,
  ) {
    return this.storage.transaction(this.identity.workspaceId, async (tx) => {
      const project = await tx.projects.get(id);
      return project ? read(project, tx) : undefined;
    });
  }
  private change(
    id: EntityId,
    expected: bigint,
    apply: (
      current: LearningProject,
      tx: ProjectTransaction,
    ) => Promise<LearningProject> | LearningProject,
  ) {
    return this.storage.transaction(this.identity.workspaceId, async (tx) => {
      const current = await tx.projects.get(id);
      if (!current) throw new ProjectError("missing-project");
      if (current.version !== expected) throw new StorageError("conflict");
      const changed = await apply(current, tx);
      const next = {
        ...changed,
        version: expected + 1n,
        updatedAt: this.now(),
      };
      await tx.projects.put(next, expected);
      return next;
    });
  }
  async edit(id: EntityId, expected: bigint, input: ProjectPatch) {
    const patch = projectPatchSchema.parse(input);
    return this.change(id, expected, async (current, tx) => {
      if (current.status === "ARCHIVED") throw new ProjectError("archived");
      const {
        title,
        categoryId,
        description,
        goal,
        status,
        priority,
        startDate,
        targetDate,
        tags,
      } = current;
      const fields = projectInputSchema.parse({
        title,
        categoryId,
        description,
        goal,
        status,
        priority,
        startDate,
        targetDate,
        tags,
        ...Object.fromEntries(
          Object.entries(patch).filter(([, v]) => v !== undefined),
        ),
      });
      if (fields.categoryId !== categoryId)
        await requireCategory(tx, fields.categoryId);
      const { attributes, ...values } = fields;
      const settings =
        patch.attributes === undefined
          ? current.settings
          : { ...current.settings, attributesV1: attributes };
      return { ...current, ...values, settings };
    });
  }
  archive(id: EntityId, expected: bigint) {
    return this.change(id, expected, (current) => {
      if (current.status === "ARCHIVED") throw new ProjectError("archived");
      return {
        ...current,
        status: "ARCHIVED",
        settings: { ...current.settings, statusBeforeArchive: current.status },
      };
    });
  }
  restore(id: EntityId, expected: bigint, legacyStatus?: OpenStatus) {
    return this.change(id, expected, (current) => {
      if (current.status !== "ARCHIVED") throw new ProjectError("not-archived");
      const { statusBeforeArchive, ...settings } = current.settings;
      const stored = editableStatusSchema.safeParse(statusBeforeArchive);
      const target = stored.success
        ? stored
        : editableStatusSchema.safeParse(legacyStatus);
      if (!target.success)
        throw new ProjectError("restore-status-required", "status");
      return { ...current, status: target.data, settings };
    });
  }
  async remove(id: EntityId, expected: bigint, confirmed: boolean) {
    if (confirmed !== true) return "cancelled" as const;
    return this.storage.transaction(this.identity.workspaceId, async (tx) => {
      const current = await tx.projects.get(id);
      if (!current) return "absent" as const;
      const time = this.now();
      await tx.projects.put(
        {
          ...current,
          updatedAt: time,
          deletedAt: time,
          version: expected + 1n,
        },
        expected,
      );
      return "deleted" as const;
    });
  }
}
