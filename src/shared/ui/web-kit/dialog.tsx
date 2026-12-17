// 파일 책임: 기본 대화창 세 가지(Dialog·ConfirmDialog·AlertDialog)와 그 포커스 규칙.
// 열린 직후부터 닫힐 때까지 키보드 포커스가 창 밖으로 한 순간도 나가지 않게 한다(Base UI의 focus guard 경유를 막는다).
// 창·버튼 모양은 프로젝트의 shadcn Dialog·Button이 정하고, 여기서는 열림·닫기 정책·포커스·잠금 연결만 맡는다.
// 버튼 기본 문구(닫기·확인·취소·처리 중)와 확인 수명 창(ConfirmationDialog)의 실패·완료 문구는 앱 맨 위의 DialogDefaults 한 곳에서 받는다.
// 화면이 준 문구는 그 창에서만 앞선다.
import { Button } from '@/shared/ui/button';
import {
  DialogClose,
  DialogContent,
  DialogFooter,
  Dialog as DialogRoot,
  DialogTitle,
} from '@/shared/ui/dialog';
import type { CanSendAgain, useConfirmationState } from '@boosterlab/web-kit/dialog';
import {
  confirmationAfterFailure,
  useAcknowledgeBinding,
  useConfirmBinding,
  useDialogBinding,
} from '@boosterlab/web-kit/dialog';
import { createContext, useContext, type ReactNode, type RefObject } from 'react';
import { ButtonProgress } from './pending';

/** 대화창 버튼의 앱 기본 문구. */
export interface DialogLabels {
  readonly close: string;
  readonly confirm: string;
  readonly cancel: string;
}

/** 키트가 제공하는 한국어 문구. 한국어 앱은 이 값을 DialogDefaults에 그대로 넘긴다(공급이 없으면 한국어로 떨어지지 않고 오류가 난다). */
export const defaultDialogLabels: DialogLabels = {
  close: '닫기',
  confirm: '확인',
  cancel: '취소',
};

/** 확인 수명 창(ConfirmationDialog)의 앱 기본 문구. 화면이 같은 이름의 값을 주면 그 창에서만 앞선다. */
export interface ConfirmationDefaults {
  /** 실행 실패(onError가 show로 돌려준 값)의 문구. */
  readonly renderFailure?: (failure: unknown) => ReactNode;
  /** 요청은 끝났고 후속 처리만 실패했을 때 본문 대신 보일 설명. */
  readonly completionMessage?: ReactNode;
  /** 그때 확인 버튼 문구(후속 처리만 다시 한다). */
  readonly retryLabel?: string;
  /**
   * 요청이 이 실패로 끝났을 때 같은 요청을 다시 보내도 되는가(요청이 던진 실패 그대로 받는다).
   * false면 실패 뒤 실행 버튼을 빼고 [닫기]만 남긴다. ConfirmationDialog와 목록 일괄 작업 확인창이 같이 쓴다. 생략하면 늘 다시 시도할 수 있다.
   */
  readonly canSendAgain?: CanSendAgain;
}

const DialogLabelsContext = createContext<DialogLabels | undefined>(undefined);
const ConfirmationDefaultsContext = createContext<ConfirmationDefaults>({});

/**
 * 앱 맨 위에 한 번 두고 대화창 기본 문구 전체를 넘긴다. 이 아래의 Dialog·ConfirmDialog·AlertDialog(폼·목록이 그리는 창 포함)가 이 문구를 쓴다.
 * confirmation을 주면 이 아래 모든 ConfirmationDialog의 실패·완료 문구가 된다(화면마다 같은 값을 넘기지 않는다).
 * 폼 기본 문구(FormDefaults)와 따로 두어, 폼 없이 대화창만 설치한 앱도 이것만으로 쓴다.
 */
export function DialogDefaults({
  labels,
  confirmation = {},
  children,
}: {
  readonly labels: DialogLabels;
  readonly confirmation?: ConfirmationDefaults;
  readonly children: ReactNode;
}) {
  return (
    <DialogLabelsContext.Provider value={labels}>
      <ConfirmationDefaultsContext.Provider value={confirmation}>
        {children}
      </ConfirmationDefaultsContext.Provider>
    </DialogLabelsContext.Provider>
  );
}

/** 앱이 선언한 재전송 판정(DialogDefaults confirmation.canSendAgain). 목록 일괄 작업 확인창도 이것을 쓴다. */
export function useCanSendAgain(): CanSendAgain | undefined {
  return useContext(ConfirmationDefaultsContext).canSendAgain;
}

