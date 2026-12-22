import type { Layout } from '../../src/features/workshop/model/ai-schema';

/**
 * 검사용 가상 예매 시연. AI가 돌려주는 응답과 같은 형식이며 단위 검사와 화면 검사가 함께 쓴다.
 * 공연·이름·번호는 모두 지어낸 값이다.
 */
export const bookingPoints = [
  { id: 'R1', text: '검색 조건을 고르고 예매번호 일부나 세미콜론으로 여러 건을 조회한다.' },
  { id: 'R2', text: '예매를 등록하면 목록과 상세에서 같은 건을 확인한다.' },
  { id: 'R3', text: '같은 공연·회차에는 같은 좌석을 두 번 등록할 수 없다.' },
  { id: 'R4', text: '재발권 이력은 같은 예매라도 모두 남긴다.' },
  { id: 'R5', text: '재발권하면 기존 표를 무효로 바꾼다.' },
  { id: 'R6', text: '화면을 옮겨도 선택한 공연과 회차를 유지한다.' },
];
const column = (
  id: string,
  label: string,
  type: 'text' | 'number' | 'date' | 'select' | 'auto',
  rest: { options?: string[]; required?: boolean; list?: boolean } = {}
) => ({ id, label, type, options: [], required: true, list: true, ...rest });

export function bookingLayout(): Layout {
  return {
    summary: '예매 목록과 등록, 상세를 연결',
    html: `<header data-common="menu"><strong>예매 관리</strong><nav aria-label="업무 메뉴"><button data-go="list">예매 목록</button><button data-go="register">예매 등록</button><button data-go="history">재발권 이력</button></nav><div data-context="all"></div></header>
<section data-screen="list"><h1>예매 목록</h1><div data-list="bookings"></div></section>
<section data-screen="detail"><h1>예매 상세</h1><div data-detail="bookings"></div></section>
<section data-screen="register"><h1>예매 등록</h1><p>공통 메뉴에서 고른 공연과 회차가 먼저 채워집니다.</p><div data-register="bookings"></div></section>
<section data-screen="history"><h1>재발권 이력</h1><div data-list="reissues"></div></section>`,
    css: 'h1{font-size:22px;margin:0 0 16px}',
    work: {
      context: [
        { column: 'show', label: '공연' },
        { column: 'round', label: '회차' },
      ],
      contextPoints: ['R6'],
      tables: [
        {
          id: 'bookings',
          title: '예매',
          columns: [
            column('no', '예매번호', 'auto'),
            column('show', '공연', 'text'),
            column('round', '회차', 'text'),
            column('seat', '좌석', 'text'),
            column('name', '예매자', 'text'),
            column('state', '상태', 'select', { options: ['결제 완료', '입금 대기', '취소'] }),
            column('memo', '메모', 'text', { required: false, list: false }),
          ],
          rows: [
            ['A-1001', '별빛 정원', '1회차 10/01 19:00', '1층 A1', '김하늘', '결제 완료', ''],
            ['A-1002', '별빛 정원', '1회차 10/01 19:00', '1층 A2', '이바다', '입금 대기', ''],
            ['B-2003', '별빛 정원', '2회차 10/02 19:00', '1층 B7', '박노을', '결제 완료', ''],
            ['B-2004', '바다의 노래', '1회차 10/05 15:00', '1층 A1', '김하늘', '취소', '일정 변경'],
          ],
          points: ['R2'],
          search: {
            columns: ['no', 'name', 'seat'],
            required: true,
            match: '부분',
            multiple: true,
            empty: '조건에 맞는 예매가 없습니다.',
            points: ['R1'],
          },
          register: { label: '등록', points: ['R2'] },
          unique: [
            {
              columns: ['show', 'round', 'seat'],
              message: '이 회차에 이미 예매된 좌석입니다.',
              assumed: false,
              points: ['R3'],
            },
          ],
        },
        {
          id: 'reissues',
          title: '재발권 이력',
          columns: [
            column('no', '예매번호', 'text'),
            column('show', '공연', 'text'),
            column('round', '회차', 'text'),
            column('at', '재발권일', 'date'),
            column('reason', '사유', 'text'),
          ],
          rows: [
            ['A-1001', '별빛 정원', '1회차 10/01 19:00', '2026-09-20', '분실'],
            ['A-1001', '별빛 정원', '1회차 10/01 19:00', '2026-09-25', '훼손'],
          ],
          points: ['R4'],
          search: null,
          register: null,
          unique: [],
        },
      ],
    },
    unsupported: [{ point: 'R5', note: '재발권 처리로 기존 표를 무효로 바꾸는 동작' }],
  };
}
