import {
  BookOpen,
  Languages,
  ClipboardList,
  GraduationCap,
  CodeXml,
  Wrench,
  Microscope,
  Music,
  Shapes,
} from "@lucide/vue";
import type { CategoryIcon } from "@learnflow/shared-types";
export const icons = {
  book: [BookOpen, "书本"],
  languages: [Languages, "语言"],
  exam: [ClipboardList, "清单"],
  course: [GraduationCap, "课程"],
  code: [CodeXml, "代码"],
  tools: [Wrench, "工具"],
  research: [Microscope, "研究"],
  music: [Music, "音乐"],
  shapes: [Shapes, "几何"],
} as const satisfies Record<CategoryIcon, readonly [unknown, string]>;
