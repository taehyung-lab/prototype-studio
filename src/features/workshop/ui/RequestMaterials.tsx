import { useImperativeHandle, useMemo, useState, type Ref } from 'react';
import { X } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Textarea } from '@/shared/ui/textarea';
import { guessKind, type Material, type Source } from '../model/meeting';
import type { ReadTime } from '../model/use-read-time';
import { timeText } from '../model/work-times';
import { materialSources } from '../model/use-registration';
import { MaterialAreas } from './MaterialAreas';
import { SourceKindSelect } from './SourceKindSelect';
import {
  materialAccept,
  useRequestMaterials,
  type PendingLink,
} from '../model/use-request-materials';

/** 보내기 전에 부른다. 링크 칸에 추가하지 않은 주소가 있으면 '링크 추가'와 같은 방법으로 읽는다. */
export type MaterialsHandle = { readPendingLink: () => Promise<PendingLink> };
const kindNames = { image: '이미지', document: '문서', link: '링크' };

/**
 * 회의 등록·시연 만들기·수정 요청에 붙일 자료(파일·링크)를 고르고 목록을 보여 준다.
 * withKind(회의 등록)면 문서마다 자료 종류(합의서·개발 기획 등)를 고르고 본문을 보고 고칠 수 있다.
 */
export function RequestMaterials({
  materials,
  change,
  withKind = false,
  round = 1,
  known = [],
  onReading,
  readTime,
  ref,
}: {
  materials: Material[];
  change: (update: (prev: Material[]) => Material[]) => void;
  withKind?: boolean;
  round?: number;
  /** 이미 등록한 회의 자료. 같은 링크를 다시 읽을 때 내용이 같으면 더하지 않는다. */
  known?: Source[];
  onReading?: (value: boolean) => void;
  /** 읽느라 기다린 시간을 모으는 곳. AI 작업을 맡길 때 함께 넘긴다. */
  readTime: ReadTime;
  ref?: Ref<MaterialsHandle>;
}) {
  const [link, setLink] = useState('');
  const { busy, notice, addFiles, addLink } = useRequestMaterials(change, round, [
    ...known,
    ...materials,
  ]);
  const sources = useMemo(() => materialSources(materials), [materials]);
  async function read<T>(work: Promise<T>) {
    onReading?.(true);
    const started = Date.now();
    try {
      return await work;
    } finally {
      readTime.add(Date.now() - started);
      onReading?.(false);
    }
  }
  async function addTyped() {
    if (!(await read(addLink(link.trim())))) return false;
    setLink('');
    return true;
  }
  useImperativeHandle(ref, () => ({
    readPendingLink: async () => (!link.trim() ? '' : (await addTyped()) ? 'read' : 'invalid'),
  }));
  return (
    <div className="stack attachments" aria-busy={busy}>
      <b>자료 {materials.length}개</b>
      {materials.map((item, i) => (
        <div className="attachment" key={i}>
          {item.image && <img alt={item.name + ' 미리보기'} src={item.image} />}
          <span className="grow">
            <small>{kindNames[item.kind]}</small> <span>{item.name}</span>
            {item.kind === 'link' && (
              <small>
                본문 없음{' '}
                {item.link && (
                  <Button
                    type="button"
                    size="sm"
                    disabled={busy}
                    variant="outline"
                    onClick={() => void read(addLink(item.link!, item))}
                  >
                    다시 읽기
                  </Button>
                )}
              </small>
            )}
            {item.gaps?.map((gap) => (
              <small key={gap}>{gap}</small>
            ))}
            {withKind && item.kind === 'document' && (
              // AI에 보내기 전에 문서 본문을 보고 뺄 부분을 지울 수 있다.
              <details>
                <summary>본문 보기·고치기</summary>
                <Textarea
                  aria-label={item.name + ' 본문'}
                  value={item.body ?? ''}
                  onChange={(e) =>
                    change((prev) =>
                      prev.map((row, j) =>
                        j === i ? { ...row, body: e.target.value, edited: true } : row
                      )
                    )
                  }
                />
              </details>
            )}
            {withKind && item.kind === 'document' && (
              <MaterialAreas
                source={sources[i]!}
                change={(lookup) =>
                  change((prev) => prev.map((row, j) => (j === i ? { ...row, lookup } : row)))
                }
              />
            )}
          </span>
          {withKind && item.kind === 'document' && (
            <SourceKindSelect
              label={item.name + ' 자료 종류'}
              value={item.sourceKind ?? (item.link ? '기타' : guessKind(item.name))}
              onChange={(sourceKind) =>
                change((prev) => prev.map((row, j) => (j === i ? { ...row, sourceKind } : row)))
              }
            />
          )}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={item.name + ' 빼기'}
            onClick={() => change((prev) => prev.filter((_, j) => j !== i))}
          >
            <X />
          </Button>
        </div>
      ))}
      <label className="upload">
        자료 파일 <small>피그마에서 내보낸 PNG·JPG, 문서</small>
        <Input
          type="file"
          multiple
          disabled={busy}
          accept={materialAccept}
          onChange={(e) => {
            void read(addFiles([...(e.target.files ?? [])]));
            e.target.value = '';
          }}
        />
      </label>
      <div className="tools">
        <Input
          aria-label="자료 링크"
          placeholder="피그마·노션 등 링크"
          value={link}
          disabled={busy}
          onChange={(e) => setLink(e.target.value)}
        />
        <Button
          type="button"
          variant="outline"
          disabled={busy || !link.trim()}
          onClick={() => void addTyped()}
        >
          링크 추가
        </Button>
      </div>
      {busy && <p role="status">자료를 읽고 있습니다.</p>}
      {!busy && readTime.readMs > 0 && (
        <p>자료 읽기에 {timeText(readTime.readMs)} 걸렸습니다. AI에 보내기 전의 시간입니다.</p>
      )}
      {notice && <p role={notice.failed ? 'alert' : 'status'}>{notice.text}</p>}
    </div>
  );
}
