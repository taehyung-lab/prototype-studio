// 시연 검증과 화면 비교는 브라우저의 DOMParser를 쓴다. 서버에서도 같은 코드를 쓰도록 jsdom의 것을 넣는다.
import { JSDOM } from 'jsdom';

globalThis.DOMParser ??= new JSDOM('').window.DOMParser;
