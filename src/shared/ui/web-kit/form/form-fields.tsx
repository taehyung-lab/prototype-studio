// 파일 책임: 칸 하나의 입력 부품(Field·Text·TextArea·Select·Choice·Checkbox·File·Array)과 선택지 지연·실패 자리. 모두 form-context의 같은 편집 상태를 읽는다.
import {
  useFormFieldBinding,
  useFormChoiceBinding,
  useFormArrayAddIssue,
  formTextBinding,
  useOptionsRetryFocus,
  formFileBinding,
  FormArrayField,
  type FormArrayAddIssue,
  type FormArrayRows,
  type FormFileValue,
} from '@boosterlab/web-kit/form';
import { treeLeaves } from '@boosterlab/web-kit';
import { useSelector } from '@tanstack/react-form';
import { Choice as ChoiceInput, type ChoiceNode, type ChoiceProps } from '../choice';
import {
  useEffect,
  useState,
  type HTMLAttributes,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { cn } from 'cn';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { CheckboxLabel } from '../checkbox-label';
import { SelectBox } from '../select-box';
import { Textarea } from '@/shared/ui/textarea';
import { FieldFrame, type FieldControlProps } from './field';
import { errorClass, useFormContext, useFormFieldContext } from './form-context';

/** 필드 하나의 공통 속성. */
export interface FormFieldProps {
  readonly name: string;
  readonly label: string;
  readonly description?: string;
  /** 칸 아래 안내. 설명 뒤·오류 앞에 보이고 입력의 aria-describedby에 들어간다. 입력을 무효로 표시하지 않는다. */
  readonly notice?: string;
  /** 고칠 수 없는 칸. 오류도 숨긴다. */
  readonly disabled?: boolean;
  /**
   * 표 머리·줄 제목이 이미 칸 이름을 보이면 true. 라벨은 화면에서 숨기고 화면 낭독기에만 남긴다.
   * 칸 이름(접근 이름)·필수·설명·안내·오류 연결은 그대로다. 옆 칸과 높이를 맞추는 배치는 프로젝트가 정한다.
   */
  readonly labelHidden?: boolean;
}

/** 입력을 바꿔 끼울 때 render 함수가 받는 연결. 값·검증·오류·focus id는 키트가 맡는다. */
export interface FormControl<V = unknown> extends FieldControlProps {
  readonly name: string;
  readonly value: V;
  readonly change: (value: V, onApplied?: () => void) => void;
  readonly blur: () => void;
  readonly disabled: boolean;
  readonly 'aria-required': boolean;
}
/** 라벨·필수 별표·설명·오류·aria를 칸 하나에 연결하고 입력은 children이 그린다(F5: 입력을 바꿔도 검증은 남는다). */
export function Field<V = unknown>({
  name,
  label,
  description,
  notice,
  disabled = false,
  labelHidden = false,
  labelTarget = 'control',
  children,
}: FormFieldProps & {
  /** 입력이 라벨 요소로 이름 지을 수 없는 묶음이면 'group'. */
  readonly labelTarget?: 'control' | 'group';
  readonly children: (control: FormControl<V>, labelId: string) => ReactNode;
}) {
  const { editor, formatError } = useFormFieldContext();
  const binding = useFormFieldBinding(editor, name, disabled);
  // 줄 추가를 거절한 칸이면(Form.Array checkAdd) 그 문구가 칸 오류 자리에 선다.
  const addIssue = useFormArrayAddIssue(name);
  const isRequired = binding.required;
  if (!binding.visible) return null;
  return (
    <editor.form.Field name={name}>
      {(field) => (
        <FieldFrame
          id={editor.fieldId(name)}
          label={label}
          description={description}
          notice={notice}
          required={isRequired}
          labelTarget={labelTarget}
          message={
            disabled
              ? undefined
              : formatError(addIssue === undefined ? field.state.meta.errors : [addIssue])
          }
          classes={labelHidden ? hiddenLabelFieldClasses : fieldClasses}
        >
          {(control, labelId) =>
            children(
              {
                ...control,
                name,
                value: field.state.value as V,
                change: (value, onApplied) => binding.change(value, field.handleChange, onApplied),
                blur: field.handleBlur,
                disabled,
                'aria-required': isRequired,
              },
              labelId
            )
          }
        </FieldFrame>
      )}
    </editor.form.Field>
  );
}

/** 선택 칸의 선택지 지연·실패 자리. Choice와 Select가 같은 모양·문구·재시도 버튼을 쓰고, onRetry가 없으면 다시 시도 버튼을 그리지 않는다. */
function OptionsState({
  status,
  labelId,
  control,
  onRetry,
}: {
  readonly status: Exclude<OptionsStatus, 'ready'>;
  readonly labelId: string | undefined;
  readonly control: HTMLAttributes<HTMLDivElement>;
  readonly onRetry: ((event: MouseEvent<HTMLButtonElement>) => void) | undefined;
}) {
  const { copy, renderFailure } = useFormContext();
  const failureText = status === 'loading' ? undefined : renderFailure(status.failure, 'options');
  return (
    <div
      {...control}
      role="group"
      tabIndex={-1}
      aria-labelledby={labelId}
      className={optionsStateClass}
    >
      {status === 'loading' ? (
        <span role="status" className="text-muted-foreground">
          {copy.loading}
        </span>
      ) : failureText === null ? null : (
        <span role="alert" className="flex flex-wrap items-center gap-2 text-destructive">
          {failureText ?? copy.optionsFailed}
          {onRetry === undefined ? null : (
            <Button type="button" variant="outline" size="sm" onClick={onRetry}>
              {copy.retry}
            </Button>
          )}
        </span>
      )}
    </div>
  );
}

/** 선택지 재시도에 성공해 입력이 새로 그려지면, 재시도 버튼이 사라지며 잃은 포커스를 그 입력으로 돌려준다(Select의 triggerRef와 같은 보장). */
function FocusAfterRetry({
  id,
  focus,
}: {
  readonly id: string | undefined;
  readonly focus: (node: HTMLElement | null) => void;
}) {
  useEffect(() => {
    focus(id === undefined ? null : document.getElementById(id));
  });
  return null;
}

/**
 * 칸 값 중 준비된 전체 선택지(nodes)에 없는 값의 수. 저장 폼은 그 값을 표시·검증·제출에서 빼므로(useFormChoiceBinding)
 * 앱 문구(choiceCleared)가 있으면 칸 아래에 알린다. 받는 중·실패·서버 검색이면 nodes가 없어 0이다.
 */
function useMissingChoiceCount(name: string, nodes: readonly ChoiceNode[] | undefined): number {
  const { editor } = useFormFieldContext();
  const value = useSelector(editor.form.store, () => editor.form.getFieldValue(name as never));
  if (nodes === undefined) return 0;
  const known = new Set(treeLeaves(nodes));
  const values = Array.isArray(value)
    ? value
    : value === undefined || value === null || value === ''
      ? []
      : [value];
  return values.filter((item) => !known.has(String(item))).length;
}

/**
 * 폼 검증·필수 표시·오류 초점을 같은 선택 입력에 연결한다. 전체 선택지(nodes)가 준비되면 그 밖의 값은 표시·제출에서 빼고,
 * 앱 문구(choiceCleared)가 있으면 칸 아래에 뺀 수를 알린다. 빈 선택지는 앱 기본 빈 안내(noOptions, 칸의 emptyMessage가 앞섬)를 보인다.
 */
export function Choice({
  name,
  description,
  notice,
  labelHidden,
  status = 'ready',
  onRetry,
  ...props
}: FormFieldProps &
  Omit<ChoiceProps, 'value' | 'onValueChange'> & {
    readonly status?: OptionsStatus;
    readonly onRetry?: () => void;
  }) {
  const { editor, copy } = useFormFieldContext();
  const fullNodes = status === 'ready' && props.search === undefined ? props.nodes : undefined;
  useFormChoiceBinding(editor, name, fullNodes);
  const missing = useMissingChoiceCount(name, fullNodes);
  const retry = useOptionsRetryFocus(onRetry);
  return (
    <Field<ChoiceProps['value']>
      name={name}
      label={props.label}
      description={description}
      notice={notice ?? (missing > 0 ? copy.choiceCleared?.(missing) : undefined)}
      disabled={props.disabled}
      labelHidden={labelHidden}
      labelTarget={status === 'ready' ? 'control' : 'group'}
    >
      {({ value, change, blur, ...control }, labelId) => {
        if (status === 'ready')
          return (
            <>
              <ChoiceInput
                emptyMessage={copy.noOptions}
                {...props}
                {...control}
                value={value}
                onValueChange={change}
                onBlur={blur}
              />
              <FocusAfterRetry id={control.id} focus={retry.inputRef} />
            </>
          );
        return (
          <OptionsState
            status={status}
            labelId={labelId}
            control={control}
            onRetry={onRetry === undefined ? undefined : retry.onRetry}
          />
        );
      }}
    </Field>
  );
}

/**
 * 한 줄 문자열 입력. maxLength는 길어지는 편집만 거부한다(한글 조합 커밋이 maxLength를 넘겨도 꼬리를 자르지 않고 받지 않는다).
 * 서버가 준 초과 초기값은 줄이는 편집을 막지 않는다. showCount면 글자 수를 보인다.
 */
export function Text({
  type = 'text',
  placeholder,
  autoComplete,
  autoFocus,
  inputMode,
  acceptEdit,
  maxLength,
  showCount = false,
  onKeyDown,
  controlClassName,
  ...field
}: FormFieldProps & {
  readonly type?:
    | 'text'
    | 'email'
    | 'password'
    | 'tel'
    | 'date'
    | 'time'
    | 'number'
    | 'url'
    | 'search';
  readonly placeholder?: string;
  readonly autoComplete?: string;
  readonly autoFocus?: boolean;
  readonly inputMode?: 'numeric' | 'decimal' | 'text' | 'tel' | 'email';
  /**
   * 타이핑·붙여넣기·삭제로 만들어진 다음 글자를 폼에 반영할지 정한다(false면 반영하지 않고 칸은 이전 값을 보인다).
   * 예: 숫자만 받는 칸 `(next) => /^\d*$/.test(next)`. 무엇을 받을지는 프로젝트 값이고, 저장 검증은 schema가 맡는다.
   */
  readonly acceptEdit?: (next: string) => boolean;
  readonly maxLength?: number;
  readonly showCount?: boolean;
  readonly onKeyDown?: (event: KeyboardEvent) => void;
  /** 입력 칸 자체의 크기·모양(기본 클래스 뒤에 합친다). 라벨·오류·접근성 연결은 바꾸지 않는다. */
  readonly controlClassName?: string;
}) {
  const { copy } = useFormFieldContext();
  return (
    <Field<string> {...field}>
      {({ value, change, blur, ...control }) => {
        const textBinding = formTextBinding(value, maxLength, change);
        const text = textBinding.value;
        return (
          <>
            <Input
              {...control}
              className={controlClassName}
              type={type}
              placeholder={placeholder}
              autoComplete={autoComplete}
              autoFocus={autoFocus}
              inputMode={inputMode}
              maxLength={maxLength}
              onKeyDown={onKeyDown}
              value={text}
              onBlur={blur}
              onChange={(event) => {
                const next = event.target.value;
                if (acceptEdit?.(next) !== false) textBinding.change(next);
              }}
            />
            {showCount && maxLength !== undefined ? (
              <p className={countClass} aria-live="polite">
                {copy.count(text.length, maxLength)}
              </p>
            ) : null}
          </>
        );
      }}
    </Field>
  );
}

/** 여러 줄 문자열 입력. maxLength 규칙은 Text와 같다. */
export function TextArea({
  placeholder,
  rows,
  maxLength,
  showCount = false,
  ...field
}: FormFieldProps & {
  readonly placeholder?: string;
  readonly rows?: number;
  readonly maxLength?: number;
  readonly showCount?: boolean;
}) {
  const { copy } = useFormFieldContext();
  return (
    <Field<string> {...field}>
      {({ value, change, blur, ...control }) => {
        const textBinding = formTextBinding(value, maxLength, change);
        const text = textBinding.value;
        return (
          <>
            <Textarea
              {...control}
              placeholder={placeholder}
              rows={rows}
              maxLength={maxLength}
              value={text}
              onBlur={blur}
              onChange={(event) => {
                const next = event.target.value;
                textBinding.change(next);
              }}
            />
            {showCount && maxLength !== undefined ? (
              <p className={countClass} aria-live="polite">
                {copy.count(text.length, maxLength)}
              </p>
            ) : null}
          </>
        );
      }}
    </Field>
  );
}
/** 선택지 상태. 서버에서 받는 선택지는 준비되기 전 입력 대신 상태 묶음이 선다. */
export type OptionsStatus = 'ready' | 'loading' | { readonly failure: unknown };

/**
 * 문자열 값 하나 고르기. 빈 선택지(placeholder)는 값이 비었을 때만 둔다(필수 선택을 고른 뒤 다시 비우는 길을 두지 않는다).
 * onChange는 사용자가 고른 직후에만 부른다. 원본 교체로 바뀐 값에는 부르지 않는다. 함께 비울 칸은 useSaveForm의 clearOnChange로 선언한다.
 * Form.Choice와 같은 규칙: 준비된 선택지(status 'ready')에 없는 문자열 값은 빈 칸으로 보이고 검증·제출에서 빠지며(원본 값은 남는다),
 * 앱 문구(choiceCleared)가 있으면 칸 아래에 알린다. 받는 중·실패 동안은 값을 그대로 둔다. 빈 선택지는 열린 목록에 빈 안내를 보인다.
 */
export function Select({
  options,
  placeholder,
  status = 'ready',
  onRetry,
  onChange,
  controlClassName,
  ...field
}: FormFieldProps & {
  readonly options: readonly { readonly value: string; readonly label: string }[];
  readonly placeholder?: string;
  readonly status?: OptionsStatus;
  readonly onRetry?: () => void;
  readonly onChange?: (value: string) => void;
  /** 입력 칸 자체의 크기·모양(기본 클래스 뒤에 합친다). 라벨·오류·접근성 연결은 바꾸지 않는다. */
  readonly controlClassName?: string;
}) {
  const { editor, copy } = useFormFieldContext();
  const retry = useOptionsRetryFocus(onRetry);
  // 문자열 값만 선택지에 맞춰 정리한다(값 타입이 다른 칸은 손대지 않는다).
  const stringValue = useSelector(
    editor.form.store,
    () => typeof editor.form.getFieldValue(field.name as never) === 'string'
  );
  const fullNodes = status === 'ready' && stringValue ? options : undefined;
  useFormChoiceBinding(editor, field.name, fullNodes, '');
  const missing = useMissingChoiceCount(field.name, fullNodes);
  return (
    <Field<unknown>
      {...field}
      notice={field.notice ?? (missing > 0 ? copy.choiceCleared?.(missing) : undefined)}
      labelTarget={status === 'ready' ? 'control' : 'group'}
    >
      {({ value, change, blur, ...control }, labelId) => {
        // 준비된 선택지에 없는 값은 빈 칸으로 보인다(제출에서도 빠진다).
        const selected = value === null || value === undefined || missing > 0 ? '' : String(value);
        if (status !== 'ready') {
          return (
            <OptionsState
              key="state"
              status={status}
              labelId={labelId}
              control={{
                id: control.id,
                'aria-describedby': control['aria-describedby'],
                'aria-invalid': control['aria-invalid'],
              }}
              onRetry={onRetry === undefined ? undefined : retry.onRetry}
            />
          );
        }
        const { name, disabled, ...trigger } = control;
        return (
          <SelectControl
            key="control"
            name={name}
            disabled={disabled}
            trigger={trigger}
            triggerRef={retry.inputRef}
            className={controlClassName}
            value={selected}
            options={options}
            placeholder={placeholder ?? copy.choose}
            emptyMessage={copy.noOptions}
            onBlur={blur}
            onValueChange={(next) => change(next, () => onChange?.(next))}
          />
        );
      }}
    </Field>
  );
}

/**
 * Form.Select의 입력(shadcn Select). 값이 비었을 때만 placeholder를 보이고 선택지에는 빈 값을 두지 않는다(필수 선택을 고른 뒤 다시 비우는 길을 두지 않는다).
 * 칸을 떠난 판정(blur)은 트리거에서 팝업으로 포커스가 옮겨 갈 때는 하지 않고, 팝업이 닫힌 뒤 칸 밖으로 나갈 때만 한다.
 */
function SelectControl({
  name,
  disabled,
  trigger,
  triggerRef,
  className,
  value,
  options,
  placeholder,
  emptyMessage,
  onBlur,
  onValueChange,
}: {
  readonly name: string;
  readonly disabled: boolean;
  readonly trigger: Omit<FieldControlProps, never> & { readonly 'aria-required': boolean };
  readonly triggerRef: (node: HTMLElement | null) => void;
  readonly className?: string;
  readonly value: string;
  readonly options: readonly { readonly value: string; readonly label: string }[];
  readonly placeholder: string;
  readonly emptyMessage: string;
  readonly onBlur: () => void;
  readonly onValueChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <SelectBox
      {...trigger}
      ref={triggerRef}
      className={cn('w-full', className)}
      name={name}
      disabled={disabled}
      options={options}
      placeholder={placeholder}
      emptyMessage={emptyMessage}
      value={value === '' ? null : value}
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) onBlur();
      }}
      onBlur={() => (open ? undefined : onBlur())}
      onValueChange={(next) => {
        if (typeof next === 'string') onValueChange(next);
      }}
    />
  );
}

