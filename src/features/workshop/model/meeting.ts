import type { Design, Layout } from './ai-schema';
import { keyedPoints, type Check } from './requirements';
import type { AgreementState, PlanCheck } from './agreement';
import type { RequestedItem } from './revision';
export const sourceKinds = ['회의록', '요청서', 'Q&A', '합의서', '개발 기획', '기타'] as const;
export type SourceKind = (typeof sourceKinds)[number];
export type Sheet = { name: string; line: number; hidden?: boolean };
/** round는 몇 차 회의에서 받은 자료인지, added는 이 회의에 넣은 날(YYYY-MM-DD)이다. 처음 등록한 자료는 1차다. */
export type Source = {
  name: string;
  body: string;
  link?: string;
  /** 피그마 시안처럼 본문 대신 화면 이미지(data URL)로 들어온 자료. AI 정리와 첫 시연에 함께 보낸다. */
  image?: string;
  kind?: SourceKind;
  round?: number;
  added?: string;
  /** 노션 페이지 안의 첨부파일 ID. 같은 페이지의 여러 첨부는 link가 같아 이 값으로 구분한다. */
  file?: string;
  /** 링크에서 읽은 원래 내용의 지문. 다시 읽었을 때 바뀌었는지 본다. 사용자가 본문을 고쳐도 그대로 둔다. */
  contentKey?: string;
  /** 엑셀의 시트 이름 줄(0부터 세는 본문 줄 번호). 숨긴 시트도 읽으므로 따로 표시한다. */
  sheets?: Sheet[];
  /** 사용자가 값만 찾기로 고른 시트 이름. 시트가 없는 문서는 빈 문자열. 없으면 모든 줄을 분석한다. */
  lookup?: string[];
  /** 이 자료에서 읽지 못했거나 일부러 읽지 않은 부분(셀 메모, 제외한 노션 구획 등). */
  gaps?: string[];
};
/** 자료를 넣은 날. 사용자 PC의 날짜로 YYYY-MM-DD를 만든다. */
export const today = () => new Date().toLocaleDateString('sv-SE');
/** 파일 이름으로 자료 종류를 먼저 골라 둔다. 화면에서 바꿀 수 있다. */
export function guessKind(name: string): SourceKind {
  if (/합의/.test(name)) return '합의서';
  if (/요청/.test(name)) return '요청서';
  if (/기획|기능\s*정의/.test(name)) return '개발 기획';
  if (/Q&A|QnA|질의|문의/i.test(name)) return 'Q&A';
  if (/회의|minutes/i.test(name)) return '회의록';
  return '기타';
}
export type Team = { name: string; people: string[] };
/** 팀별 정리 한 칸. refs는 원문 줄 번호(S2:14)다. */
export type TeamNote = { team: string; items: { text: string; refs: string[] }[] };
/** AI가 제안했지만 아직 개발자가 고르지 않은 내용. quote는 대조할 원문 인용이다. */
export type Proposal = Pick<Point, 'text' | 'refs' | 'status' | 'owner' | 'scope'> & {
  quote?: string;
};
/**
 * id는 회의 안에서 다시 쓰지 않는 요구사항 키(R1, R2…)다.
 * refs는 AI 정리의 근거 줄(직접 쓴 요구사항은 없음)이다.
 * status는 합의 상태다. 없으면 직접 쓴 요구사항이므로 합의로 본다.
 * owner는 다음에 정하거나 처리할 팀, plan은 개발 기획 자료와의 대조 결과다.
 * review는 개발자가 확인해야 하는 이유다. 있는 동안 시연에 넣지 않고 새 시연도 만들지 않는다.
 * proposal은 그때 AI가 제안한 내용과 원문 인용이며, 항목 자체는 이전 결정을 유지한다.
 * question은 생성을 막지 않는 미정 질문이나 참고 이유로, 결정 필요 목록에 보인다.
 * included는 개발자가 기본 제외 상태(미확정 등)의 항목을 시연에 넣기로 한 선택으로, 같은 키가 남아 있는 동안 유지한다.
 */
export type Point = {
  id: string;
  text: string;
  refs?: string[];
  status?: AgreementState;
  owner?: string;
  plan?: PlanCheck;
  scope?: '반영' | '제외' | '보류' | '결정 필요';
  review?: string;
  proposal?: Proposal;
  question?: string;
  /** 제안을 채택해 바뀌기 전 결정의 근거. 추적표에는 남고 새 시연의 입력에서는 뺀다. */
  pastRefs?: string[];
  included?: boolean;
  /** 개발자가 직접 고치거나 유지하기로 했다. 다시 정리해도 AI 제안으로 덮지 않고, 다른 제안은 다시 확인받는다. */
  decidedByDeveloper?: boolean;
  /** 등록 초안에서 사용자가 고치거나 추가한 문구. 상세 분석은 문구를 덮지 않고 제안만 한다. 합의했다는 뜻은 아니다. */
  wording?: 'user';
};
/** 초안이나 내용 수정에서 사용자가 뺀 요구사항. 키를 남겨 다음 정리가 같은 안건을 알아보게 한다. */
export type RemovedPoint = Pick<Point, 'id' | 'text'> & { reason?: string };
/**
 * 마지막 상세 분석의 기록. 근거가 연결됐는지와는 다른 값이다(generation-input의 evidenceCoverage).
 * pending은 초안을 저장하고 아직 끝나지 않은 것, stopped는 멈춘 곳(예: 1/5 · 회의록)이다.
 */
