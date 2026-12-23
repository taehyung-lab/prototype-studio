import { useState } from 'react';
import { X } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Textarea } from '@/shared/ui/textarea';
import { materialAccept, materialCounts, type Materials } from '../model/use-materials';

/** 파일, 링크, 글로 자료를 넣는다. 읽은 수와 읽지 못한 것을 바로 보인다. */
export function DemoMaterials({ materials: m }: { materials: Materials }) {
  const [link, setLink] = useState('');
  return (
    <div className="stack" aria-busy={!!m.reading}>
      <label className="upload">
        파일 <small>기획안 JSON, 시안 그림, 문서</small>
        <Input
          type="file"
          multiple
          disabled={!!m.reading}
          accept={materialAccept}
          onChange={(e) => {
            void m.addFiles([...(e.target.files ?? [])]);
            e.target.value = '';
          }}
        />
      </label>
      <div className="tools">
        <Input
          aria-label="노션·피그마 링크"
          placeholder="노션·피그마 링크"
          value={link}
          disabled={!!m.reading}
          onChange={(e) => setLink(e.target.value)}
        />
        <Button
          type="button"
          variant="outline"
          disabled={!!m.reading || !link.trim()}
          onClick={() => void m.addLink(link.trim()).then((ok) => ok && setLink(''))}
        >
          링크 읽기
        </Button>
      </div>
      <label>
        회의 요약
        <Textarea value={m.text} onChange={(e) => m.setText(e.target.value)} />
      </label>
      {m.reading && <p role="status">{m.reading} 읽는 중</p>}
      {m.failed.map((x) => (
        <p role="alert" key={x}>
          {x}
        </p>
      ))}
      {m.linkNotice && !m.reading && (
        <p role={m.linkNotice.failed ? 'alert' : 'status'}>{m.linkNotice.text}</p>
      )}
      <ul className="demo-materials" aria-label="읽은 자료">
        {m.files.map((x, i) => (
          <li key={'f' + i}>
            <span>
              <b>{x.name}</b> {materialCounts(x)}
              {x.gaps?.map((gap) => (
                <small key={gap}>{gap}</small>
              ))}
            </span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={x.name + ' 빼기'}
              onClick={() => m.removeFile(i)}
            >
              <X />
            </Button>
          </li>
        ))}
        {m.linked.map((x, i) => (
          <li key={'l' + i}>
            <span>
              <b>{x.name}</b>{' '}
              {x.image ? '화면 그림' : x.body ? x.body.length.toLocaleString() + '자' : '읽지 못함'}
              {x.gaps?.map((gap) => (
                <small key={gap}>{gap}</small>
              ))}
            </span>
            {!x.image && !x.body && x.link && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!!m.reading}
                onClick={() => void m.addLink(x.link!, x)}
              >
                다시 읽기
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={x.name + ' 빼기'}
              onClick={() => m.removeLinked(i)}
            >
              <X />
            </Button>
          </li>
        ))}
      </ul>
      {m.long.map((name) => (
        <p role="status" key={name}>
          {name}: 글이 매우 길어 만드는 시간이 크게 늘어납니다. 다국어 사전이나 목록이면 빼고
          진행하세요.
        </p>
      ))}
      {m.unread > 0 && (
        <p role="alert">읽지 못한 링크가 {m.unread}개 있습니다. 다시 읽거나 뺀 뒤 진행하세요.</p>
      )}
      {!!link.trim() && !m.reading && <p>링크 칸의 주소는 아직 읽지 않았습니다.</p>}
    </div>
  );
}
