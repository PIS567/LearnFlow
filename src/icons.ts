import {
  BookOpen,
  ClipboardList,
  CodeXml,
  GraduationCap,
  Languages,
  Microscope,
  Shapes,
  Wrench,
} from "@lucide/vue";
import type { Component } from "vue";
import type { CategoryId } from "./types";

export const CATEGORY_ICONS: Record<CategoryId, Component> = {
  reading: BookOpen,
  course: GraduationCap,
  exam: ClipboardList,
  language: Languages,
  programming: CodeXml,
  skill: Wrench,
  academic: Microscope,
  other: Shapes,
};
