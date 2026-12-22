import { useEffect, useState } from 'preact/hooks';
import { useLocation, useParams } from 'wouter-preact';
import { loadBoard, saveBoardMemo, type LoadedBoard, type VoteRound } from '@app/board/board';
import { Card, ScreenSwitch, Tag } from '../components';
import { useSwipe } from '../components/swipe';
import { Page } from './Page';
import s from './screens.module.css';

const SEVERITY = { definite: '確定', caution: '注意', info: '参考' } as Record<string, string>;

const UNDECIDED = { runoff: '同数のため決選投票へ', noExecution: '同数のため処刑なし' } as const;

/** 1回の投票の結果。入れられた人ごとに、票数と入れた人を並べる（UX-14）。 */
function Votes({ round }: { readonly round: VoteRound }) {
  const title = `${round.day}日目の${round.runoff ? '決選投票' : '投票'}`;
  return (
    <div class={s['voteRound']}>
      <h3>{title}</h3>
      <ul aria-label={title}>
        {round.targets.map((t) => (
          <li key={t.name}>
            <span class={s['voteTarget']}>
              <span class={s['name']}>{t.name}</span> <strong>{t.count}票</strong>{' '}
              {t.executed && <Tag tone="contradiction">処刑</Tag>}
            </span>
            <span class={s['voters']}>
              <span class={s['visuallyHidden']}>入れた人: </span>
              {t.voters.map((name, i) => (
                <span key={name}>
                  {name}
                  {i < t.voters.length - 1 && '、'}
                </span>
              ))}
            </span>
          </li>
        ))}
      </ul>
      {round.undecided && <p class={s['help']}>{UNDECIDED[round.undecided]}</p>}
    </div>
  );
}

/** 盤面（UI-07。仕様 5.4・8）。プレイ画面と左右のスワイプで行き来する。 */
export function Board() {
  const { id } = useParams<{ id: string }>();
  const [, navigate] = useLocation();
  const [data, setData] = useState<LoadedBoard | null | undefined>();
  const [memo, setMemo] = useState('');
  useEffect(() => {
    void loadBoard(id).then((b) => {
      setData(b ?? null);
      setMemo(b?.memo ?? '');
    });
  }, [id]);
  const play = data ? `/${data.pillar}/${encodeURIComponent(id)}` : undefined;
  useSwipe(undefined, play ? () => navigate(play) : undefined);

  if (data === undefined) return <Page title="盤面" />;
  if (data === null)
    return (
      <Page title="盤面">
        <p role="alert">この対局は見つかりません。</p>
      </Page>
    );
  const v = data.view;
  return (
    <Page title="盤面">
      {play && (
        <ScreenSwitch
          links={[
            { href: play, label: '← プレイ画面へ（右へスワイプ）' },
            { href: `/game/${encodeURIComponent(id)}/log`, label: 'ログ' },
          ]}
        />
      )}
      <Card title="CO 表">
        {v.co.length === 0 ? (
          <p>まだ CO はありません。</p>
        ) : (
          <table class={s['table']}>
            <thead>
              <tr>
                <th scope="col">役職</th>
                <th scope="col">名前</th>
                <th scope="col">結果</th>
              </tr>
            </thead>
            <tbody>
              {v.co.flatMap((row) =>
                row.claimants.map((c, i) => (
                  <tr key={`${row.role}-${c.name}`}>
                    <th scope="row">{i === 0 ? row.role : ''}</th>
                    <td>
                      {c.name}
                      {!c.alive && '（死亡）'}
                      {c.withdrawn && '（撤回）'}
                    </td>
                    <td>{c.results.join('、') || '—'}</td>
                  </tr>
                )),
              )}
            </tbody>
          </table>
        )}
      </Card>

      <Card title={v.showInference ? '生死と人狼度' : '生死'}>
        {v.showInference && (v.insufficient || v.zero) && (
          <p class={s['help']}>
            {v.zero
              ? '今の記録では成り立つ内訳がありません。入力の誤りがないか確かめてください。'
              : 'まだ確定情報が少ないので、人狼度は出していません。'}
          </p>
        )}
        <ul class={s['boardPlayers']} aria-label="プレイヤー">
          {v.players.map((p) => (
            <li key={p.id}>
              <span class={p.alive ? s['name'] : s['deadName']}>
                {p.name}
                {p.you && '（あなた）'}
              </span>
              <span class={s['help']}>{p.alive ? '生存' : p.death}</span>
              {p.label && <Tag tone={p.label.startsWith('確定') ? 'advice' : 'neutral'}>{p.label}</Tag>}
              {p.wolf !== undefined && (
                <meter min={0} max={1} value={p.wolf} aria-label={`${p.name}の人狼度`} class={s['meter']} />
              )}
              {p.reason && <small class={s['reason']}>{p.reason}</small>}
            </li>
          ))}
        </ul>
        {v.showInference && <p class={s['help']}>人狼度は記録からの推定です（5%刻み）。</p>}
      </Card>

      {data.pillar === 'solo' && (
        <Card title="投票の結果">
          {v.votes.length === 0 ? (
            <p>まだ投票はありません。</p>
          ) : (
            v.votes.map((r) => <Votes key={`${r.day}-${r.runoff}`} round={r} />)
          )}
        </Card>
      )}

      {v.showInference && (
        <Card title="ライン候補">
          {v.lines.length === 0 ? (
            <p>目立つつながりはまだありません。</p>
          ) : (
            <ul class={s['list']}>
              {v.lines.map((l) => (
                <li key={`${l.a}-${l.b}`}>
                  {l.a} と {l.b}
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      {v.showInference && (
        <Card title="矛盾">
          {v.findings.length === 0 ? (
            <p>見つかっていません。</p>
          ) : (
            <ul class={s['votes']}>
              {v.findings.map((f) => (
                <li key={f.text}>
                  <Tag tone="contradiction">{SEVERITY[f.severity] ?? f.severity}</Tag>
                  <span>{f.text}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      {data.memoMode && (
        <Card title="メモ">
          <p class={s['help']}>対戦モードでは推理を出しません。気づいたことを自分で書いておけます。</p>
          <label class={s['field']}>
            <span class={s['visuallyHidden']}>メモ</span>
            <textarea
              class={s['memo']}
              rows={6}
              value={memo}
              onInput={(e) => {
                const t = e.currentTarget.value;
                setMemo(t);
                void saveBoardMemo(id, t);
              }}
            />
          </label>
        </Card>
      )}
    </Page>
  );
}
