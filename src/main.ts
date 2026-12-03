import { createApp } from 'vue'
import { createPinia } from 'pinia'

import App from './App.vue'
import './assets/main.css'
import { initAnalytics } from './utils/analytics'

createApp(App).use(createPinia()).mount('#app')
initAnalytics()
