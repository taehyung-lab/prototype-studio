// 파일 책임: 필드 라벨·설명·오류의 배치를 제공하고 패키지 접근성 연결을 사용한다.
/** 필드의 라벨·설명·오류 접근성 구조를 렌더한다. 번역·필수 판정·스타일은 소비자가 제공한다. */
import type { ReactNode } from 'react';
import { formFieldFeedback } from '@boosterlab/web-kit/form';

export interface FieldControlProps {
  readonly id: string;
  readonly 'aria-describedby'?: string;
  readonly 'aria-invalid': boolean;
}

/** 설명과 첫 표시 오류를 입력에 연결하고 오류 슬롯을 제공한다. */
export function FieldFeedback({
  id,
  message,
  describedBy = [],
  errorClassName,
  children,
}: {
  readonly id: string;
  readonly message?: string;
  readonly describedBy?: readonly string[];
  readonly errorClassName: string;
  readonly children: (control: FieldControlProps, error: ReactNode) => ReactNode;
}) {
  const { errorId, control } = formFieldFeedback(id, message, describedBy);
  return children(
    control,
    message === undefined ? null : (
      <p id={errorId} role="alert" className={errorClassName}>
        {message}
      </p>
    )
  );
}

/**
 * 단일 입력/묶음 라벨과 설명 위치를 유지하면서 공통 오류 슬롯으로 연결한다.
 * `notice`(칸 아래 안내)는 설명 뒤·오류 앞에 두고, 입력의 aria-describedby에 설명·안내·오류 순서로 들어간다.
 */
export function FieldFrame({
  id,
  label,
  required,
  description,
  notice,
  descriptionPosition = 'afterControl',
  labelTarget = 'control',
  message,
  classes,
  children,
}: {
  readonly id: string;
  readonly label: string;
  readonly required: boolean;
  readonly description?: string;
  /** 칸 아래 안내(예: 다시 연 값 중 지금 선택지에 없어 비운 값). 오류와 달리 입력을 무효로 표시하지 않는다. */
  readonly notice?: string;
  readonly descriptionPosition?: 'afterLabel' | 'afterControl';
  readonly labelTarget?: 'control' | 'group';
  readonly message?: string;
  readonly classes: {
    readonly root: string;
    readonly label: string;
    readonly required: string;
    readonly description: string;
    /** 칸 아래 안내의 클래스. 없으면 설명과 같은 모양이다. */
    readonly notice?: string;
    readonly error: string;
  };
  readonly children: (control: FieldControlProps, labelId: string) => ReactNode;
}) {
  const labelId = `${id}-label`;
  const descriptionId = description === undefined ? undefined : `${id}-description`;
  const noticeId = notice === undefined ? undefined : `${id}-notice`;
  const labelText = (
    <>
      {label}
      {required ? (
        <span aria-hidden="true" data-slot="field-required" className={classes.required}>
          *
        </span>
      ) : null}
    </>
  );
  const descriptionNode =
    description === undefined ? null : (
      <p id={descriptionId} className={classes.description}>
        {description}
      </p>
    );
  return (
    <FieldFeedback
      id={id}
      message={message}
      describedBy={[descriptionId, noticeId].filter(
        (value): value is string => value !== undefined
      )}
      errorClassName={classes.error}
    >
      {(control, error) => (
        <div data-slot="form-field" className={classes.root}>
          {labelTarget === 'group' ? (
            <span id={labelId} className={classes.label}>
              {labelText}
            </span>
          ) : (
            <label id={labelId} className={classes.label} htmlFor={id}>
              {labelText}
            </label>
          )}
          {descriptionPosition === 'afterLabel' ? descriptionNode : null}
          {children(control, labelId)}
          {descriptionPosition === 'afterControl' ? descriptionNode : null}
          {notice === undefined ? null : (
            <p
              id={noticeId}
              data-slot="field-notice"
              className={classes.notice ?? classes.description}
            >
              {notice}
            </p>
          )}
          {error}
        </div>
      )}
    </FieldFeedback>
  );
}
