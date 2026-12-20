// expect: no-restricted-properties, no-restricted-syntax
export const r = (): number => Math.random() + Date.now() + new Date().getTime();
