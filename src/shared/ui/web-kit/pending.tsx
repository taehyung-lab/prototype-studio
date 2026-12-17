// 파일 책임: 진행 중 표시 마크업의 유일한 자리. 버튼 안 표시(ButtonProgress)와 화면 전체 덮개의 큰 회전 표시가 이 파일을 쓴다.
// 회전 모양은 프로젝트의 shadcn Spinner가 정하고, 여기서는 낭독기 연결(상태 영역·숨긴 문구)만 맡는다.
import { Spinner as SpinnerIcon } from '@/shared/ui/spinner';
import type { ReactNode } from 'react';

/** 회전 표시 하나. 문구는 부르는 쪽이 둔다(낭독기에는 숨김). shadcn Spinner의 기본 상태 역할·이름은 끈다. */
export function Spinner({ large = false }: { readonly large?: boolean }) {
  return (
    <SpinnerIcon
      aria-hidden="true"
      role={undefined}
      aria-label={undefined}
      data-size={large ? 'large' : undefined}
      className={large ? 'size-8' : undefined}
    />
  );
}

/** 진행 중 표시 단독 부품(프로젝트가 직접 배치할 때). 앱의 버튼 동작은 버튼 안 표시(ButtonProgress)를 쓴다. label은 화면 낭독기에만 읽히는 문구다. */
export function Pending({ label }: { readonly label: string }) {
  return (
    <span
      role="status"
      data-slot="pending"
      className="inline-flex items-center text-muted-foreground"
    >
      <Spinner />
      <span className="sr-only">{label}</span>
    </span>
  );
}

/**
 * 진행 중인 버튼 안의 표시: 글자 앞에 스피너만 둔다. 키트는 낭독용 숨김 문구·상태 영역을 정하지 않는다(프로젝트가 알맞게 표현한다).
 * 버튼은 진행 중 클릭되지 않아야 하며 그 잠금(disabled·aria-disabled)은 부르는 쪽이 정한다. 버튼의 접근성 이름은 바뀌지 않는다.
 */
export function ButtonProgress({
  pending,
  children,
}: {
  readonly pending: boolean;
  readonly children: ReactNode;
}) {
  return (
    <>
      {pending ? (
        <span data-icon="inline-start" className="inline-flex items-center">
          <Spinner />
        </span>
      ) : null}
      {children}
    </>
  );
}
