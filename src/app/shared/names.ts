/**
 * 文の中での呼び方（UX-16）。名前を書かなかった席は番号だけの名前なので、「3さん」ではなく「3番さん」と読めるようにする。
 * 席・一覧・ログには番号のまま出す。
 */
export const calledName = (name: string): string => (/^[0-9]+$/.test(name) ? `${name}番` : name);
