import './ui/global.css';
import { render } from 'preact';
import { registerServiceWorker } from '@app/shared/pwa';
import { App } from '@ui/App';

const root = document.getElementById('app');
if (root) render(<App />, root);

// 本番だけ Service Worker を登録する（REL-02）
if (import.meta.env.PROD) void registerServiceWorker().catch(() => undefined);
