import { describe, expect, it } from 'vitest';

describe('ブラウザの環境', () => {
  it('Web Crypto の SHA-256 が使える', async () => {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('abc'));
    const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
    expect(hex).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('IndexedDB が使える', () => {
    expect(typeof indexedDB.open).toBe('function');
  });
});
