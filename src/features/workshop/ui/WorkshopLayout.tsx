import { Link } from '@tanstack/react-router';
import { Button } from '@/shared/ui/button';
import type { ReactNode } from 'react';
import { ArrowLeft, AudioLines, House } from 'lucide-react';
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
        <Link className="brand" to="/meetings" aria-label="Prototype Studio 홈">
          <AudioLines size={29} strokeWidth={2.3} />
          Prototype Studio
        </Link>
        <Link className="room" to="/meetings">
          <House size={15} />홈
        </Link>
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
