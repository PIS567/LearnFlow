import { createRouter, createWebHistory } from "vue-router";
import FocusView from "./views/FocusView.vue";
import HomeView from "./views/HomeView.vue";
import ProjectDetailView from "./views/ProjectDetailView.vue";
import ProjectsView from "./views/ProjectsView.vue";

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: "/", name: "home", component: HomeView },
    { path: "/projects", name: "projects", component: ProjectsView },
    {
      path: "/projects/:id",
      name: "project",
      component: ProjectDetailView,
      props: true,
    },
    { path: "/focus", name: "focus", component: FocusView },
  ],
  scrollBehavior: (_to, _from, saved) => saved ?? { top: 0 },
});
