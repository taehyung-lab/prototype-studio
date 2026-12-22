// jsdom은 타입을 배포하지 않는다. 여기서 쓰는 부분만 적는다.
declare module 'jsdom' {
  export class JSDOM {
    constructor(
      html?: string,
      options?: { runScripts?: 'dangerously'; pretendToBeVisual?: boolean }
    );
    readonly window: Window & typeof globalThis;
  }
}
