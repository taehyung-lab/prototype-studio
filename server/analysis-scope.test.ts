import { describe, expect, it } from 'vitest';
import type { JobRequest } from '../src/features/workshop/model/ai-job';
import type { ReadMode } from '../src/features/workshop/model/ai-job';
import { minutesPlan } from '../src/features/workshop/model/ai-work';
import { makeMeeting, type Meeting, type Source } from '../src/features/workshop/model/meeting';
import { createJobs } from './jobs';

// 같은 가상 자료를 전체로 읽을 때와 나눠 읽을 때를 같은 실행기로 비교한다.
// 가짜 AI는 받은 글에 실제로 있는 문장만 찾는다. 모델의 이해력은 재지 않고, 입력에서 빠져서 생기는 누락만 잰다.
type Fact = { line: string; text: string; id?: string; conflict?: string };
const decided: Fact[] = [
  ...Array.from({ length: 12 }, (_, i) => ({
    line: `결정 ${i + 1}: 예매 화면 ${i + 1}을 넣기로 함`,
    text: `예매 화면 ${i + 1}`,
  })),
  { line: '환불은 창구에서만 받는다', text: '창구 환불' },
  { line: '좌석 문구는 두 줄로 쓰기로 함', text: '두 줄 문구' },
];
/** 여느 문구와 모양이 같고 결정이라는 단서도 없는 행. 모양만 보고는 골라낼 수 없다. */
const hiddenFact: Fact = { line: '단체는 전화로만 받는다', text: '단체 전화 접수' };
const facts = [...decided, hiddenFact];
const lineOf = (text: string, ref: string) =>
  text.split('\n').find((l) => l.startsWith(ref + ' '))!;

