/**
 * AI 요청 하나의 한도. 묶음 나누기, 시연 입력, 서버의 마지막 검사가 모두 이 값을 쓴다.
 * 글은 JSON으로 바꾼 뒤의 크기로 잰다. 탭과 따옴표는 두 글자가 된다.
 */
export const promptLimit = 180000;
/** 지시문 몫을 뺀 요청 글의 크기. */
export const requestLimit = 165000;
export const requestBytes = 12000000;
export const imageLimit = 10;
export const imageBytes = 10000000;
/** JSON 문자열 안에서 차지하는 글자 수(바깥 따옴표 제외). */
export const sentSize = (text: string) => JSON.stringify(text).length - 2;
