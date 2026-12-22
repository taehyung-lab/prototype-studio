import { timeLimits, type Agenda } from './ai-schema';
import type { AiTask, DemoOutcome } from './ai-work';
import type { AnalysisRecord, Meeting, Source, Team } from './meeting';
import type { RevisionDraft } from './revision';

/**
 * 서버(server/jobs.ts)와 화면이 주고받는 AI 작업의 모양.
 * owner는 회의 번호이거나, 아직 회의가 없는 등록 초안의 번호('draft:…')다.
 */
export type JobStep = 'analysis' | 'demo';
export type ReadMode = 'changed' | 'all';
/**
 * AI에 맡기기 전에 지나간 시간. read는 파일·링크 읽기, sketch는 초안 AI, review는 사용자의 초안 검토다.
 * logged는 앞선 작업이 이미 서버 기록에 적은 것이라 화면에만 보인다.
 */
export type EarlierStep = {
  step: 'read' | 'sketch' | 'review';
  ms: number;
  queuedMs?: number;
  logged?: boolean;
};
export type JobRequest = {
  /** 접수 번호. 화면이 정해 보내므로 같은 요청을 두 번 보내도 작업은 하나다. */
  id: string;
  owner: string;
  earlier?: EarlierStep[];
} & (
  | { kind: 'draft'; title: string; teams: Team[]; sources: Source[] }
  | {
      kind: 'meeting';
      /** 화면이 보고 있는 회의. DB가 있으면 서버는 번호와 저장 번호만 확인하고 저장된 회의를 쓴다. */
      meeting: Meeting;
      steps: JobStep[];
      /** 덧붙이는 자료. 분석이 끝나야 회의에 들어간다. */
      added?: Source[];
      /** changed는 덧붙인 자료만 새로 읽기, all은 값만 찾기로 고른 표까지 모두 읽기. 없으면 회의에 정한 대로 읽는다. */
      read?: ReadMode;
      draft?: RevisionDraft;
      free?: boolean;
    }
);
export type JobKey = { id: string; owner: string };

export type JobState = 'queued' | 'running' | 'stopped' | 'conflict' | 'done' | 'canceled';
export type JobRow = {
  key: string;
  label: string;
  state: 'wait' | 'now' | 'done';
  cancelable?: boolean;
  ms?: number;
};
export type JobProblem = { code: string; message: string; step: JobStep | 'draft' };
export type JobOutcome =
  | DemoOutcome
  | { type: 'draft'; agenda: Agenda }
  /** 확인할 변경이 있어 시연 전에 멈췄다. */
  | { type: 'review'; open: number }
  | { type: 'analyzed' };
/** 한 단계의 측정. 원문과 이름은 넣지 않는다. */
export type JobLog = {
  step: string;
  at: string;
  /** 앞선 작업을 기다린 시간과 실제 실행한 시간. */
  queuedMs?: number;
  ms: number;
  size?: number;
  reused?: boolean;
  code: string;
};
export type JobView = JobKey & {
  kind: JobRequest['kind'];
  state: JobState;
  rows: JobRow[];
  /** 먼저 실행할 다른 AI 요청 수. */
  ahead: number;
  /** 접수(또는 재시도)한 뒤 지난 시간. 서버와 화면의 시계가 달라도 맞게 경과로 보낸다. */
  elapsedMs: number;
  problem?: JobProblem;
  /** 분석이 멈춘 곳. 예: 4/5 · 회의록 */
  stopped?: string;
  outcome?: JobOutcome;
  steps: JobStep[];
  /** 아직 회의에 들어가지 않은 덧붙일 자료 수. */
  adding: number;
  /** server면 서버가 DB에 저장하고, browser면 화면이 결과를 받아 저장해야 한다. */
  saves: 'server' | 'browser';
  /** 서버가 마지막으로 저장한 회의의 저장 번호. */
  stamp: number;
  /** 화면이 받아 저장해야 하는 결과의 번호. 없으면 0이다. */
  unsaved: number;
  log: JobLog[];
};
export const isActive = (job?: Pick<JobView, 'state'> | null) =>
  job?.state === 'queued' || job?.state === 'running';
export const canRetry = (job?: Pick<JobView, 'state'> | null) =>
  job?.state === 'stopped' || job?.state === 'conflict';

export const recordOf = (
  m: Pick<Meeting, 'sources'>,
  state: AnalysisRecord['state'],
  rest: Partial<AnalysisRecord> = {}
): AnalysisRecord => ({
  state,
  at: new Date().toISOString(),
  sourceCount: m.sources.length,
  ...rest,
});

const messages: Record<string, string> = {
  login: 'Codex 로그인이 필요합니다. 이 컴퓨터에서 로그인하세요.',
  missing: '서버에서 Codex 실행 파일을 찾지 못했습니다. 설치와 실행 경로를 확인하세요.',
  quota: 'Codex 사용 한도에 도달했습니다. 사용량을 확인하세요.',
  size: '전송 자료가 너무 큽니다. 본문은 18만 자, 전체 요청은 12MB보다 작게 줄이세요.',
  image:
    '이미지는 의견·화면 표시 캡처와 붙인 이미지를 합쳐 PNG·JPG 10장까지 보낼 수 있습니다. 일부를 빼 보세요.',
  invalid:
    'AI가 반환한 화면 연결이나 응답 형식이 유효하지 않습니다. 요구사항을 나눠 다시 시도하세요.',
  provider: 'Codex에서 결과를 받지 못했습니다. 서버와 네트워크 연결을 확인하세요.',
  save: 'AI 결과는 받았지만 저장하지 못했습니다. 다시 시도하면 AI를 부르지 않고 저장만 합니다.',
  restart: '서버가 다시 시작되어 멈췄습니다.',
  conflict:
    '작업하는 동안 다른 창에서 회의 내용이 바뀌었습니다. 바뀐 내용을 덮지 않았습니다. 다시 시도하면 지금 내용을 기준으로 분석합니다.',
  // 접수하지 않은 이유
  active: '이 회의의 다른 AI 작업이 진행 중이거나 결과 저장을 기다리고 있습니다.',
  full: '기다리는 AI 작업이 많습니다. 잠시 뒤 다시 시도하세요.',
  stale: '다른 창에서 변경했습니다. 새로고침 후 다시 시도하세요.',
  unknown: '작업을 찾을 수 없습니다. 서버가 다시 시작되었을 수 있습니다.',
  ended: '이미 끝난 작업입니다. 새로 시작하세요.',
};
/** ask와 실행기가 코드로 알리는 실패. 그 밖의 오류는 메시지를 그대로 보여 준다. */
export const problemCodes = Object.keys(messages).concat('timeout');
export function problemMessage(code: string, task?: AiTask) {
  if (code === 'timeout')
    return (
      `AI 실행이 ${timeLimits[task ?? 'minutes'] / 60000}분 제한 시간을 초과했습니다. ` +
      (task === 'minutes'
        ? '자료를 나누어 덧붙이거나 필요한 부분만 남겨 보세요.'
        : '요청할 화면 수를 줄여 보세요.')
    );
  return messages[code] ?? messages.provider!;
}
