import { useMemo, type ReactNode } from 'react';
import { Plus, X } from 'lucide-react';
import { Controller, useFormContext, useWatch } from 'react-hook-form';
import { useQuery } from '@tanstack/react-query';
import { Field } from '@/components/ui/Field';
import { Input, Select } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { EXTRA_INEP_FIELD, MAX_INEP_CODES } from '@/schemas/professional';
import { useLookups, useMunicipios, useUfs } from '@/hooks/useLookups';
import { fetchPublicInstitutions } from '@/services/institutions';
import type { FieldDef } from '@/schemas/fields';
import type { LookupItem } from '@/types';
import { maskCep, maskCpf, maskPhone } from '@/utils/masks';
import { cn } from '@/utils/cn';

function errorOf(errors: Record<string, unknown>, name: string): string | undefined {
  const e = errors[name] as { message?: string } | undefined;
  return e?.message;
}

function groupOptions(items: LookupItem[]) {
  const groups = new Map<string, LookupItem[]>();
  for (const i of items) {
    const g = i.group_label ?? '';
    groups.set(g, [...(groups.get(g) ?? []), i]);
  }
  return [...groups.entries()];
}

export function FieldInput({ def, className, disabled, multiInep = false }: { def: FieldDef; className?: string; disabled?: boolean; /** Permite informar códigos INEP adicionais (um vínculo por código) */ multiInep?: boolean }) {
  const { register, control, formState, setValue } = useFormContext();
  const { options } = useLookups();
  const id = `f-${def.column}`;
  const error = errorOf(formState.errors as Record<string, unknown>, def.column);
  const common = { id, 'aria-describedby': error ? `${id}-error` : undefined, invalid: !!error, disabled };

  // Obrigatoriedade condicional (ex.: área de conhecimento só quando o tipo de formação não é 0)
  const depValue = useWatch({ name: def.requiredWhen?.column ?? def.column });
  const required = def.required || (!!def.requiredWhen && String(depValue ?? '').trim() !== '' && !def.requiredWhen.except.includes(String(depValue).trim()));
  const fieldProps = { label: def.label, htmlFor: id, required, error, hint: def.hint, className };

  switch (def.kind) {
    case 'code': {
      const items = options(def.domain!);
      const grouped = groupOptions(items);
      return (
        <Field {...fieldProps}>
          <ControlledSelect name={def.column} common={common}>
            <option value="">Selecione…</option>
            {grouped.map(([g, list]) =>
              g ? (
                <optgroup key={g} label={g}>
                  {list.map((o) => <option key={o.code} value={String(o.code)}>{o.description}</option>)}
                </optgroup>
              ) : (
                list.map((o) => <option key={o.code} value={String(o.code)}>{o.description}</option>)
              ),
            )}
          </ControlledSelect>
        </Field>
      );
    }
    case 'multicode':
      return <MultiCodeInput def={def} className={className} error={error} disabled={disabled} />;
    case 'uf':
      return <UfSelect def={def} fieldProps={fieldProps} common={common} />;
    case 'municipio':
      return <MunicipioSelect def={def} fieldProps={fieldProps} common={common} />;
    case 'inep':
      return <InepInput def={def} fieldProps={fieldProps} common={common} multiple={multiInep} />;
    case 'cpf':
    case 'phone':
    case 'cep': {
      const mask = def.kind === 'cpf' ? maskCpf : def.kind === 'phone' ? maskPhone : maskCep;
      const placeholder = def.kind === 'cpf' ? '000.000.000-00' : def.kind === 'phone' ? '(00) 00000-0000' : '00000-000';
      return (
        <Field {...fieldProps}>
          <Controller
            control={control}
            name={def.column}
            render={({ field }) => (
              <Input
                {...common}
                inputMode="numeric"
                autoComplete={def.kind === 'phone' ? 'tel' : def.kind === 'cep' ? 'postal-code' : 'off'}
                placeholder={placeholder}
                value={mask(String(field.value ?? ''))}
                onChange={(e) => field.onChange(mask(e.target.value))}
                onBlur={field.onBlur}
                ref={field.ref}
              />
            )}
          />
        </Field>
      );
    }
    case 'date':
      return (
        <Field {...fieldProps} hint={undefined}>
          <Input {...common} type="date" min="1900-01-01" max="2100-12-31" {...register(def.column)} />
        </Field>
      );
    case 'year':
      return (
        <Field {...fieldProps}>
          <Input {...common} inputMode="numeric" maxLength={4} placeholder="AAAA" {...register(def.column, { onChange: (e) => setValue(def.column, e.target.value.replace(/\D/g, '').slice(0, 4)) })} />
        </Field>
      );
    case 'number':
    case 'digits':
      return (
        <Field {...fieldProps}>
          <Input
            {...common}
            inputMode="numeric"
            maxLength={def.kind === 'number' ? 3 : def.maxLength}
            {...register(def.column, { onChange: (e) => setValue(def.column, e.target.value.replace(/\D/g, '')) })}
          />
        </Field>
      );
    case 'email':
      return (
        <Field {...fieldProps}>
          <Input {...common} type="email" autoComplete="email" maxLength={def.maxLength} placeholder="nome@exemplo.com" {...register(def.column)} />
        </Field>
      );
    case 'house':
      return (
        <Field {...fieldProps}>
          <Input {...common} maxLength={6} className="uppercase" {...register(def.column)} />
        </Field>
      );
    default:
      return (
        <Field {...fieldProps}>
          <Input {...common} maxLength={def.maxLength} autoComplete={def.key === 'PROFISSIONAL_NOME' ? 'name' : 'off'} {...register(def.column)} />
        </Field>
      );
  }
}

