// web-kit으로 검토하는 화면 설계 문서. 이 페이지에는 실제 API나 AI 연결이 없다.
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PermissionProvider, Allowed, useAllowed } from '@boosterlab/web-kit/permission';
import { useSaveForm } from '@boosterlab/web-kit/form';
import { useList } from '@boosterlab/web-kit/list';
import { defineSearch } from '@boosterlab/web-kit/search';
import { z } from 'zod';
import { Layers, ArrowLeft, MessageSquare, Monitor, FileText, Plus, Clock3 } from 'lucide-react';
import '@/styles.css';
import '@/app/i18n';
import { AppCopyDefaults } from '@/app/AppCopyDefaults';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { Textarea } from '@/shared/ui/textarea';
import { Form } from '@/shared/ui/web-kit/form/form';
import { Detail } from '@/shared/ui/web-kit/detail';
import { ConfirmDialog } from '@/shared/ui/web-kit/dialog';
import {
  ListProvider,
  ListResult,
  ResultTable,
  FilterPanel,
  FilterActions,
  TextFilter,
  Pagination,
} from '@/shared/ui/web-kit/list';

const sample = {
  id: 'refund',
  title: '환불 관리 개선',
  date: '2026-12-17',
  notes:
    '운영팀: 여러 건을 고를 때 금액을 미리 확인하고 싶어요.\n기획팀: 승인 전에 합계를 확인할 수 있어야 합니다.\n개발팀: 승인 확인 창에 합계를 표시합니다.\n전체 선택 범위는 다음 회의에서 정합니다.',
  reference: '기획팀: 승인하기 전에는 실제 환불이 실행되지 않아야 합니다.',
  version: 1,
  replies: [{ role: '운영팀', text: '확인 창을 열기 전부터 합계가 보이면 좋겠어요.', version: 1 }],
};
const initial = [
  sample,
  {
    id: 'signup',
    title: '가입 완료 안내',
    date: '2026-12-16',
    notes: '기획팀: 가입 후 이메일 인증 안내가 필요합니다.',
    waiting: true,
    replies: [],
  },
];
const phase = (m) =>
  m.waiting
    ? '실행 대기'
    : m.version === 2
      ? '재확인 요청'
      : m.version
        ? m.replies.length
          ? '의견 있음'
          : '시연 준비'
        : '정리 검토';
const panel = 'rounded-xl border border-slate-200 bg-white p-5 sm:p-6';
const stack = 'flex flex-col gap-5';
const bar = 'flex flex-wrap items-center justify-between gap-3';
const titleStyle = 'text-xl font-semibold tracking-tight text-slate-900';
const search = defineSearch({
  fields: {
    keyword: { schema: z.string().trim().min(1), default: undefined },
    page: { schema: z.number().int().min(1), default: 1 },
    pageSize: { schema: z.literal(20), default: 20 },
    sort: { schema: z.literal('createdAt'), default: 'createdAt' },
    order: { schema: z.literal('desc'), default: 'desc' },
  },
  view: { size: 'pageSize' },
});

function Meetings({ meetings, open, urlSearch, navigate }) {
  const list = useList({
    definition: search,
    urlSearch,
    navigate,
    rowId: (m) => m.id,
    query: (criteria) => ({
      queryKey: ['design', meetings.map((m) => [m.id, phase(m), m.replies.length]), criteria],
      queryFn: async () => {
        const rows = meetings.filter((m) => m.title.includes(criteria.keyword ?? ''));
        return {
          rows: rows.slice((criteria.page - 1) * 20, criteria.page * 20),
          total: rows.length,
        };
      },
    }),
  });
  const columns = [
    {
      key: 'title',
      header: '회의 제목',
      cell: (m) => <strong className="font-medium">{m.title}</strong>,
    },
    { key: 'date', header: '회의일', cell: (m) => m.date },
    {
      key: 'phase',
      header: '진행 단계',
      cell: (m) => <span className="rounded-full bg-slate-100 px-2 py-1 text-xs">{phase(m)}</span>,
    },
    { key: 'version', header: '공개 버전', cell: (m) => (m.version ? 'v' + m.version : '없음') },
    { key: 'messages', header: '댓글', cell: (m) => m.replies.length + '건' },
  ];
  return (
    <div className={stack}>
      <div className={bar}>
        <h1 className={titleStyle}>회의 목록</h1>
        <Allowed check="edit">
          <Button onClick={() => open('new')}>
            <Plus />
            회의 등록
          </Button>
        </Allowed>
      </div>
      <ListProvider
        model={list}
        messages={{
          empty: '등록된 회의가 없습니다.',
          noMatches: '검색 결과가 없습니다.',
          search: '검색',
          reset: '초기화',
        }}
      >
        <FilterPanel>
          <TextFilter name="keyword" label="회의 제목" />
          <FilterActions />
        </FilterPanel>
        <div>
          <p className="mb-3 font-medium">총 {list.total ?? 0}건</p>
          <ListResult>
            <ResultTable columns={columns} rowId={(m) => m.id} onOpen={(m) => open(m.id)} />
          </ListResult>
        </div>
        <Pagination />
      </ListProvider>
    </div>
  );
}
const schema = z
  .object({
    title: z.string().trim().min(1, '제목을 입력하세요.'),
    notes: z.string().optional(),
    reference: z.string().optional(),
    link: z.union([z.literal(''), z.url()]),
  })
  .refine((x) => x.notes?.trim() || x.reference?.trim(), {
    path: ['notes'],
    message: '회의 내용이나 참고 문서 본문을 입력하세요.',
  });
