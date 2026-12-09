import { useQuery } from '@tanstack/react-query';
import { Search, X } from 'lucide-react';
import { Input, Select } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { useLookups, useMunicipios, useUfs } from '@/hooks/useLookups';
import { fetchAllInstitutions } from '@/services/institutions';
import { fetchNetworks } from '@/services/networks';
import type { ProfessionalFilters } from '@/types';
import { useState } from 'react';

export type FilterField = 'rede' | 'search' | 'period' | 'municipio' | 'entidade' | 'escolaridade' | 'situacao' | 'tipo_vinculo' | 'ativos';

interface FiltersBarProps {
  value: ProfessionalFilters;
  onChange: (v: ProfessionalFilters) => void;
  fields: FilterField[];
}

export function useInstitutionOptions(enabled = true) {
  return useQuery({ queryKey: ['institutions', 'options'], queryFn: fetchAllInstitutions, staleTime: 5 * 60 * 1000, enabled });
}

function Label({ children }: { children: string }) {
  return <span className="mb-1 block text-xs font-medium text-slate-500">{children}</span>;
}

export function FiltersBar({ value, onChange, fields }: FiltersBarProps) {
  const { options } = useLookups();
  const institutions = useInstitutionOptions(fields.includes('entidade'));
  const networks = useQuery({ queryKey: ['networks'], queryFn: fetchNetworks, enabled: fields.includes('rede'), staleTime: 5 * 60 * 1000 });
  const ufs = useUfs();
  const [uf, setUf] = useState<string>(value.municipio ? value.municipio.slice(0, 2) : '');
  const municipios = useMunicipios(uf ? Number(uf) : null);
  const set = (patch: Partial<ProfessionalFilters>) => onChange({ ...value, ...patch });
  const has = (f: FilterField) => fields.includes(f);
  const active = Object.entries(value).some(([, v]) => v !== undefined && v !== '' && v !== false);

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6">
      {has('rede') && (
        <label>
          <Label>Rede de ensino</Label>
          <Select value={value.rede ?? ''} onChange={(e) => set({ rede: e.target.value })}>
            <option value="">Todas as redes</option>
            {networks.data?.map((n) => <option key={n.id} value={n.id}>{n.sigla.toUpperCase()} · {n.nome}</option>)}
          </Select>
        </label>
      )}
      {has('search') && (
        <label className="sm:col-span-2">
          <Label>Pesquisar</Label>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input className="pl-9" placeholder="Nome, CPF ou protocolo" value={value.search ?? ''} onChange={(e) => set({ search: e.target.value })} />
          </div>
        </label>
      )}
      {has('period') && (
        <>
          <label>
            <Label>Cadastrado de</Label>
            <Input type="date" value={value.created_from ?? ''} max={value.created_to || undefined} onChange={(e) => set({ created_from: e.target.value })} />
          </label>
          <label>
            <Label>Até</Label>
            <Input type="date" value={value.created_to ?? ''} min={value.created_from || undefined} onChange={(e) => set({ created_to: e.target.value })} />
          </label>
        </>
      )}
      {has('municipio') && (
        <>
          <label>
            <Label>UF</Label>
            <Select value={uf} onChange={(e) => { setUf(e.target.value); set({ municipio: '' }); }}>
              <option value="">Todas</option>
              {ufs.data?.map((u) => <option key={u.code} value={String(u.code)}>{u.sigla}</option>)}
            </Select>
          </label>
          <label>
            <Label>Município</Label>
            <Select value={value.municipio ?? ''} disabled={!uf} onChange={(e) => set({ municipio: e.target.value })}>
              <option value="">{uf ? 'Todos' : 'Selecione a UF'}</option>
              {municipios.data?.map((m) => <option key={m.code} value={String(m.code)}>{m.nome}</option>)}
            </Select>
          </label>
        </>
      )}
      {has('entidade') && (
        <label className="sm:col-span-2">
          <Label>Instituição / lotação</Label>
          <Select value={value.entidade ?? ''} onChange={(e) => set({ entidade: e.target.value })}>
            <option value="">Todas</option>
            {institutions.data?.map((i) => <option key={i.id} value={i.co_entidade}>{i.nome ? `${i.nome} — ` : ''}{i.co_entidade}</option>)}
          </Select>
        </label>
      )}
      {has('escolaridade') && (
        <label>
          <Label>Escolaridade</Label>
          <Select value={value.escolaridade ?? ''} onChange={(e) => set({ escolaridade: e.target.value })}>
            <option value="">Todas</option>
            {options('nivel_escolaridade').map((o) => <option key={o.code} value={String(o.code)}>{o.description}</option>)}
          </Select>
        </label>
      )}
      {has('situacao') && (
        <label>
          <Label>Situação do vínculo</Label>
          <Select value={value.situacao ?? ''} onChange={(e) => set({ situacao: e.target.value })}>
            <option value="">Todas</option>
            {options('situacao_vinculo').map((o) => <option key={o.code} value={String(o.code)}>{o.description}</option>)}
          </Select>
        </label>
      )}
      {has('tipo_vinculo') && (
        <label>
          <Label>Tipo de vínculo</Label>
          <Select value={value.tipo_vinculo ?? ''} onChange={(e) => set({ tipo_vinculo: e.target.value })}>
            <option value="">Todos</option>
            {options('tipo_vinculo').map((o) => <option key={o.code} value={String(o.code)}>{o.description}</option>)}
          </Select>
        </label>
      )}
      {has('ativos') && (
        <label className="flex items-end gap-2 pb-2 text-sm text-slate-700">
          <input type="checkbox" className="h-4 w-4 accent-brand-700" checked={!!value.ativos} onChange={(e) => set({ ativos: e.target.checked })} />
          Somente com vínculo ativo
        </label>
      )}
      {active && (
        <div className="flex items-end">
          <Button variant="ghost" size="sm" icon={<X className="h-3.5 w-3.5" />} onClick={() => { setUf(''); onChange({}); }}>Limpar filtros</Button>
        </div>
      )}
    </div>
  );
}

/** Remove chaves vazias para envio ao backend */
export function cleanFilters(f: ProfessionalFilters): ProfessionalFilters {
  return Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined && v !== '' && v !== false)) as ProfessionalFilters;
}