/** 자료 8개, 모두 406,391자, 그중 다국어 엑셀이 362,590자. */
function project(): Source[] {
  const pad = (text: string, size: number) => {
    const rest = size - text.length - 1;
    return text + '\n' + ('가'.repeat(79) + '\n').repeat(Math.ceil(rest / 80)).slice(0, rest);
  };
  const others = Array.from({ length: 7 }, (_, i): Source => {
    const own = decided.slice(0, 12).filter((_, n) => n % 7 === i);
    return {
      name: '회의 ' + (i + 1),
      kind: i === 6 ? '기타' : '회의록',
      body: pad(own.map((f) => f.line).join('\n'), i === 6 ? 43801 - 6 * 6257 : 6257),
    };
  });
  const rows = ['문구', '키\t한국어\t영어\t일본어\t비고'];
  const insert = new Map([
    [900, 'msg.refund\t환불 안내\tRefund\t払戻\t' + decided[12]!.line],
    [2500, decided[13]!.line],
    [4000, 'msg.group\t' + hiddenFact.line + '\tGroup phone\t団体'],
  ]);
  let size = rows.join('\n').length;
  for (let i = 0; ; i++) {
    const row =
      insert.get(i) ??
      `msg.${i}\t화면 글 ${i}번 자리입니다\tScreen copy number ${i}\t画面の文言 ${i}`;
    if (size + row.length + 1 > 362590 - 100) break;
    rows.push(row);
    size += row.length + 1;
  }
  rows.push('msg.last\t' + '끝'.repeat(362590 - size - 'msg.last\t'.length - 1));
  return [
    ...others.slice(0, 3),
    {
      name: '다국어.xlsx',
      kind: '기타',
      body: rows.join('\n'),
      sheets: [{ name: '문구', line: 0 }],
    },
    ...others.slice(3),
  ];
}
type Input = Record<string, unknown> & { sources?: string };
type Found = { id: string; text: string; refs: string[]; conflict: string };
const minutesOf = (points: Found[]) => ({
  title: '가상',
  summary: '정리',
  tasks: '',
  questions: '',
  teams: [],
  points: points.map((p) => ({
    ...p,
    status: '합의',
    scope: '반영',
    owner: '',
    plan: { state: '', note: '', refs: [] },
  })),
});
function reader(facts: Fact[]) {
  const calls: { task: string; size: number }[] = [];
  const ask = async (task: string, raw: unknown) => {
    const input = raw as Input;
    const size = JSON.stringify(input).length;
    calls.push({ task, size });
    // 모델 시간이 아니라 호출 수와 입력 크기의 차이가 시간에 어떻게 쌓이는지만 보려는 가상 지연이다.
    await new Promise((done) => setTimeout(done, 5 + size / 10000));
    if (task === 'layout' || task === 'design')
      return {
        summary: '시연',
        css: '',
        html: '<section data-screen="a"><button data-go="a">조회</button></section>',
      };
    const existing = (input.existing ?? []) as { id: string; text: string }[];
    const seen = (input.sources ?? '').split('\n');
    const found = facts.flatMap((f): Found[] => {
      const line = seen.find((l) => l.includes(f.line));
      const id = f.id ?? existing.find((e) => e.text === f.text)?.id ?? '';
      return line
        ? [{ id, text: f.text, refs: [line.split(' ')[0]!], conflict: f.conflict ?? '' }]
        : [];
    });
    if (task === 'agenda')
      return {
        title: '초안',
        summary: '방향',
        items: (input.sections
          ? (input.sections as { items: { text: string }[] }[]).flatMap((s) => s.items)
          : found.map((f) => ({ text: f.text, status: '합의', scope: '반영' }))
        ).slice(0, 10),
      };
    if (input.sections)
      return minutesOf((input.sections as { points: Found[] }[]).flatMap((s) => s.points));
    return minutesOf(found);
  };
  return { ask, calls };
}
async function run(ai: ReturnType<typeof reader>, request: JobRequest) {
  const jobs = createJobs({ ask: ai.ask });
  const started = performance.now();
  await jobs.start(request);
  for (;;) {
    const view = (await jobs.view(request.owner))!;
    if (view.state === 'queued' || view.state === 'running') {
      await new Promise((done) => setTimeout(done, 2));
      continue;
    }
    expect(view.problem).toBeUndefined();
    const { meeting } = view.unsaved ? await jobs.result(view) : { meeting: undefined };
    return { meeting: meeting!, view, ms: Math.round(performance.now() - started) };
  }
}
const analyze = (ai: ReturnType<typeof reader>, m: Meeting, rest: object = {}) =>
  run(ai, {
    id: crypto.randomUUID(),
    owner: m.id,
    kind: 'meeting',
    meeting: m,
    steps: ['analysis'],
    free: true,
    ...rest,
  });
/** 등록 초안 → 상세 분석 → 첫 시연. */
async function register(sources: Source[]) {
  const ai = reader(facts);
  const owner = 'draft:' + crypto.randomUUID();
  const draft = await run(ai, {
    id: crypto.randomUUID(),
    owner,
    kind: 'draft',
    title: '',
    teams: [],
    sources,
  });
  const m = { ...makeMeeting('가상', '2026-01-01', sources), points: [], ai: true, stamp: 1 };
  const made = await analyze(ai, m, { steps: ['analysis', 'demo'] });
  const texts = made.meeting.points.map((p) => p.text);
  return {
    m: made.meeting,
    calls: ai.calls.length,
    sent: ai.calls.reduce((sum, c) => sum + c.size, 0),
    draftMs: draft.ms,
    totalMs: draft.ms + made.ms,
    /** 단계마다 실행한 시간. 저장과 시연도 따로 본다. */
    steps: [...draft.view.log, ...made.view.log].map((l) => l.step + ' ' + Math.round(l.ms)),
    missed: facts.filter((f) => !texts.includes(f.text)).map((f) => f.text),
    // 원문에 없는 내용을 합의로 적은 수.
    wrong: made.meeting.points.filter(
      (p) => p.status === '합의' && !facts.some((f) => f.text === p.text)
    ).length,
  };
}
const separated = (sources: Source[]) =>
  sources.map((s) => (s.sheets ? { ...s, lookup: ['문구'] } : s));

