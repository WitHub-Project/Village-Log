import { ROLE_ENTRIES, VILLAGES, type RoleEntry } from '@app/guide';
import { roleInitial } from '../components/square';
import { GuidePage } from './GuidePage';
import g from './guide.module.css';
import s from './screens.module.css';

const idOf = (e: RoleEntry) => `role-${e.role}`;

/** 役職ガイド（UX-21。ADR 0032）。この村に出てくる6つの役職の、できること・覚えておくこと・コツ。 */
export function Roles() {
  const jump = (e: RoleEntry) => {
    const card = document.getElementById(idOf(e));
    card?.scrollIntoView({ block: 'start' });
    card?.focus({ preventScroll: true });
  };
  return (
    <GuidePage title="役職ガイド" tab="roles">
      <p class={g['lead']}>
        役職は6つです。村人・占い師・霊能者・騎士は<b>村人陣営</b>、人狼・狂人は<b>人狼陣営</b>
        で、同じ陣営の全員が一緒に勝ちます。
      </p>
      <ul class={g['jump']} aria-label="役職を選ぶ">
        {ROLE_ENTRIES.map((e) => (
          <li key={e.role}>
            <button type="button" onClick={() => jump(e)}>
              <span class={g['badge']} data-role={e.role} aria-hidden="true">
                {roleInitial(e.label)}
              </span>
              {e.label}
            </button>
          </li>
        ))}
      </ul>
      {ROLE_ENTRIES.map((e) => (
        <section
          key={e.role}
          id={idOf(e)}
          class={g['role']}
          aria-labelledby={`${idOf(e)}-name`}
          tabIndex={-1}
        >
          <div class={g['roleHead']}>
            <span class={g['badge']} data-role={e.role} data-size="large" aria-hidden="true">
              {roleInitial(e.label)}
            </span>
            <div>
              <h2 id={`${idOf(e)}-name`}>{e.label}</h2>
              <p>{e.team}</p>
            </div>
          </div>
          <p class={g['summary']}>{e.summary}</p>
          <h3>できること</h3>
          <p>{e.can}</p>
          <h3>覚えておくこと</h3>
          <ul>
            {e.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
          <h3>はじめてのコツ</h3>
          <p>{e.tip}</p>
        </section>
      ))}
      <section class={g['role']} aria-labelledby="role-counts">
        <h2 id="role-counts">人数ごとの役職</h2>
        <p>設定で人数を選ぶと、役職はこの組み合わせになります。手動で変えることもできます。</p>
        <table class={g['counts']}>
          <thead>
            <tr>
              <th scope="col">人数</th>
              {ROLE_ENTRIES.map((e) => (
                <th key={e.role} scope="col">
                  <span class={g['badge']} data-role={e.role} aria-hidden="true">
                    {roleInitial(e.label)}
                  </span>
                  <span class={s['visuallyHidden']}>{e.label}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {VILLAGES.map((v) => (
              <tr key={v.players}>
                <th scope="row">{v.players}人</th>
                {ROLE_ENTRIES.map((e) => (
                  <td key={e.role} data-none={v.roles[e.role] === 0 ? 'true' : undefined}>
                    {v.roles[e.role]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <p class={s['help']}>15人の村は「リアルで使う」だけで選べます。</p>
      </section>
    </GuidePage>
  );
}
