import { createRouter, createWebHashHistory } from 'vue-router';
import Landing from './views/Landing.vue';
import Watch from './views/Watch.vue';
import Event from './views/Event.vue';
import Facilities from './views/Facilities.vue';
import Validation from './views/Validation.vue';
import Brief from './views/Brief.vue';
export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', component: Landing },
    { path: '/watch', component: Watch },
    { path: '/event/:id?', component: Event },
    { path: '/facilities', component: Facilities },
    { path: '/validation', component: Validation },
    { path: '/brief', component: Brief },
  ],
  scrollBehavior: () => ({ top: 0 }),
});
