import { createRouter, createWebHistory } from "vue-router";
import HomePage from "./HomePage.vue";
import CategoryLibrary from "./CategoryLibrary.vue";
import ProjectsPage from "./ProjectsPage.vue";
import ProjectDetail from "./ProjectDetail.vue";
import Timeline from "./Timeline.vue";
import FocusPage from "./FocusPage.vue";
export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: "/", component: HomePage },
    { path: "/categories", component: CategoryLibrary },
    { path: "/projects", name: "projects", component: ProjectsPage },
    {
      path: "/projects/:id",
      name: "project",
      component: ProjectDetail,
      props: true,
    },
    { path: "/records", component: Timeline },
    { path: "/focus", component: FocusPage },
  ],
  scrollBehavior: (_to, _from, saved) => saved ?? { top: 0 },
});