const source = { id: 'new', values: { title: '', notes: '', reference: '', link: '' } };
function Register({ create, back }) {
  const editor = useSaveForm({
    source,
    schema,
    save: async (data) => ({ saved: data }),
    onSaved: (result) => create(result.saved),
  });
  return (
    <div className={stack}>
      <h1 className={titleStyle}>회의 등록</h1>
      <Form editor={editor} protect={false}>
        <div className={stack}>
          <section className={panel + ' ' + stack}>
            <Form.Text name="title" label="회의 제목" />
            <Form.TextArea
              name="notes"
              label="회의 내용"
              description="회의 내용과 참고 문서 본문 중 하나를 작성하세요. 예시에서는 ‘운영팀: 내용’처럼 한 줄에 한 발언을 적습니다."
            />
          </section>
          <section className={panel + ' ' + stack}>
            <h2 className="font-semibold">참고 자료</h2>
            <Form.Text
              name="link"
              label="Notion 또는 Figma 주소"
              description="이 시안은 링크를 읽지 않습니다. 정리할 내용은 아래에 붙여 넣으세요."
            />
            <Form.TextArea name="reference" label="참고 문서 본문" />
          </section>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={back}>
              취소
            </Button>
            <Form.Submit>등록하고 정리 요청</Form.Submit>
          </div>
        </div>
      </Form>
    </div>
  );
}
function Summary({ m, update, show }) {
  if (m.waiting)
    return (
      <section className={panel}>
        <Clock3 className="mb-4" />
        <h2 className={titleStyle}>개발자 PC 연결 대기</h2>
        <p className="my-3 text-slate-600">
          회의가 등록되었습니다. 목록으로 이동해도 요청은 남아 있습니다.
        </p>
        <Allowed check="edit">
          <Button variant="outline" onClick={() => update({ waiting: false })}>
            실행 결과 예시 보기
          </Button>
        </Allowed>
      </section>
    );
  const lines = [m.notes, m.reference].flatMap((text, i) =>
    (text ?? '')
      .split('\n')
      .filter((s) => s.trim())
      .map((text, index) => ({ text, index, source: i ? '참고 문서' : '회의록' }))
  );
  const teams = new Map();
  for (const { text, index, source } of lines) {
    const [, team = '팀 확인 필요', body = text] =
      text.trim().match(/^([가-힣A-Za-z0-9]+팀)\s*:\s*(.+)$/) ?? [];
    if (!teams.has(team)) teams.set(team, []);
    teams.get(team).push({ body, index, source });
  }
  return (
    <div className="grid gap-5 lg:grid-cols-[3fr_2fr]">
      <article className={panel}>
        <h2 className="mb-4 text-base font-semibold">팀별 정리</h2>
        {[...teams].map(([team, items]) => (
          <section key={team} className="border-t py-4">
            <h3 className="mb-2 font-semibold">{team}</h3>
            {items.map(({ body, index, source }) => (
              <div key={source + index} className="mb-2">
                <p className="text-xs text-slate-500">
                  {source} {index + 1}
                </p>
                <p>{body}</p>
              </div>
            ))}
          </section>
        ))}
      </article>
      <div className={stack}>
        <section className={panel}>
          <h2 className="mb-3 font-semibold">시연에서 확인할 점</h2>
          {m.id === 'refund' ? (
            <>
              <p className="text-base font-medium">합계를 언제 보여 주면 될까요?</p>
              <p className="my-4 text-slate-600">
                운영팀은 선택하는 순간을, 개발팀은 승인 창을 열 때를 생각했습니다.
              </p>
              <Detail.Fields>
                <Detail.Field label="개발팀이 할 일">
                  선택과 해제 때 합계가 바뀌는 시안 제작
                </Detail.Field>
                <Detail.Field label="미결정">전체 선택 범위</Detail.Field>
              </Detail.Fields>
              <Button className="mt-4" onClick={show}>
                시연 열기
              </Button>
            </>
          ) : (
            <>
              <p className="mb-4">
                이 시안에서는 가상 환불 예시를 연결해 선택 금액을 확인하는 과정을 검토할 수
                있습니다.
              </p>
              {m.version ? (
                <Button onClick={show}>시연 열기</Button>
              ) : (
                <Allowed check="edit">
                  <Button
                    onClick={() => {
                      update({ version: 1 });
                      show();
                    }}
                  >
                    환불 예시로 시연 시작
                  </Button>
                </Allowed>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}

function Review({ m, update }) {
  const canEdit = useAllowed('edit');
  const [draft, setDraft] = useState('');
  const [chosen, setChosen] = useState([true, true, false]);
  const [historyVersion, setHistoryVersion] = useState(null);
  const [publish, setPublish] = useState(false);
  const [approve, setApprove] = useState(false);
  const changed = canEdit && m.preview && m.reviewedCount !== m.replies.length;
  const preview = canEdit && m.preview && !changed;
  const version = historyVersion ?? m.version;
  const amounts = [30000, 50000, 12000];
  const total =
    amounts.reduce((sum, x, i) => sum + (chosen[i] ? x : 0), 0).toLocaleString('ko-KR') + '원';
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[1.8fr_1fr]">
      <section className={panel}>
        <div className={bar}>
          <h2 className="flex items-center gap-2 font-semibold">
            <Monitor size={17} />
            환불 요청
          </h2>
          {preview ? (
            <strong>v2 미리보기</strong>
          ) : (
            <div className="flex gap-1">
              {[1, 2]
                .filter((v) => v <= m.version)
                .map((v) => (
                  <Button
                    key={v}
                    size="sm"
                    variant={v === version ? 'secondary' : 'ghost'}
                    onClick={() => setHistoryVersion(v === m.version ? null : v)}
                  >
                    v{v}
                  </Button>
                ))}
            </div>
          )}
        </div>
        <div className="mt-5 border-y">
          {amounts.map((n, i) => (
            <label key={i} className="flex items-center gap-3 border-b py-5 last:border-0">
              <Checkbox
                checked={chosen[i]}
                onCheckedChange={(yes) => setChosen(chosen.map((x, j) => (i === j ? yes : x)))}
              />
              신청 #{1042 - i}
              <span className="ml-auto tabular-nums">{n.toLocaleString('ko-KR')}원</span>
            </label>
          ))}
        </div>
        <div className={bar + ' mt-5'}>
          <div>
            {chosen.filter(Boolean).length}건 선택{' '}
            {(preview || version === 2) && <strong className="ml-2">{total}</strong>}
          </div>
          <Button disabled={!chosen.some(Boolean)} onClick={() => setApprove(true)}>
            일괄 승인
          </Button>
        </div>
        <ConfirmDialog
          open={approve}
          title="승인 전 확인"
          confirmLabel="확인"
          cancelLabel="취소"
          onCancel={() => setApprove(false)}
          onConfirm={() => setApprove(false)}
        >
          총 {total} · 가상 자료로 실제 환불되지 않습니다.
        </ConfirmDialog>
      </section>
      <aside className={panel + ' ' + stack}>
        <h2 className="flex items-center gap-2 font-semibold">
          <MessageSquare size={16} />
          일괄 승인 버튼
        </h2>
        {m.replies
          .filter((c) => c.version <= version)
          .map((c, i) => (
            <div key={i} className="border-t pt-3">
              <div className="mb-1 text-xs text-slate-500">
                {c.role} · v{c.version}
              </div>
              <p className="wrap-anywhere">{c.text}</p>
            </div>
          ))}
        {version === m.version && !preview && (
          <form
            className="grid gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!draft.trim()) return;
              update({ replies: [...m.replies, { text: draft.trim(), role: m.actor, version }] });
              setDraft('');
            }}
          >
            <Textarea
              aria-label="답글 입력"
              placeholder="답글 입력"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
            <Button
              type="submit"
              disabled={!draft.trim()}
              variant="outline"
              className="justify-self-end"
            >
              답글 등록
            </Button>
          </form>
        )}
        <Allowed check="edit">
          {m.version === 1 && m.replies.length > 0 && (
            <div className="grid gap-3 border-t pt-4">
              {changed && (
                <p role="alert">새 의견이 있습니다. 대화를 확인하고 시안을 다시 만드세요.</p>
              )}
              <p>예시 변경 · 선택 즉시 합계를 표시합니다.</p>
              {preview ? (
                <>
                  <Button onClick={() => setPublish(true)}>팀에 공개</Button>
                  <Button variant="ghost" onClick={() => update({ preview: false })}>
                    시안 닫기
                  </Button>
                </>
              ) : (
                <Button onClick={() => update({ preview: true, reviewedCount: m.replies.length })}>
                  수정사항 반영
                </Button>
              )}
            </div>
          )}
        </Allowed>
        <ConfirmDialog
          open={publish}
          title="v2를 팀에 공개할까요?"
          confirmLabel="공개하기"
          cancelLabel="취소"
          onCancel={() => setPublish(false)}
          onConfirm={() => {
            update({ version: 2, preview: false });
            setPublish(false);
          }}
        >
          팀의 최신 화면이 v2로 바뀝니다. v1과 대화는 그대로 남습니다.
        </ConfirmDialog>
      </aside>
    </div>
  );
}
function Design() {
  const [meetings, setMeetings] = useState(initial);
  const [id, setId] = useState(null);
  const [role, setRole] = useState('개발자');
  const [tab, setTab] = useState('팀별 정리');
  const [search, setSearch] = useState({});
  const m = meetings.find((x) => x.id === id);
  const open = (id) => {
    setTab('팀별 정리');
    setId(id);
  };
  const update = (patch) =>
    setMeetings((rows) => rows.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  function create(data) {
    const id = crypto.randomUUID();
    setMeetings([
      { ...data, id, date: new Date().toLocaleDateString('sv-SE'), waiting: true, replies: [] },
      ...meetings,
    ]);
    setSearch({});
    open(id);
  }
  const access = {
    status: 'ready',
    allows: (action) => action === 'edit' && ['개발자', '관리자'].includes(role),
  };
  return (
    <PermissionProvider access={access}>
      <div className="min-h-screen bg-slate-50 text-sm text-slate-900">
        <header className="border-b bg-white">
          <div className={'mx-auto min-h-14 max-w-6xl px-6 py-2 ' + bar}>
            <strong className="flex items-center gap-2 tracking-tight">
              <Layers size={18} />
              Prototype Studio
            </strong>
            <div className="flex gap-1">
              {['운영팀', '개발자', '관리자'].map((x) => (
                <Button
                  disabled={id === 'new'}
                  key={x}
                  size="sm"
                  variant={role === x ? 'secondary' : 'ghost'}
                  aria-pressed={role === x}
                  onClick={() => setRole(x)}
                >
                  {x}
                </Button>
              ))}
            </div>
          </div>
        </header>
        <main className={'mx-auto max-w-6xl px-6 py-8 ' + stack}>
          <p className="text-xs text-slate-500">
            화면 설계 시안 · 가상 자료만 사용하세요. PC 연결과 AI 실행은 예시이며 새로고침하면
            초기화됩니다.
          </p>
          {!id ? (
            <Meetings meetings={meetings} open={open} urlSearch={search} navigate={setSearch} />
          ) : id === 'new' ? (
            <Allowed check="edit">
              <Register create={create} back={() => open(null)} />
            </Allowed>
          ) : (
            <>
              <Button variant="ghost" className="self-start" onClick={() => open(null)}>
                <ArrowLeft />
                회의 목록
              </Button>
              <div className={bar}>
                <h1 className={titleStyle}>{m.title}</h1>
                <span className="text-slate-500">
                  {m.date} · {phase(m)}
                </span>
              </div>
              <nav className="flex flex-wrap gap-1 border-b pb-3">
                {['회의 자료', '팀별 정리', '시연과 대화'].map((t) => (
                  <Button
                    key={t}
                    variant={t === tab ? 'default' : 'ghost'}
                    onClick={() => setTab(t)}
                  >
                    {t}
                  </Button>
                ))}
              </nav>
              {tab === '회의 자료' ? (
                <section className={panel}>
                  <h2 className="mb-4 flex items-center gap-2 font-semibold">
                    <FileText size={16} />
                    등록 자료
                  </h2>
                  <Detail.Fields>
                    <Detail.Field label="회의록">{m.notes}</Detail.Field>
                    <Detail.Field label="참고 문서">{m.reference}</Detail.Field>
                    <Detail.Field label="외부 링크 · 본문 미확인">{m.link}</Detail.Field>
                  </Detail.Fields>
                </section>
              ) : tab === '팀별 정리' ? (
                <Summary m={m} update={update} show={() => setTab('시연과 대화')} />
              ) : m.version ? (
                <Review key={role} m={{ ...m, actor: role }} update={update} />
              ) : (
                <p>공개된 시연이 없습니다.</p>
              )}
            </>
          )}
        </main>
      </div>
    </PermissionProvider>
  );
}
const client = new QueryClient();
createRoot(document.getElementById('root')).render(
  <QueryClientProvider client={client}>
    <AppCopyDefaults>
      <Design />
    </AppCopyDefaults>
  </QueryClientProvider>
);