/** boolean 값 하나. 라벨이 체크박스 옆에 붙는다. onChange는 사용자가 바꾼 직후에만 부른다. */
export function Checkbox({
  onChange,
  ...field
}: Omit<FormFieldProps, 'notice' | 'labelHidden'> & {
  readonly onChange?: (checked: boolean) => void;
}) {
  const { editor, formatError } = useFormFieldContext();
  const binding = useFormFieldBinding(editor, field.name, field.disabled === true);
  const id = editor.fieldId(field.name);
  if (!binding.visible) return null;
  return (
    <editor.form.Field name={field.name}>
      {(state) => {
        const message = field.disabled ? undefined : formatError(state.state.meta.errors);
        return (
          <div data-slot="form-field" className="grid content-start gap-2">
            <CheckboxLabel
              label={field.label}
              id={id}
              name={field.name}
              disabled={field.disabled}
              aria-invalid={message !== undefined}
              aria-describedby={message === undefined ? undefined : `${id}-error`}
              checked={state.state.value === true}
              onBlur={state.handleBlur}
              onCheckedChange={(checked) => {
                binding.change(checked, state.handleChange, () => onChange?.(checked));
              }}
            />
            {message === undefined ? null : (
              <p id={`${id}-error`} role="alert" className={errorClass}>
                {message}
              </p>
            )}
          </div>
        );
      }}
    </editor.form.Field>
  );
}

