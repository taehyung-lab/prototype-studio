import { useRef, useState } from 'react';
import { BookOpenText, X } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import type { CoverageRow } from '../../model/demo-coverage';

/** 시연이 알려 준 지금 보이는 화면. areas는 그 화면과 공통 메뉴에 있는 위치 이름이다. */
export type ShownScreen = { title: string; areas: string[] };

/**
 * 시연 옆에서 여닫는 근거. 지금 보이는 화면에 연결된 요구사항과 원문 줄만 보여 준다.
 * 작은 화면에서는 아래에서 올라오는 패널로 열리고, 닫으면 누르던 버튼으로 돌아간다.
 */
export function ScreenEvidence({
  shown,
  rows,
  view,
}: {
  shown: ShownScreen;
  rows: CoverageRow[];
  view: (key: string, index: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const here = rows.filter((r) => r.areas.some((area) => shown.areas.includes(area)));
  function close() {
    setOpen(false);
    toggle.current?.focus({ preventScroll: true });
  }
  return (
    <>
      <div className="evidence-bar">
        <Button
          ref={toggle}
          size="sm"
          variant="outline"
          aria-expanded={open}
          aria-controls="screen-evidence"
          onClick={() => (open ? close() : setOpen(true))}
        >
          <BookOpenText />이 화면 근거 {here.length}
        </Button>
        <span>{shown.title}</span>
      </div>
      {open && (
        <section
          id="screen-evidence"
          className="screen-evidence"
          aria-label="이 화면 근거"
          onKeyDown={(e) => {
            if (e.key !== 'Escape') return;
            e.stopPropagation();
            close();
          }}
        >
          <div className="line">
            <b>{shown.title}</b>
            <Button size="icon-sm" variant="ghost" aria-label="근거 닫기" autoFocus onClick={close}>
              <X />
            </Button>
          </div>
          {!here.length && <p>이 화면에 연결된 요구사항이 없습니다.</p>}
          {here.map((r) => (
            <article key={r.id}>
              <p>
                <strong>{r.id}</strong> {r.text}
              </p>
              <small>
                {r.status} · {r.operation}
              </small>
              {r.evidence.map((e) => (
                <blockquote key={e.ref}>
                  <cite>{e.ref}</cite> {e.line}
                </blockquote>
              ))}
              {!r.evidence.length && <p className="missing">연결된 원문이 없습니다.</p>}
              <Button
                size="sm"
                variant="ghost"
                className="link"
                onClick={() => {
                  // 작은 화면에서는 패널이 시연을 덮으므로 닫고 보여 준다.
                  if (window.matchMedia('(max-width: 820px)').matches) close();
                  view(
                    r.id,
                    r.areas.findIndex((area) => shown.areas.includes(area))
                  );
                }}
              >
                화면에서 보기
              </Button>
            </article>
          ))}
        </section>
      )}
    </>
  );
}
