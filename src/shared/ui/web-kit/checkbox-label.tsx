import type { ComponentProps, ReactNode } from 'react';
import { cn } from 'cn';
import { Checkbox } from '@/shared/ui/checkbox';
import { Label } from '@/shared/ui/label';

export type CheckboxLabelProps = Omit<
  ComponentProps<typeof Checkbox>,
  'nativeButton' | 'render'
> & {
  /** 체크박스 옆 글자. 체크박스의 이름이 되고, 눌러도 체크가 바뀐다. */
  readonly label: ReactNode;
  /** 글자 묶음(label)의 모양. 체크박스 모양은 className으로 준다. */
  readonly labelClassName?: string;
};

/**
 * 체크박스와 그 옆 글자 한 묶음. 글자를 눌러도 체크가 바뀌고, 사용할 수 있으면 손 모양 커서를 보인다.
 * 체크박스 자체(button)가 id를 받아 라벨 연결·오류 포커스가 보이는 요소로 간다. `Form.Checkbox`도 이 부품을 쓴다.
 * 폼 값이 boolean 하나가 아닌 칸(예: 체크와 함께 다른 값을 바꾸는 칸)은 `Form.Field`의 control을 이 부품에 건다.
 */
export function CheckboxLabel({
  label,
  labelClassName,
  id,
  disabled,
  ...checkbox
}: CheckboxLabelProps) {
  return (
    <Label
      htmlFor={id}
      className={cn('font-normal', !disabled && 'cursor-pointer', labelClassName)}
    >
      <Checkbox
        {...checkbox}
        id={id}
        disabled={disabled}
        nativeButton
        render={<button type="button" />}
      />
      {label}
    </Label>
  );
}
