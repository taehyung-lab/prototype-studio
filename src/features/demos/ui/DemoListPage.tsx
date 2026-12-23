import { useState } from 'react';
import { WorkshopLayout } from '@/features/workshop';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { versionName } from '../model/demo';
import { useCreateDemo, useDemoList } from '../model/use-demos';
import { useMaterials } from '../model/use-materials';
import { countText, workText } from '../model/work-text';
import { DemoMaterials } from './DemoMaterials';
import './demos.css';

/** 자료를 넣으면 바로 시연을 만들기 시작한다. 아래에는 만든 시연이 있다. */
export function DemoListPage({ open }: { open: (id: string) => void }) {
  const [title, setTitle] = useState('');
  const materials = useMaterials();
  const create = useCreateDemo();
  const list = useDemoList();
  return (
    <WorkshopLayout>
      <header>
        <div>
          <h1>자료로 시연 만들기</h1>
          <p>
            자료를 넣으면 정리본과 눌러 볼 수 있는 시연을 함께 만듭니다. 글과 그림은 로그인된
            Codex로 보냅니다.
          </p>
        </div>
      </header>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate({ title, collect: materials.collect }, { onSuccess: ({ id }) => open(id) });
        }}
      >
        <label>
          제목
          <Input
            value={title}
            maxLength={100}
            placeholder="비우면 첫 자료의 이름"
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <DemoMaterials materials={materials} />
        {create.error && <p role="alert">{create.error.message}</p>}
        <div className="tools end">
          <Button
            type="submit"
            disabled={
              materials.empty || !!materials.unread || !!materials.reading || create.isPending
            }
          >
            {create.isPending ? '등록하는 중' : '시연 만들기'}
          </Button>
        </div>
      </form>
      <section aria-label="만든 시연">
        <h2>만든 시연</h2>
        {list.error && <p role="alert">{list.error.message}</p>}
        {list.data?.length === 0 && <p>아직 만든 시연이 없습니다.</p>}
        <ul className="demo-materials">
          {list.data?.map((d) => {
            const latest = d.versions.at(-1);
            return (
              <li key={d.id}>
                <span>
                  <b>{d.title}</b> {latest && versionName(latest)}
                  <br />
                  {d.work && d.work.state !== 'done'
                    ? workText(d.work)
                    : latest && countText(latest.counts)}
                </span>
                <Button variant="outline" onClick={() => open(d.id)}>
                  열기
                </Button>
              </li>
            );
          })}
        </ul>
      </section>
    </WorkshopLayout>
  );
}
