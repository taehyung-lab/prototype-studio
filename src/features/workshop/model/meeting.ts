import type { Design, Layout } from './ai-schema';
import { keyedPoints, type Check } from './requirements';
import type { AgreementState, PlanCheck } from './agreement';
export const sourceKinds = ['회의록', '요청서', 'Q&A', '합의서', '개발 기획', '기타'] as const;
export type SourceKind = (typeof sourceKinds)[number];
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
/**
 * id는 회의 안에서 다시 쓰지 않는 요구사항 키(R1, R2…)다.
 * refs는 AI 정리의 근거 줄(직접 쓴 요구사항은 없음)이다.
 * status는 합의 상태다. 없으면 직접 쓴 요구사항이므로 합의로 본다.
 * owner는 다음에 정하거나 처리할 팀, plan은 개발 기획 자료와의 대조 결과다.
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
  included?: boolean;
  /** 개발자가 합의 상태나 다음 담당을 직접 고쳤다. 다시 정리해도 AI 제안으로 덮지 않는다. */
  decidedByDeveloper?: boolean;
};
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
  /** 이 버전을 만든 요청에서 개발자가 화면에 표시한 곳과 붙인 자료. 회의 자료(sources)와 따로 남는다. */
  marks?: Mark[];
  materials?: Material[];
  notes: Notes;
  request: string;
  kind: 'refund' | 'signup' | 'check';
  live: boolean;
  revision: number;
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
  /** 회의 등록에서 사용자가 문서 본문을 고쳤는지. 노션 본문을 고치면 '편집본'으로 남긴다. */
  edited?: boolean;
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
  return { notes: notesOf(m), request, kind, live, revision: m.revision };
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
export function status(m: Meeting) {
  if (!m.points.length) return '내용 필요';
  return !m.versions.length
    ? '정리 완료'
    : m.versions.at(-1)?.revision !== m.revision
      ? '수정됨'
      : '시연 가능';
}