/**
 * 파일 하나 고르기. 값은 FormFileValue이고 지금 파일 이름을 상태에서 그린다(네이티브 입력은 다시 그려지면 비므로 근거로 쓰지 않는다).
 * 선택 창을 열었다 취소해도 값은 그대로다. 지우는 길은 제거 버튼 하나다(실수로 연 창 때문에 이미 있는 파일을 잃지 않는다).
 * 다른 칸 오류·재마운트·대화창·저장 실패 뒤에도 고른 File은 폼 값에 그대로 남는다. 업로드는 프로젝트 save가 한다.
 */
export function FileField({ accept, ...field }: FormFieldProps & { readonly accept?: string }) {
  const { copy } = useFormFieldContext();
  return (
    <Field<FormFileValue> {...field}>
      {({ value, change, blur, ...control }) => {
        const file = formFileBinding(value, change);
        const name = file.name;
        const nameId = `${control.id}-file`;
        const describedBy = [control['aria-describedby'], name === undefined ? undefined : nameId]
          .filter(Boolean)
          .join(' ');
        return (
          <div className="flex flex-wrap items-center gap-2">
            <Input
              {...control}
              className="w-auto"
              aria-describedby={describedBy === '' ? undefined : describedBy}
              // 고른 파일이 사라지면(제거·초기화) 네이티브 입력도 비우도록 다시 만든다.
              key={file.inputKey}
              type="file"
              accept={accept}
              onBlur={blur}
              onChange={(event) => {
                file.select(event.target.files?.[0]);
              }}
            />
            {name === undefined ? null : (
              <>
                <span id={nameId} className="text-sm">
                  {name}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={field.disabled}
                  onClick={file.remove}
                >
                  {copy.removeFile}
                </Button>
              </>
            )}
          </div>
        );
      }}
    </Field>
  );
}
/**
 * 배열 하나의 줄과 목록 전체 오류 문구. 목록 전체 오류(최소·최대 줄 수 위반, 서버가 배열 이름으로 거절한 오류)는
 * 칸 오류처럼 폼의 formatError를 거친 문구(`message`)로 받는다. 원본 오류 값은 화면에 넘기지 않는다.
 */
