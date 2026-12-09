import { StrictMode, useState } from 'react';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { AuthProvider } from '@/hooks/useAuth';
import { PortalProvider } from '@/hooks/usePortal';
import type { Portal } from '@/lib/portal';
import App from './App';

/** Aplicação cliente (React Router) montada pelo Next.js para o portal do subdomínio */
export default function SpaRoot({ portal }: { portal: Portal }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: (count, error) => count < 2 && !/permission|JWT|não autorizado/i.test(String((error as Error)?.message)),
            refetchOnWindowFocus: false,
            staleTime: 30_000,
          },
        },
      }),
  );
  const panel = portal.kind === 'superadmin' || portal.kind === 'consultor';
  const basePath = 'basePath' in portal ? portal.basePath : undefined;

  return (
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <PortalProvider portal={portal}>
          <BrowserRouter basename={basePath}>
            {panel ? (
              <AuthProvider>
                <App />
              </AuthProvider>
            ) : (
              <App />
            )}
            <Toaster position="top-right" richColors closeButton toastOptions={{ duration: 4500 }} />
          </BrowserRouter>
        </PortalProvider>
      </QueryClientProvider>
    </StrictMode>
  );
}