function ControlledSelect({ name, common, children, onAfterChange }: { name: string; common: CommonProps; children: ReactNode; onAfterChange?: () => void }) {
  const { control } = useFormContext();
  return (
    <Controller
      control={control}
      name={name}
      render={({ field }) => (
        <Select
          {...common}
          ref={field.ref}
          name={field.name}
          value={String(field.value ?? '')}
          onBlur={field.onBlur}
          onChange={(e) => {
            field.onChange(e.target.value);
            onAfterChange?.();
          }}
        >
          {children}
        </Select>
      )}
    />
  );
}

type FieldProps = { label: string; htmlFor: string; required: boolean; error?: string; hint?: string; className?: string };
type CommonProps = { id: string; 'aria-describedby'?: string; invalid: boolean; disabled?: boolean };

function UfSelect({ def, fieldProps, common }: { def: FieldDef; fieldProps: FieldProps; common: CommonProps }) {
  const { setValue } = useFormContext();
  const ufs = useUfs();
  return (
    <Field {...fieldProps} hint={ufs.isError ? 'Não foi possível carregar as UFs.' : undefined}>
      <ControlledSelect name={def.column} common={common} onAfterChange={() => setValue('profissional_co_municipio_res', '')}>
        <option value="">{ufs.isLoading ? 'Carregando…' : 'Selecione…'}</option>
        {ufs.data?.map((u) => <option key={u.code} value={String(u.code)}>{u.nome} ({u.sigla}) — {u.code}</option>)}
      </ControlledSelect>
    </Field>
  );
}

function MunicipioSelect({ def, fieldProps, common }: { def: FieldDef; fieldProps: FieldProps; common: CommonProps }) {
  const { control } = useFormContext();
  const uf = useWatch({ control, name: 'profissional_co_uf_res' }) as string;
  const municipios = useMunicipios(uf ? Number(uf) : null);
  const hint = !uf ? 'Selecione primeiro a UF.' : municipios.isError ? 'Não foi possível carregar os municípios. Tente novamente.' : 'Código IBGE de 7 dígitos.';
  return (
    <Field {...fieldProps} hint={hint}>
      <ControlledSelect name={def.column} common={{ ...common, disabled: common.disabled || !uf || municipios.isLoading }}>
        <option value="">{municipios.isLoading ? 'Carregando municípios…' : 'Selecione…'}</option>
        {municipios.data?.map((m) => <option key={m.code} value={String(m.code)}>{m.nome} — {m.code}</option>)}
      </ControlledSelect>
    </Field>
  );
}

