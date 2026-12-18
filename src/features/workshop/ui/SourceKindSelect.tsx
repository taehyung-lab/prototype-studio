import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { sourceKinds, type SourceKind } from '../model/meeting';

/** 자료 종류 고르기. 합의서로 고른 자료의 줄만 합의 근거가 되므로 파일마다 바꿀 수 있어야 한다. */
export function SourceKindSelect({
  label,
  value,
  onChange,
}: {
  label: string;
  value: SourceKind;
  onChange: (kind: SourceKind) => void;
}) {
  return (
    <Select value={value} onValueChange={(kind) => kind && onChange(kind)}>
      <SelectTrigger aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {sourceKinds.map((kind) => (
          <SelectItem key={kind} value={kind}>
            {kind}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
