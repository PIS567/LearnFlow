import { createRouter, createWebHistory } from "vue-router";
import HomePage from "./HomePage.vue";
import ProjectsPage from "./ProjectsPage.vue";
import Timeline from "./Timeline.vue";
const GoalsPage = () => import("./GoalsPage.vue");
export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: "/", component: HomePage },
    { path: "/goals", component: GoalsPage },
    { path: "/goals/:id", name: "goal", component: GoalsPage },
    { path: "/recurring", component: () => import("./RecurringPage.vue") },
    { path: "/calendar", component: () => import("./CalendarPage.vue") },
    { path: "/analysis", component: () => import("./AnalysisPage.vue") },
    { path: "/reviews", component: () => import("./ReviewsPage.vue") },
    { path: "/categories", component: () => import("./CategoryLibrary.vue") },
    { path: "/projects", name: "projects", component: ProjectsPage },
    { path: "/route-import", component: () => import("./RouteImportPage.vue") },
    {
      path: "/projects/:id",
      name: "project",
      component: () => import("./ProjectDetail.vue"),
      props: true,
    },
    { path: "/records", component: Timeline },
    { path: "/focus", component: () => import("./FocusPage.vue") },
  ],
  scrollBehavior: (_to, _from, saved) => saved ?? { top: 0 },
});
