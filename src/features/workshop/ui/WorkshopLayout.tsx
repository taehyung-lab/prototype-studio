import { Button } from '@/shared/ui/button';
import type { ReactNode } from 'react';
import { ArrowLeft, AudioLines, FolderClosed } from 'lucide-react';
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
          <AudioLines size={29} strokeWidth={2.3} />
          Prototype Studio
        </div>
        <span className="room">
          <FolderClosed size={15} />
          회의 작업실
        </span>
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