/** 앱 기본 문구를 읽는다. 공급이 없으면 조용히 다른 언어로 그리지 않고 바로 오류로 알린다. */
function useDialogLabels(part: string): DialogLabels {
  const labels = useContext(DialogLabelsContext);
  if (labels === undefined) throw new Error(`<${part}> requires <DialogDefaults labels> above it`);
  return labels;
}

export interface DialogProps {
  readonly open: boolean;
  readonly title: ReactNode;
  readonly children?: ReactNode;
  /** 창 아래 버튼 자리. */
  readonly footer?: ReactNode;
  /** 닫기 요청(Esc·바깥 클릭·닫기 버튼). 판정은 호출자가 한다. */
  readonly onClose?: () => void;
  /** false면 Esc·바깥 클릭·닫기 버튼으로 닫히지 않는다(확인만 받는 알림, 실행 중). */
  readonly closable?: boolean;
  readonly closeLabel?: string;
  readonly role?: 'dialog' | 'alertdialog';
  /** 닫힌 뒤 포커스를 돌려줄 요소. 없으면 연 요소로 돌아간다. */
  readonly returnFocus?: RefObject<HTMLElement | null>;
  readonly className?: string;
}

/** 기본 대화창. 열리면 첫 입력·버튼에 바로 포커스하고 Tab 순환을 창 안에 가둔다. */
export function Dialog({
  open,
  title,
  children,
  footer,
  onClose,
  closable = true,
  closeLabel,
  role = 'dialog',
  returnFocus,
  className,
}: DialogProps) {
  const labels = useDialogLabels('Dialog');
  const { rootProps, popupRef, popupProps } = useDialogBinding({
    open,
    closable,
    onClose,
    returnFocus,
  });
  return (
    <DialogRoot {...rootProps}>
      {/* 닫기 버튼은 아래 버튼 자리 하나로만 둔다(shadcn 기본 모서리 닫기 버튼을 끈다). 첫 포커스 순서가 창 안 내용부터 시작한다. */}
      <DialogContent
        ref={popupRef}
        role={role}
        {...popupProps}
        showCloseButton={false}
        className={className}
        aria-describedby={undefined}
      >
        <DialogTitle>{title}</DialogTitle>
        {children === undefined ? null : (
          <div data-slot="dialog-body" className="grid gap-3">
            {children}
          </div>
        )}
        {footer === undefined && !closable ? null : (
          <DialogFooter className="items-center">
            {footer}
            {closable && footer === undefined ? (
              <DialogClose render={<Button variant="outline" />}>
                {closeLabel ?? labels.close}
              </DialogClose>
            ) : null}
          </DialogFooter>
        )}
      </DialogContent>
    </DialogRoot>
  );
}

function focusAcknowledgement(button: HTMLButtonElement | null) {
  button?.focus();
}

/** 실행 전 확인. 실행 중(pending)에는 닫기·재실행이 막히고 실행 버튼 안에 스피너가 선다. 승인·취소의 판정은 호출자가 한다. */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
  pending = false,
  returnFocus,
  acknowledge = false,
  closeOnly = false,
}: {
  readonly open: boolean;
  readonly title: ReactNode;
  readonly children?: ReactNode;
  readonly confirmLabel?: string;
  readonly cancelLabel?: string;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
  readonly pending?: boolean;
  readonly returnFocus?: RefObject<HTMLElement | null>;
  /** 같은 창에서 실행 결과를 확인한다. [확인]만 남고 닫기 요청은 막는다. */
  readonly acknowledge?: boolean;
  /** 다시 보내도 같은 결과인 실패 뒤(AfterFailure 'close'). 실행 버튼을 빼고 [닫기]만 남기고 초점을 [닫기]에 둔다. */
  readonly closeOnly?: boolean;
}) {
  const labels = useDialogLabels('ConfirmDialog');
  const binding = useConfirmBinding({ pending, onConfirm, onCancel });
  return (
    <Dialog
      open={open}
      title={title}
      role="alertdialog"
      closable={!acknowledge && binding.closable}
      onClose={binding.cancel}
      returnFocus={returnFocus}
      footer={
        <>
          {!acknowledge && (
            <Button
              // 실행 버튼이 사라지면 초점이 창 밖으로 떨어지지 않게 [닫기]로 옮긴다.
              ref={closeOnly ? focusAcknowledgement : undefined}
              type="button"
              variant="outline"
              disabled={binding.locked}
              onClick={binding.cancel}
            >
              {closeOnly ? labels.close : (cancelLabel ?? labels.cancel)}
            </Button>
          )}
          {(acknowledge || !closeOnly) && (
            <Button
              ref={acknowledge ? focusAcknowledgement : undefined}
              type="button"
              disabled={binding.locked}
              onClick={binding.confirm}
            >
              <ButtonProgress pending={pending}>
                {acknowledge ? labels.confirm : (confirmLabel ?? labels.confirm)}
              </ButtonProgress>
            </Button>
          )}
        </>
      }
    >
      {children}
    </Dialog>
  );
}

