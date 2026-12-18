import { Button } from '@/shared/ui/button';
import type { ReactNode } from 'react';
import { ArrowLeft, Layers } from 'lucide-react';
import './workshop.css';
export function WorkshopLayout({
  back,
  label = '회의 목록',
  children,
  wide = false,
}: {
  back?: () => void;
  label?: string;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <div className="ws">
      <nav>
        <div className="brand">
          <Layers size={23} />
          Prototype Studio
        </div>
        <span>로컬 시연 · Codex 선택 사용</span>
      </nav>
      <main className={wide ? 'wide' : ''}>
        {back && (
          <Button variant="ghost" className="back" onClick={back}>
            <ArrowLeft size={16} />
            {label}
          </Button>
        )}
        {children}
      </main>
    </div>
  );
}