export type AnalysisRecord = {
  state: 'pending' | 'failed' | 'done';
  at: string;
  /** 이 분석에 넣은 자료 수. 그 뒤에 더한 자료는 아직 분석하지 않은 것이다. */
  sourceCount: number;
  stopped?: string;
  reason?: string;
  /** 바뀐 자료만 새로 읽고 이전 자료는 근거와 관련 줄만 다시 읽었다. */
  reused?: boolean;
  /** 이 분석이 읽지 않은 범위. */
  unread?: string[];
};
/** none은 AI 정리를 하지 않은 회의, unknown은 기록을 남기지 않던 때의 AI 회의로 완료 여부를 알 수 없다. */
export type AnalysisState = AnalysisRecord['state'] | 'unknown' | 'none';
export const analysisState = (m: Pick<Meeting, 'ai' | 'analysis'>): AnalysisState =>
  m.analysis?.state ?? (m.ai ? 'unknown' : 'none');
export type Notes = {
  title: string;
  date: string;
  summary: string;
  tasks: string;
  questions: string;
  points: Point[];
  teamNotes?: TeamNote[];
};
export type ElementInfo = {
  id: string;
  tag: string;
  label: string;
  html: string;
  style: Record<string, string>;
};
export type SelectionContext = {
  elements: ElementInfo[];
  capture?: {
    png: string;
    x: number;
    y: number;
    width: number;
    height: number;
    viewportWidth: number;
    viewportHeight: number;
  };
};
export type Version = {
  design?: Design;
  layout?: Layout;
  createdAt?: string;
  summary?: string;
  feedbackIds?: string[];
  source?: string;
  /** 요구사항 키별 확인 결과. 같은 요구사항도 버전마다 따로 확인한다. */
  checks?: Record<string, Check>;
  /** 만들 때 있던 회의 자료 수. 다음 버전에는 그 뒤에 더한 시안 이미지만 다시 보낸다. */
  sourceCount?: number;
  /** AI에 보내지 않았거나 값을 확인하지 못한 자료의 이름과 수. */
  omitted?: string[];
  /** 이 버전을 만든 요청에서 개발자가 화면에 표시한 곳과 붙인 자료. 회의 자료(sources)와 따로 남는다. */
  marks?: Mark[];
  materials?: Material[];
  notes: Notes;
  request: string;
  kind: 'refund' | 'signup' | 'check';
  live: boolean;
  revision: number;
  /** 만들 때의 상세 분석 상태. 나중에 분석이 끝나도 이 시연의 근거는 그대로다. */
  analysis?: AnalysisState;
  /** 만들 때의 상세 분석이 읽지 않은 범위. 나중에 다시 분석해도 이 시연의 기록은 그대로다. */
  unread?: string[];
  /** 고친 기준 버전 번호. 없으면 바로 앞 버전이다. */
  base?: number;
  /** 만든 순간의 요청. 뒤에 달린 답글이나 바뀐 확인표가 섞이지 않게 고정한다. */
  requested?: RequestedItem[];
};
export type PinPosition = {
  screen?: string;
  anchor: string;
  x: number;
  y: number;
  w: number;
  h: number;
};
/** 수정 요청을 쓰며 화면에 찍은 곳(①②…). 운영팀과 주고받는 의견(Comment)이 아니라 그 요청에만 속한다. */
export type Mark = {
  label: string;
  target: string;
  position: PinPosition;
  context?: SelectionContext;
  note: string;
};
/**
 * 시연 만들기·수정 요청에 붙인 자료. image는 시안 이미지(data URL), body는 문서 본문,
 * link는 원래 주소다. 피그마 링크를 읽으면 image와 link가 함께 있다. 읽지 못한 링크는 주소만 남는다.
 */