/** 확인만 받는 알림(저장 완료 등). Esc·바깥 클릭으로 닫히지 않고, 확인을 연타해도 한 번만 알린다. */
export function AlertDialog({
  open,
  title,
  children,
  confirmLabel,
  onConfirm,
  pending = false,
}: {
  readonly open: boolean;
  readonly title: ReactNode;
  readonly children?: ReactNode;
  readonly confirmLabel?: string;
  readonly onConfirm: () => void;
  /** 확인 뒤 할 일이 진행 중이면 true. 버튼이 잠기고 버튼 안에 스피너가 선다. */
  readonly pending?: boolean;
}) {
  const labels = useDialogLabels('AlertDialog');
  const binding = useAcknowledgeBinding({ open, pending, onConfirm });
  return (
    <Dialog
      open={open}
      title={title}
      role="alertdialog"
      closable={false}
      footer={
        <>
          {/* 잠금은 aria-disabled로 한다. disabled면 포커스가 창 밖으로 떨어진다. */}
          <Button type="button" aria-disabled={pending || undefined} onClick={binding.confirm}>
            <ButtonProgress pending={pending}>{confirmLabel ?? labels.confirm}</ButtonProgress>
          </Button>
        </>
      }
    >
      {children}
    </Dialog>
  );
}

/**
 * 확인 수명의 표현 연결. 오류 분류·실행·대상 결정은 호출자가 소유한다.
 * 실패·완료 문구는 화면 값 → DialogDefaults confirmation 순으로 고른다. 실패 문구가 어디에도 없으면 바로 오류다.
 * 실패 뒤 실행 버튼은 키트(afterFailure)가 정하고, 다시 보내도 되는가는 DialogDefaults confirmation.canSendAgain 한 곳의 판정을 쓴다.
 */
export function ConfirmationDialog<T, F>({
  confirmation,
  renderFailure: screenFailure,
  completionMessage: screenCompletion,
  retryLabel: screenRetry,
  ...props
}: {
  readonly confirmation: ReturnType<typeof useConfirmationState<T, F>>;
  /** 생략하면 DialogDefaults confirmation.renderFailure. */
  readonly renderFailure?: (failure: F) => ReactNode;
  /** 요청은 끝났고 후속 처리만 남았을 때의 설명과 재시도 버튼 문구. 생략하면 DialogDefaults confirmation의 값. */
  readonly completionMessage?: ReactNode;
  readonly retryLabel?: string;
} & Omit<Parameters<typeof ConfirmDialog>[0], 'open' | 'pending' | 'onConfirm' | 'onCancel'>) {
  const defaults = useContext(ConfirmationDefaultsContext);
  const renderFailure = screenFailure ?? defaults.renderFailure;
  if (renderFailure === undefined)
    throw new Error(
      '<ConfirmationDialog> requires renderFailure or <DialogDefaults confirmation> above it'
    );
  const completionMessage = screenCompletion ?? defaults.completionMessage;
  const retryLabel = screenRetry ?? defaults.retryLabel;
  const { state, covered, confirm, close } = confirmation;
  // 화면을 떠난 뒤 실패하면 앱이 "무슨 작업의 어떤 실패"인지 알리도록, 제목과 이 창의 실패 문구를 실행에 넘긴다.
  // 떠난 뒤의 실패는 onError를 거치지 않은 원래 실패라 이 창의 문구 함수에 그대로 넘긴다.
  const action =
    typeof props.title === 'string'
      ? { label: props.title, describe: (failure: unknown) => renderFailure(failure as F) }
      : undefined;
  return (
    <ConfirmDialog
      {...props}
      confirmLabel={
        state.kind === 'open' && state.completed
          ? (retryLabel ?? props.confirmLabel)
          : props.confirmLabel
      }
      open={state.kind === 'open' && !covered}
      pending={state.kind === 'open' && state.pending}
      // 실패 뒤 실행 버튼은 키트가 정한다(완료 처리만 실패면 다시 시도, 요청 실패는 앱 판정 canSendAgain).
      closeOnly={confirmationAfterFailure(state, defaults.canSendAgain) === 'close'}
      onConfirm={() => void confirm(action)}
      onCancel={close}
    >
      {state.kind === 'open' && state.completed && completionMessage !== undefined
        ? completionMessage
        : props.children}
      {state.kind === 'open' && state.failure !== undefined && (
        <p role="alert" className="text-destructive">
          {renderFailure(state.failure)}
        </p>
      )}
    </ConfirmDialog>
  );
}
