import './ui/global.css';
import { render } from 'preact';
import { appUpdates, cleanAddress } from '@app/shared/pwa';
import { prepareSpeech } from '@app/shared/tts';
import { App } from '@ui/App';

cleanAddress();
const root = document.getElementById('app');
// ビルドで入れた本文（検索と AI、読み込み中のため。UX-24）を、アプリの画面に取り替える
if (root) {
  root.replaceChildren();
  render(<App />, root);
}
prepareSpeech();

// 本番だけ Service Worker を登録する（REL-02）
void appUpdates.start().catch(() => undefined);