export type Material = {
  name: string;
  kind: 'image' | 'document' | 'link';
  /** 회의 등록에서 문서의 자료 종류(합의서·개발 기획 등). 없으면 파일 이름으로 짐작한다. */
  sourceKind?: SourceKind;
  file?: string;
  contentKey?: string;
  /** 읽지 못한 링크가 시작 폴더에서 몇 단계 아래였는지. 다시 읽을 때 하위 문서로 읽는다. */
  depth?: number;
  /** 회의 등록에서 사용자가 문서 본문을 고쳤는지. 노션 본문을 고치면 '편집본'으로 남긴다. */
  edited?: boolean;
  gaps?: string[];
  sheets?: Sheet[];
  lookup?: string[];
  image?: string;
  body?: string;
  link?: string;
};
export type Comment = {
  position?: PinPosition;
  context?: SelectionContext;
  resolved?: boolean;
  id: string;
  version: number;
  target: string;
  text: string;
  replies: string[];
};
/** 만들었지만 이전 버전과 화면이 같아 버전으로 남기지 않은 시도. */
export type RevisionAttempt = {
  at: string;
  base: number;
  requested: RequestedItem[];
  /** AI가 쓴 변경 설명. 실제로 바뀐 것은 없다. */
  summary?: string;
};
export type Presentation = { version: number; createdAt: string; files: Record<string, string> };
export type Meeting = Notes & {
  presentations?: Presentation[];
  ai?: boolean;
  teams?: Team[];
  id: string;
  sources: Source[];
  revision: number;
  stamp: number;
  versions: Version[];
  comments: Comment[];
  analysis?: AnalysisRecord;
  /** 사용자가 정한 요약과 순서. 다시 정리해도 유지한다. */
  userSet?: { summary?: boolean; order?: boolean };
  /** 사용자 요약을 유지하는 동안 상세 분석이 쓴 요약. */
  summaryProposal?: string;
  removed?: RemovedPoint[];
  attempts?: RevisionAttempt[];
};
export function notesOf({ title, date, summary, tasks, questions, points, teamNotes }: Notes) {
  return { title, date, summary, tasks, questions, points, teamNotes };
}
export function version(
  m: Meeting,
  request: string,
  kind: Version['kind'],
  live: boolean
): Version {
  return {
    notes: notesOf(m),
    request,
    kind,
    live,
    revision: m.revision,
    analysis: analysisState(m),
    ...(m.analysis?.unread?.length && { unread: m.analysis.unread }),
    ...(m.versions.length && { base: m.versions.length }),
  };
}
export function template(m: Meeting) {
  const text = [m.title, m.summary, ...m.points.map((p) => p.text)].join(' ');
  if (/환불/.test(text)) return 'refund';
  if (/가입/.test(text)) return 'signup';
  return 'check';
}
export function makeMeeting(title: string, date: string, sources: Source[]): Meeting {
  const lines = sources
    .flatMap((s) => s.body.split('\n'))
    .map((s) => s.trim())
    .filter(Boolean);
  const first = lines[0] ?? '';
  return {
    id: crypto.randomUUID(),
    title: title.trim() || first.slice(0, 45) || sources[0]?.name || '제목 없는 회의',
    date,
    sources: sources.map((s) => ({ ...s, added: s.added ?? today() })),
    summary: lines.slice(0, 2).join('\n'),
    points: keyedPoints(lines.slice(0, 8), []),
    tasks: lines.filter((l) => /담당|할 일/.test(l)).join('\n'),
    questions: lines.filter((l) => /[?？]$/.test(l)).join('\n'),
    revision: 1,
    stamp: 0,
    comments: [],
    versions: [],
  };
}
export function examples() {
  const refund = makeMeeting('환불 관리 개선', '2026-12-17', [
    {
      name: '회의 내용',
      body: '운영팀: 환불 건을 선택할 때 금액을 보고 싶어요.\n개발팀: 승인 창에서 합계를 보여 줄게요.',
    },
  ]);
  refund.id = 'refund';
  refund.summary =
    '환불 승인 전에 선택한 금액을 확인해야 합니다. 운영팀과 개발팀이 합계를 표시할 시점을 다르게 이해했습니다.';
  refund.points = keyedPoints(
    ['승인 창에서 선택한 환불 금액의 합계를 표시한다.', '여러 환불 요청을 한 번에 선택한다.'],
    []
  );
  refund.tasks = '개발팀 · 선택 금액과 승인 창 합계가 일치하는지 확인';
  refund.questions = '선택 직후에도 합계를 보여줘야 하나요?';
  refund.versions = [version(refund, '', 'refund', false)];
  const signup = makeMeeting('회원 가입 개선', '2026-12-16', [
    { name: '회의 내용', body: '이메일 주소를 입력하고 약관에 동의하면 가입할 수 있습니다.' },
  ]);
  signup.id = 'signup';
  return [refund, signup];
}
export const meetingStatuses = [
  '정리 완료',
  '분석 미완료',
  '분석 확인 불가',
  '시연 가능',
  '수정됨',
  '내용 필요',
] as const;
export function status(m: Meeting): (typeof meetingStatuses)[number] {
  if (!m.points.length) return '내용 필요';
  const analysis = analysisState(m);
  return !m.versions.length
    ? analysis === 'pending' || analysis === 'failed'
      ? '분석 미완료'
      : analysis === 'unknown'
        ? '분석 확인 불가'
        : '정리 완료'
    : m.versions.at(-1)?.revision !== m.revision
      ? '수정됨'
      : '시연 가능';
}
