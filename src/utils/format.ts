const dateFmt = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC' });
const dateTimeFmt = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
const numberFmt = new Intl.NumberFormat('pt-BR');

/** AAAA-MM-DD → DD/MM/AAAA (sem deslocamento de fuso) */
export function formatDate(v: string | null | undefined) {
  if (!v) return '—';
  const iso = v.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return v;
  const [y, m, d] = iso.split('-').map(Number);
  return dateFmt.format(new Date(Date.UTC(y, m - 1, d)));
}

export function formatDateTime(v: string | null | undefined) {
  if (!v) return '—';
  return dateTimeFmt.format(new Date(v));
}

export const formatNumber = (n: number | null | undefined) => numberFmt.format(n ?? 0);

export function formatMonth(ym: string) {
  const [y, m] = ym.split('-').map(Number);
  return new Intl.DateTimeFormat('pt-BR', { month: 'short', year: '2-digit', timeZone: 'UTC' })
    .format(new Date(Date.UTC(y, m - 1, 1)))
    .replace('.', '');
}

export function displayPhone(v: string | null | undefined) {
  const d = (v ?? '').replace(/\D/g, '');
  if (!d) return '—';
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  return d;
}

export function displayCpf(v: string | null | undefined) {
  const d = (v ?? '').replace(/\D/g, '');
  if (d.length !== 11) return '—';
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
}

export function displayCep(v: string | null | undefined) {
  const d = (v ?? '').replace(/\D/g, '');
  if (d.length !== 8) return d || '—';
  return `${d.slice(0, 5)}-${d.slice(5)}`;
}