export type FormArrayRowsView<TItem> = Omit<FormArrayRows<TItem>, 'errors'> & {
  /** 목록 전체 오류 문구. 없으면 undefined. */
  readonly message: string | undefined;
};

/**
 * 줄을 늘리고 줄이는 배열 입력(FormArrayField)을 이 폼에 연결한다. 줄의 모양과 문구는 children이 그린다.
 * `add`를 주면 [추가] 버튼은 `rows.add`를 쓴다(상한·추가 전 검사 checkAdd·거절 칸 오류와 초점·새 줄 첫 입력칸 초점은 키트가 맡는다).
 * 줄 안 글자 칸의 Enter는 앱 설정(FormDefaults arrayRowEnter)을 따른다. 'add'면 줄들을 감싼 요소가 그 Enter를 받는다.
 */
export function ArrayField({
  name,
  minItems,
  maxItems,
  add,
  checkAdd,
  children,
}: {
  readonly name: string;
  readonly minItems?: number;
  readonly maxItems?: number;
  /** 새 줄 하나를 끝에 더하는 일(예: `() => appendRow(editor.form, name, 빈줄())`). */
  readonly add?: () => unknown;
  /** 추가 전 업무 검사. 거절이면 오류를 보일 칸과 문구를 돌려준다. */
  readonly checkAdd?: (items: readonly never[]) => FormArrayAddIssue | undefined;
  readonly children: (rows: FormArrayRowsView<never>) => ReactNode;
}) {
  const { editor, arrayRowEnter, formatError } = useFormFieldContext();
  const binding = useFormFieldBinding(editor, name);
  if (!binding.visible) return null;
  return (
    <FormArrayField
      form={editor.form}
      name={name as never}
      minItems={minItems}
      maxItems={maxItems}
      add={add}
      checkAdd={checkAdd as never}
      rowEnter={arrayRowEnter}
    >
      {({ errors, ...rows }: FormArrayRows<unknown>) => {
        const content = (children as unknown as (rows: FormArrayRowsView<unknown>) => ReactNode)({
          ...rows,
          message: formatError(errors),
        });
        // 새 줄 초점 범위와 'add' 정책의 Enter가 필요할 때만 감싼다(그 밖의 배열은 DOM을 바꾸지 않는다).
        return add === undefined && arrayRowEnter !== 'add' ? (
          content
        ) : (
          <div data-slot="form-array" className="contents" {...rows.scope}>
            {content}
          </div>
        );
      }}
    </FormArrayField>
  );
}
// 칸 표시 클래스. 색·모양은 프로젝트 shadcn 테마 토큰이 정하고, 바깥 여백(margin)은 두지 않는다(결정 0007, 검사 G110).
const fieldClasses = {
  root: 'grid content-start gap-2',
  label: 'flex items-center gap-1 text-sm leading-none font-medium',
  required: 'text-destructive',
  description: 'text-sm text-muted-foreground',
  notice: 'text-sm text-muted-foreground',
  error: 'text-sm text-destructive',
};
// labelHidden 칸: 라벨은 화면 낭독기에만 남는다(접근 이름 유지).
const hiddenLabelFieldClasses = { ...fieldClasses, label: 'sr-only' };
const countClass = 'text-right text-xs text-muted-foreground';
const optionsStateClass = 'flex min-h-8 flex-wrap items-center gap-2 text-sm';
