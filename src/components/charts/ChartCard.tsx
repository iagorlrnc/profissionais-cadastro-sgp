import type { ReactNode } from 'react';
import { Card, CardHeader } from '@/components/ui/Card';
import { Skeleton } from '@/components/ui/Spinner';
import { EmptyState } from '@/components/ui/States';
import { BarChart3 } from 'lucide-react';

export function ChartCard({ title, description, loading, empty, children, className, height = 260 }: { title: string; description?: string; loading?: boolean; empty?: boolean; children: ReactNode; className?: string; height?: number }) {
  return (
    <Card className={className}>
      <CardHeader title={title} description={description} />
      <div className="px-3 py-4" style={{ minHeight: height }}>
        {loading ? (
          <div style={{ height }}><Skeleton className="h-full w-full" /></div>
        ) : empty ? (
          <EmptyState icon={<BarChart3 className="h-5 w-5" />} title="Sem dados para exibir" description="Não há registros para os filtros selecionados." />
        ) : (
          <div style={{ height }}>{children}</div>
        )}
      </div>
    </Card>
  );
}
