import '../ui/global.css';
import { render } from 'preact';
import { Showcase } from '@ui/showcase/Showcase';

/** 部品の見本ページ（UI-01。tests/e2e/components.spec.ts が読む）。本番には含めない。 */
render(<Showcase />, document.getElementById('app')!);
