import './ui/global.css';
import { render } from 'preact';
import { registerServiceWorker } from '@app/shared/pwa';
import { prepareSpeech } from '@app/shared/tts';
import { App } from '@ui/App';

const root = document.getElementById('app');
if (root) render(<App />, root);
prepareSpeech();

// 本番だけ Service Worker を登録する（REL-02）
if (import.meta.env.PROD) void registerServiceWorker().catch(() => undefined);
