import { createRouter, createWebHistory } from "vue-router";
import CategoryLibrary from "./CategoryLibrary.vue";
import ProjectsPage from "./ProjectsPage.vue";
import ProjectDetail from "./ProjectDetail.vue";
import FocusPage from "./FocusPage.vue";
export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: "/", component: CategoryLibrary },
    { path: "/projects", name: "projects", component: ProjectsPage },
    {
      path: "/projects/:id",
      name: "project",
      component: ProjectDetail,
      props: true,
    },
    { path: "/focus", component: FocusPage },
  ],
  scrollBehavior: (_to, _from, saved) => saved ?? { top: 0 },
});