describe('8개 자료 406,391자(표 362,590자)', () => {
  it('가상 자료의 크기가 비교하려는 사례와 같다', () => {
    const sources = project();
    expect(sources).toHaveLength(8);
    expect(sources[3]!.body).toHaveLength(362590);
    expect(sources.reduce((sum, s) => sum + s.body.length, 0)).toBe(406391);
  });
  it('값만 찾기로 고르면 호출은 줄지만 단서 없는 결정 하나를 놓치므로 기본값은 전체 분석이다', async () => {
    const full = await register(project());
    const lookup = await register(separated(project()));
    const { m: _a, ...all } = full;
    const { m, ...part } = lookup;
    console.log(JSON.stringify({ 전체: all, 나눔: part }));
    expect(full).toMatchObject({ calls: 13, missed: [], wrong: 0 });
    expect(lookup).toMatchObject({ calls: 3, missed: [hiddenFact.text], wrong: 0 });
    // 놓친 범위가 회의와 시연 기록에 남는다.
    expect(m.analysis?.unread?.join()).toMatch(/다국어\.xlsx · 문구 · 반복 값 [\d,]+줄/);
    expect(m.versions[0]!.omitted?.join()).toContain('분석하지 않은 범위');
    expect(m.versions[0]!.unread).toEqual(m.analysis?.unread);
    expect(full.m.versions[0]!.unread).toBeUndefined();
    // 전체 다시 분석을 고르면 놓친 결정을 찾고 표시도 사라진다.
    const again = await analyze(reader(facts), { ...m, stamp: 1 }, { read: 'all' as ReadMode });
    expect(again.meeting.points.map((p) => p.text)).toContain(hiddenFact.text);
    expect(again.meeting.analysis?.unread).toBeUndefined();
    expect(again.meeting.sources[3]!.body).toBe(m.sources[3]!.body);
  });
});

it('결정이 없는 묶음은 빈 목록을 받아들이고, 전체 정리가 비면 거절한다', () => {
  const [many, one] = [project(), [{ name: '회의', body: '인사' }]].map((sources) =>
    minutesPlan(makeMeeting('가상', '2026-01-01', sources))
  );
  const read = (call: { read: (raw: unknown) => unknown }) => () => call.read(minutesOf([]));
  expect(read(many!.parts[0]!.call)).not.toThrow();
  expect(read(many!.merge!([]))).toThrow();
  expect(read(one!.parts[0]!.call)).toThrow();
  expect(many!.merge!([]).input.outline).toContain('S4 · 기타 · 1차 · 다국어.xlsx · 문구 1줄부터');
});

describe('나눠서 생기는 잘못된 확정', () => {
  it('단서 없이 표에만 적힌 반대 내용은 전체 분석만 찾고, 나누면 합의로 남는다', async () => {
    const promised = '저녁 공연 할인을 넣기로 함';
    const opposite = 'policy.9\t밤 회차는 정가만 받는다\tRegular only\t定価';
    const table = project()[3]!;
    const rows = table.body.split('\n');
    rows.splice(3000, 0, opposite);
    const memo: Source = { name: '회의', kind: '회의록', body: promised };
    const agreed = async (lookup?: string[]) => {
      const sources = [memo, { ...table, body: rows.join('\n'), lookup }];
      const m = { ...makeMeeting('가상', '2026-01-01', sources), points: [], ai: true, stamp: 1 };
      const ai = reader([
        { line: opposite, id: 'R9', text: '저녁 할인', conflict: '표에는 정가만 받는다고 적힘' },
        { line: promised, text: '저녁 할인' },
      ]);
      const { meeting } = await analyze(ai, m);
      return meeting.points.filter((p) => p.status === '합의' && !p.review).length;
    };
    const [all, separated] = [await agreed(), await agreed(['문구'])];
    console.log(JSON.stringify({ '반대 내용을 모른 채 확정': { 전체: all - 1, 나눔: separated } }));
    // 전체 분석의 1건은 충돌이 없는 회의록 쪽 항목이고, 반대 내용은 확인 대상으로 남는다.
    expect([all, separated]).toEqual([1, 1]);
  });
});

