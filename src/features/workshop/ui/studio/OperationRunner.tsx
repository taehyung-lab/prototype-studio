import { useEffect, useRef } from 'react';
import type { Version } from '../../model/meeting';
import { casesOf } from '../../model/demo-coverage';
import { prototypeHtml } from '../../model/prototype';
import type { OperationResult } from '../../model/work-rules';

/**
 * 화면 밖에 같은 시연을 하나 더 열어 규칙마다 실제로 조작해 본다. 개발자가 보고 있는 시연의 입력과 자료는 건드리지 않는다.
 * 답이 없으면 빈 결과를 돌려주어 '조작 미확인'으로 남긴다.
 */
export function OperationRunner({
  v,
  done,
}: {
  v: Version;
  done: (results: OperationResult[]) => void;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    const late = setTimeout(() => done([]), 10000);
    function receive(e: MessageEvent) {
      if (e.source !== frame.current?.contentWindow || !Array.isArray(e.data?.operated)) return;
      clearTimeout(late);
      done(e.data.operated);
    }
    window.addEventListener('message', receive);
    return () => {
      clearTimeout(late);
      window.removeEventListener('message', receive);
    };
  });
  return (
    <iframe
      ref={frame}
      className="operation-runner"
      sandbox="allow-scripts"
      title="조작 확인용 시연"
      aria-hidden
      inert
      srcDoc={prototypeHtml(v, 'view')}
      onLoad={() => frame.current?.contentWindow?.postMessage({ operate: casesOf(v) }, '*')}
    />
  );
}
