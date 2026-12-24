import { SITE_ORIGIN } from '../shared/analytics';

/**
 * 自分の URL を持つページ（UX-24。ADR 0036）。検索と AI に、題名・説明・本文を1ページずつ渡す。
 * ここにあるページは `/guide` のような道で開き、ビルドのときに本文入りの HTML を作る（scripts/site）。
 * ゲーム・設定の画面はここに入れず、今までどおり `/#/solo/…` で開く。
 */
export interface PublicPage {
  readonly path: string;
  /** 検索結果とタブに出る題名。 */
  readonly title: string;
  /** 検索結果に出る説明。 */
  readonly description: string;
  /** パンくずに出す短い名前。 */
  readonly name: string;
  /** 1つ上のページ（なければホーム）。 */
  readonly parent?: string;
}

export const SITE_NAME = 'Village Log';

export const PUBLIC_PAGES: readonly PublicPage[] = [
  {
    path: '/',
    name: 'ホーム',
    title: 'Village Log｜一人でも集まっても使える人狼ゲームの無料アプリ',
    description:
      'CPU を相手に一人で人狼ゲームの練習と対戦ができる、無料のブラウザアプリです。集まって遊ぶときは、発言や投票を記録して推理を手伝います。会員登録やインストールはいりません。',
  },
  {
    path: '/guide',
    name: '遊び方',
    title: '人狼ゲームのルールと1日の流れ | Village Log',
    description:
      '人狼ゲームのルールを、はじめての人向けに説明します。村人陣営と人狼陣営の勝ち方、議論・投票・夜の行動の流れ、CO や白・黒などの言葉の意味、はじめてのコツが分かります。',
  },
  {
    path: '/guide/solo',
    name: '一人で遊ぶ',
    parent: '/guide',
    title: '一人で人狼を遊ぶ方法（CPU と練習・対戦） | Village Log',
    description:
      'CPU を相手に、一人で人狼ゲームを遊ぶ方法です。人数は5〜12人、難易度は初級・中級・上級から選べます。始め方、話すときのボタン、「練習」と「対戦」の違いを説明します。',
  },
  {
    path: '/guide/real',
    name: 'リアルで使う',
    parent: '/guide',
    title: '対面の人狼で発言と投票を記録する使い方 | Village Log',
    description:
      '友だちと集まって遊ぶ人狼で、発言や投票をスマートフォンに記録し、話の食い違いや推理の目安を見る使い方です。声は端末の中だけで文字にし、保存も送信もしません。',
  },
  {
    path: '/roles',
    name: '役職ガイド',
    title: '人狼の役職一覧と人数ごとの配役 | Village Log',
    description:
      '人狼ゲームの村人・占い師・霊能者・騎士・人狼・狂人の6つの役職について、できること、覚えておくこと、コツを説明します。5〜12人と15人の村の、役職の人数の表もあります。',
  },
  {
    path: '/about',
    name: 'このサイトについて',
    title: 'Village Log とは｜できることとよくある質問',
    description:
      'Village Log は、人狼ゲームを一人でも集まっても楽しめる無料のブラウザアプリです。できること、対応する人数、オフラインで使えるかなどの、よくある質問に答えます。',
  },
  {
    path: '/terms',
    name: 'ご利用について',
    title: 'ご利用について | Village Log',
    description:
      'Village Log を使う前に確かめていただきたいことです。大会やツールを禁止している卓での扱い、記録について、料金、免責事項をまとめています。',
  },
  {
    path: '/privacy',
    name: 'プライバシーポリシー',
    title: 'プライバシーポリシー | Village Log',
    description:
      'Village Log で扱う情報についての説明です。端末の中にだけ保存するもの、音声の扱い、外部へ送るもの、お問い合わせで受け取る情報をまとめています。',
  },
  {
    path: '/external',
    name: '外部送信について',
    title: '外部送信について | Village Log',
    description:
      'Village Log が、お使いの端末から外部へ送る情報の公表です。アクセス解析とお問い合わせの送り先・中身・目的と、アクセス解析の止め方を書いています。',
  },
  {
    path: '/contact',
    name: 'お問い合わせ',
    title: 'お問い合わせ | Village Log',
    description: 'Village Log の不具合のご報告、ご要望、使い方のご質問などを受け付けるページです。',
  },
];

export const publicPage = (path: string): PublicPage | undefined => PUBLIC_PAGES.find((p) => p.path === path);

/** 検索に出してほしい URL（末尾の / はホームだけに付く）。 */
export const pageUrl = (path: string): string => `${SITE_ORIGIN}${path}`;

/** 配るファイルの名前（/guide/solo → guide/solo.html）。 */
export const pageFile = (path: string): string => (path === '/' ? 'index.html' : `${path.slice(1)}.html`);

/** アドレスから画面の道を読む。`#/` で始まる印があれば、そちらを使う（ゲームの画面と、前からのリンク）。 */
export function routeOf(url: { readonly pathname: string; readonly hash: string }): string {
  if (url.hash.startsWith('#/')) return url.hash.slice(1).split('?')[0] ?? '/';
  const path = url.pathname.replace(/(\/index)?\.html$/, '').replace(/\/+$/, '');
  return path || '/';
}

/** 画面の道をアドレスにする。自分の URL を持つページはそのまま、ほかの画面は `/#` の後ろに置く。 */
export const urlOf = (path: string): string => (publicPage(path) ? path : `/#${path}`);
