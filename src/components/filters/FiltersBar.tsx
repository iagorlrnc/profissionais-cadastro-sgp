import { Fragment, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Search, X } from 'lucide-react';
import { Input, Select } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/hooks/useAuth';
import { useLookups, useMunicipios, useUfs } from '@/hooks/useLookups';
import { fetchAllInstitutions } from '@/services/institutions';
import { fetchNetwork, fetchNetworks } from '@/services/networks';
import type { ProfessionalFilters } from '@/types';
import { cn } from '@/utils/cn';

export type FilterField = 'rede' | 'search' | 'period' | 'municipio' | 'entidade' | 'dependencia' | 'escolaridade' | 'situacao' | 'tipo_vinculo' | 'ativos';

interface FiltersBarProps {
  value: ProfessionalFilters;
  onChange: (v: ProfessionalFilters) => void;
  fields: FilterField[];
  columns?: 6 | 7;
}

export function useInstitutionOptions(enabled = true) {
  return useQuery({ queryKey: ['institutions', 'options'], queryFn: fetchAllInstitutions, staleTime: 5 * 60 * 1000, enabled });
}

function Label({ children }: { children: string }) {
  return <span className="mb-1 block text-xs font-medium text-slate-500">{children}</span>;
}

export function FiltersBar({ value, onChange, fields, columns = 6 }: FiltersBarProps) {
  const { isSuperadmin, networkId } = useAuth();
  const { options } = useLookups();
  const has = (f: FilterField) => fields.includes(f);
  const hasMunicipio = has('municipio');
  // No painel do consultor a UF é fixa à rede vinculada; o campo de seleção de UF aparece só para o superadmin
  const showUf = isSuperadmin;
  const institutions = useInstitutionOptions(has('entidade'));
  const networks = useQuery({ queryKey: ['networks'], queryFn: fetchNetworks, enabled: has('rede'), staleTime: 5 * 60 * 1000 });
  const network = useQuery({ queryKey: ['network', networkId], queryFn: () => fetchNetwork(networkId!), enabled: hasMunicipio && !showUf && !!networkId, staleTime: 5 * 60 * 1000 });
  const ufs = useUfs(hasMunicipio && showUf);
  const [uf, setUf] = useState<string>(value.municipio ? value.municipio.slice(0, 2) : '');
  const ufCode = showUf ? (uf ? Number(uf) : null) : (network.data?.uf_code ?? null);
  const municipios = useMunicipios(hasMunicipio ? ufCode : null);
  const munLoading = (!showUf && network.isLoading) || municipios.isLoading;
  const munError = (!showUf && network.isError) || municipios.isError;
  const set = (patch: Partial<ProfessionalFilters>) => onChange({ ...value, ...patch });
  const active = Object.entries(value).some(([, v]) => v !== undefined && v !== '' && v !== false);

  const renderField = (field: FilterField, index: number) => {
    switch (field) {
      case 'rede':
        return (
          <label key="rede">
            <Label>Rede de ensino</Label>
            <Select value={value.rede ?? ''} onChange={(e) => set({ rede: e.target.value })}>
              <option value="">Todas as redes</option>
              {networks.data?.map((n) => <option key={n.id} value={n.id}>{n.sigla.toUpperCase()} · {n.nome}</option>)}
            </Select>
          </label>
        );
      case 'search':
        return (
          <label key="search" className={index === fields.length - 1 ? 'col-span-full' : 'sm:col-span-2'}>
            <Label>Pesquisar</Label>
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input className="pl-9" placeholder="Nome, CPF ou protocolo" value={value.search ?? ''} onChange={(e) => set({ search: e.target.value })} />
            </div>
          </label>
        );
      case 'period':
        return (
          <Fragment key="period">
            <label>
              <Label>Cadastrado de</Label>
              <Input type="date" value={value.created_from ?? ''} max={value.created_to || undefined} onChange={(e) => set({ created_from: e.target.value })} />
            </label>
            <label>
              <Label>Até</Label>
              <Input type="date" value={value.created_to ?? ''} min={value.created_from || undefined} onChange={(e) => set({ created_to: e.target.value })} />
            </label>
          </Fragment>
        );
      case 'municipio':
        return (
          <Fragment key="municipio">
            {showUf && (
              <label>
                <Label>UF</Label>
                <Select value={uf} onChange={(e) => { setUf(e.target.value); set({ municipio: '' }); }}>
                  <option value="">Todas</option>
                  {ufs.data?.map((u) => <option key={u.code} value={String(u.code)}>{u.sigla}</option>)}
                </Select>
              </label>
            )}
            <label>
              <Label>Município</Label>
              <Select
                value={value.municipio ?? ''}
                disabled={!ufCode || munLoading || munError}
                onChange={(e) => set({ municipio: e.target.value })}
              >
                <option value="">
                  {showUf && !ufCode ? 'Selecione a UF' : munLoading ? 'Carregando…' : munError ? 'Erro ao carregar' : 'Todos'}
                </option>
                {municipios.data?.map((m) => <option key={m.code} value={String(m.code)}>{m.nome}</option>)}
              </Select>
            </label>
          </Fragment>
        );
      case 'entidade':
        return (
          <label key="entidade" className="sm:col-span-2">
            <Label>Instituição / lotação</Label>
            <Select value={value.entidade ?? ''} onChange={(e) => set({ entidade: e.target.value })}>
              <option value="">Todas</option>
              {institutions.data?.map((i) => <option key={i.id} value={i.co_entidade}>{i.nome ? `${i.nome} — ` : ''}{i.co_entidade}</option>)}
            </Select>
          </label>
        );
      case 'dependencia':
        return (
          <label key="dependencia">
            <Label>Dependência administrativa</Label>
            <Select value={value.dependencia ?? ''} onChange={(e) => set({ dependencia: e.target.value })}>
              <option value="">Todas</option>
              <option value="estadual">Estadual</option>
              <option value="municipal">Municipal</option>
              <option value="nao_informada">Não informada</option>
            </Select>
          </label>
        );
      case 'escolaridade':
        return (
          <label key="escolaridade">
            <Label>Escolaridade</Label>
            <Select value={value.escolaridade ?? ''} onChange={(e) => set({ escolaridade: e.target.value })}>
              <option value="">Todas</option>
              {options('nivel_escolaridade').map((o) => <option key={o.code} value={String(o.code)}>{o.description}</option>)}
            </Select>
          </label>
        );
      case 'situacao':
        return (
          <label key="situacao">
            <Label>Situação do vínculo</Label>
            <Select value={value.situacao ?? ''} onChange={(e) => set({ situacao: e.target.value })}>
              <option value="">Todas</option>
              {options('situacao_vinculo').map((o) => <option key={o.code} value={String(o.code)}>{o.description}</option>)}
            </Select>
          </label>
        );
      case 'tipo_vinculo':
        return (
          <label key="tipo_vinculo">
            <Label>Tipo de vínculo</Label>
            <Select value={value.tipo_vinculo ?? ''} onChange={(e) => set({ tipo_vinculo: e.target.value })}>
              <option value="">Todos</option>
              {options('tipo_vinculo').map((o) => <option key={o.code} value={String(o.code)}>{o.description}</option>)}
            </Select>
          </label>
        );
      case 'ativos':
        return (
          <label key="ativos" className="flex items-end gap-2 pb-2 text-sm text-slate-700">
            <input type="checkbox" className="h-4 w-4 accent-brand-700" checked={!!value.ativos} onChange={(e) => set({ ativos: e.target.checked })} />
            Somente com vínculo ativo
          </label>
        );
    }
  };

  return (
    <div className={cn('grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4', columns === 7 ? 'xl:grid-cols-7' : 'xl:grid-cols-6')}>
      {fields.map(renderField)}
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
