import { createApp } from 'vue';
import App from './App.vue';
import Projector from './Projector.vue';
import './style.css';
import './design.css';
import './board.css';

createApp(location.hash === '#room' ? Projector : App).mount('#app');
