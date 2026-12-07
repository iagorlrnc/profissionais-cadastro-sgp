import { GraduationCap } from 'lucide-react';
import { cn } from '@/utils/cn';

export function BrandMark({ className }: { className?: string }) {
  return (
    <div className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-brand-800 text-white', className)}>
      <GraduationCap className="h-5 w-5" aria-hidden />
    </div>
  );
}