function InepInput({ def, fieldProps, common, multiple }: { def: FieldDef; fieldProps: FieldProps; common: CommonProps; multiple: boolean }) {
  const { register, setValue, control, formState } = useFormContext();
  const value = useWatch({ control, name: def.column }) as string;
  const extras = (useWatch({ control, name: EXTRA_INEP_FIELD }) as string[] | undefined) ?? [];
  const inst = useQuery({ queryKey: ['institutions', 'public'], queryFn: fetchPublicInstitutions, staleTime: 10 * 60 * 1000 });
  const nameOf = (code: string) => inst.data?.find((i) => i.co_entidade === code)?.nome;
  const match = useMemo(() => inst.data?.find((i) => i.co_entidade === value), [inst.data, value]);
  const listId = `${common.id}-list`;
  const extraErrors = (formState.errors as Record<string, unknown>)[EXTRA_INEP_FIELD] as ({ message?: string } | undefined)[] | undefined;
  const update = (next: string[]) =>
    setValue(EXTRA_INEP_FIELD, next, { shouldDirty: true, shouldValidate: formState.isSubmitted || !!extraErrors });

  return (
    <div className={cn('flex flex-col gap-3', fieldProps.className)}>
      <Field {...fieldProps} className={undefined} hint={match ? `${match.nome}` : fieldProps.hint}>
        <Input
          {...common}
          inputMode="numeric"
          maxLength={8}
          list={listId}
          placeholder="00000000"
          {...register(def.column, { onChange: (e) => setValue(def.column, e.target.value.replace(/\D/g, '').slice(0, 8)) })}
        />
      </Field>
      <datalist id={listId}>
        {inst.data?.map((i) => <option key={i.co_entidade} value={i.co_entidade}>{i.nome}</option>)}
      </datalist>

      {multiple && (
        <>
          {extras.map((code, i) => {
            const id = `${common.id}-extra-${i}`;
            const error = extraErrors?.[i]?.message;
            return (
              <Field key={i} label={`Código INEP adicional ${i + 1}`} htmlFor={id} required error={error} hint={nameOf(code)}>
                <div className="flex items-center gap-2">
                  <Input
                    id={id}
                    invalid={!!error}
                    disabled={common.disabled}
                    aria-describedby={error ? `${id}-error` : undefined}
                    inputMode="numeric"
                    maxLength={8}
                    list={listId}
                    placeholder="00000000"
                    value={code}
                    onChange={(e) => update(extras.map((c, j) => (j === i ? e.target.value.replace(/\D/g, '').slice(0, 8) : c)))}
                  />
                  <Button
                    variant="ghost"
                    size="sm"
                    className="shrink-0 text-slate-500 hover:text-red-600"
                    aria-label={`Remover código INEP adicional ${i + 1}`}
                    icon={<X className="h-4 w-4" />}
                    disabled={common.disabled}
                    onClick={() => update(extras.filter((_, j) => j !== i))}
                  />
                </div>
              </Field>
            );
          })}
          <div>
            <Button
              variant="secondary"
              size="sm"
              icon={<Plus className="h-3.5 w-3.5" />}
              disabled={common.disabled || extras.length + 1 >= MAX_INEP_CODES}
              onClick={() => update([...extras, ''])}
            >
              Adicionar outro código INEP
            </Button>
            <p className="mt-1.5 text-xs text-slate-500">
              {extras.length === 0
                ? 'Atua em mais de uma instituição? Adicione os outros códigos: cada um gera um vínculo com os mesmos dados abaixo.'
                : `Serão registrados ${extras.length + 1} vínculos com os mesmos dados, um para cada código INEP.`}
            </p>
          </div>
        </>
      )}
    </div>
  );
}

function MultiCodeInput({ def, className, error, disabled }: { def: FieldDef; className?: string; error?: string; disabled?: boolean }) {
  const { control } = useFormContext();
  const { options } = useLookups();
  const items = options(def.domain!);
  const exclusive = ['0', '11'];
  return (
    <Controller
      control={control}
      name={def.column}
      render={({ field }) => {
        const selected = (field.value as string[] | undefined) ?? [];
        const toggle = (code: string) => {
          if (selected.includes(code)) return field.onChange(selected.filter((c) => c !== code));
          if (exclusive.includes(code)) return field.onChange([code]);
          return field.onChange([...selected.filter((c) => !exclusive.includes(c)), code]);
        };
        return (
          <fieldset className={cn('flex flex-col gap-2', className)} aria-invalid={!!error} aria-describedby={error ? `f-${def.column}-error` : undefined}>
            <legend className="mb-1 text-sm font-medium text-slate-700">
              {def.label}
              {def.required && <span className="ml-0.5 text-red-600">*</span>}
            </legend>
            <p className="-mt-1 mb-1 text-xs text-slate-500">Marque todas as opções que se aplicam. “Não possui” e “Não informado” não podem ser combinados com outras opções.</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {items.map((o) => {
                const code = String(o.code);
                const checked = selected.includes(code);
                return (
                  <label
                    key={code}
                    className={cn(
                      'flex cursor-pointer items-center gap-3 rounded-md border px-3 py-2.5 text-sm transition-colors',
                      checked ? 'border-brand-400 bg-brand-50 text-brand-900' : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300',
                      disabled && 'cursor-not-allowed opacity-60',
                    )}
                  >
                    <input
                      type="checkbox"
                      className="h-4 w-4 rounded border-slate-300 accent-brand-700"
                      checked={checked}
                      disabled={disabled}
                      onChange={() => toggle(code)}
                    />
                    <span className="flex-1">{o.description}</span>
                    <span className="text-xs text-slate-400 tabular-nums">{o.code}</span>
                  </label>
                );
              })}
            </div>
            {error && <p className="text-xs text-red-600" role="alert" id={`f-${def.column}-error`}>{error}</p>}
          </fieldset>
        );
      }}
    />
  );
}