describe('다음 차수에 결정 한 줄만 바뀐 경우', () => {
  const change = '환불은 창구와 앱에서 모두 받기로 변경';
  const added: Source[] = [{ name: '2차 회의', kind: '회의록', round: 2, body: '인사\n' + change }];
  async function second(read?: ReadMode, extra: Source[] = added) {
    const first = await analyze(reader(facts), {
      ...makeMeeting('가상', '2026-01-01', project()),
      points: [],
      ai: true,
      stamp: 1,
    });
    const before = first.meeting;
    const id = before.points.find((p) => p.text === '창구 환불')!.id;
    const ai = reader([
      ...facts.filter((f) => f.text !== '창구 환불'),
      { id, line: change, text: '창구와 앱 환불', conflict: '이전 결정은 창구에서만' },
    ]);
    const inputs: Input[] = [];
    const seen = {
      ...ai,
      ask: (task: string, x: unknown) => (inputs.push(x as Input), ai.ask(task, x)),
    };
    const after = await analyze(seen, { ...before, stamp: 2 }, { added: extra, read });
    return { before, after: after.meeting, inputs, id, ms: after.ms };
  }
  it('바뀐 자료만 읽어도 이전 결정을 원문으로 대조하고 바뀐 항목만 확인받는다', async () => {
    const full = await second();
    const reused = await second('changed');
    console.log(
      JSON.stringify({
        전체: [full.inputs.length, full.ms],
        바뀐자료: [reused.inputs.length, reused.ms],
      })
    );
    expect([full.inputs.length, reused.inputs.length]).toEqual([6, 1]);
    for (const { before, after, id } of [full, reused]) {
      const changed = after.points.find((p) => p.id === id)!;
      expect(changed.text).toBe('창구 환불');
      expect(changed.review).toContain('이전 결정은 창구에서만');
      expect(changed.proposal).toMatchObject({ text: '창구와 앱 환불', refs: ['S9:2'] });
      const rest = (m: Meeting) =>
        m.points.filter((p) => p.id !== id).map((p) => [p.id, p.text, p.refs, p.status, p.review]);
      expect(rest(after)).toEqual(rest(before));
    }
    // 이전 결정은 요약이 아니라 원문 줄로 간다.
    const previous = reused.inputs[0]!.previous as { evidence: { lines: string[] }[] };
    const lines = previous.evidence.flatMap((e) => e.lines);
    expect(lines.filter((l) => l.includes('환불은 창구에서만 받는다'))).toHaveLength(1);
    expect(lineOf(lines.join('\n'), lines[0]!.split(' ')[0]!)).toBe(lines[0]);
    expect(reused.inputs[0]!.sources).toMatch(/^S9 · 회의록 · 2차/);
    expect(reused.after.analysis).toMatchObject({ reused: true, sourceCount: 9 });
    expect(reused.after.analysis?.unread?.join()).toContain('이전 자료 8개');
    expect(full.after.analysis?.unread).toBeUndefined();
  });
  it('항목에 잇지 못한 새 결정 문장을 알린다', async () => {
    const lost = '예매 마감은 하루 전으로 변경';
    const { after } = await second('changed', [{ ...added[0]!, body: change + '\n' + lost }]);
    expect(after.analysis?.unread?.join()).toContain('S9:2 ' + lost);
  });
  it('개발 기획을 더하면 바뀐 자료만 읽기를 골라도 전체를 다시 읽는다', async () => {
    const plan = await second('changed', [{ ...added[0]!, kind: '개발 기획' }]);
    expect(plan.inputs).toHaveLength(6);
    expect(plan.after.analysis?.reused).toBeUndefined();
  });
});
