import { parseRoutePlan, type Batch } from "@learnflow/schemas";
import type { EntityId, PersonalWorkspace } from "@learnflow/shared-types";
import {
  StorageError,
  type ProjectStorage,
  type ProjectTransaction,
} from "@learnflow/storage";
import { MetricService, configuration, type Environment } from "./metrics";
import { ProjectService } from "./projects";
import { TaskService } from "./tasks";
const prefix = "learning-plan-v1\n";
async function priorImports(tx: ProjectTransaction) {
  return (await tx.all("batches"))
    .filter((b) => b.request.startsWith(prefix))
    .map((b) => ({
      ...b,
      receipt: JSON.parse(b.request.slice(prefix.length)) as {
        source: string;
        final: string;
        original: string;
        categoryId: string;
      },
    }));
}
export class RouteImportService {
  constructor(
    private db: ProjectStorage,
    private identity: PersonalWorkspace,
    private env: Environment,
  ) {}
  preview(original: string, edited = original) {
    const source = JSON.stringify(parseRoutePlan(original)),
      plan = parseRoutePlan(edited),
      final = JSON.stringify(plan);
    return this.db.transaction(this.identity.workspaceId, async (tx) => {
      const prior = (await priorImports(tx)).find(
        (r) => r.receipt.source === source || r.receipt.final === final,
      );
      return {
        plan,
        duplicateId: prior?.projectId,
        existing: prior ? !!(await tx.projects.get(prior.projectId)) : false,
      };
    });
  }
  confirm(
    id: EntityId,
    categoryId: EntityId,
    original: string,
    edited: string,
  ) {
    const source = JSON.stringify(parseRoutePlan(original)),
      plan = parseRoutePlan(edited),
      final = JSON.stringify(plan);
    const space = this.identity.workspaceId;
    return this.db.transaction(space, async (tx) => {
      const imports = await priorImports(tx);
      const same = imports.find((r) => r.id === id);
      if (same) {
        if (
          same.receipt.source !== source ||
          same.receipt.final !== final ||
          same.receipt.categoryId !== categoryId
        )
          throw new StorageError("conflict");
        const existing = await tx.projects.get(same.projectId);
        if (!existing) throw Error("该路线此前已导入，关联项目已删除");
        return existing;
      }
      if (
        imports.some(
          (r) => r.receipt.source === source || r.receipt.final === final,
        )
      )
        throw Error("该路线此前已导入");
      const projects = new ProjectService(this.db, this.identity, this.env.now);
      const metrics = new MetricService(this.db, space, this.env);
      const tasks = new TaskService(this.db, space, this.env);
      const project = await projects.createIn(tx, this.env.newId(), {
        ...plan.project,
        categoryId,
      });
      const ids = new Map(plan.tasks.map((t) => [t.key, this.env.newId()]));
      const batch: Batch = {
        type: "batch",
        id: this.env.newId(),
        create: plan.tasks.map((t) => ({
          id: ids.get(t.key)!,
          parentId: t.parent ? ids.get(t.parent)! : null,
          fields: {
            title: t.title,
            nodeType: t.kind,
            estimatedMinutes: t.minutes,
            description: t.description,
            dueAt: t.dueAt,
          },
        })),
        link: plan.dependencies.map((d) => ({
          id: this.env.newId(),
          nodeId: ids.get(d.task)!,
          prerequisiteNodeId: ids.get(d.requires)!,
        })),
      };
      await tasks.applyIn(
        tx,
        {
          projectId: project.id,
          projectVersion: project.version,
          versions: [],
        },
        batch,
      );
      for (const fields of plan.metrics) {
        const state = await configuration(tx, project.id);
        await metrics.applyIn(tx, project.id, state.stamp, {
          type: "save",
          id: this.env.newId(),
          fields,
        });
      }
      const now = this.env.now();
      await tx.save("batches", {
        id,
        workspaceId: space,
        projectId: project.id,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
        version: "1",
        request:
          prefix + JSON.stringify({ source, final, original, categoryId }),
      });
      return project;
    });
  }
}
