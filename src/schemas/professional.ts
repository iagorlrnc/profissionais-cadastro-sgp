import { z } from 'zod';
import { FIELDS, LINK_FIELDS, PROFESSIONAL_FIELDS, type FieldDef } from './fields';
import { onlyDigits } from '@/utils/masks';
import { ALPHA_RE, EMAIL_RE, INSTITUTION_NAME_RE, isValidCpf, isValidIsoDate, todayIso } from '@/utils/validators';
import type { Professional, ProfessionalLink } from '@/types';

/** Valores do formulário: todos os campos como texto; deficiência como lista de códigos */
export type FormValues = Record<string, string | string[]> & { profissional_deficiencia: string[] };

const REQUIRED = 'Campo obrigatório.';

/** Campo auxiliar do formulário: códigos INEP adicionais (um vínculo por código, mesmos dados) */
export const EXTRA_INEP_FIELD = 'co_entidades_adicionais';
export const MAX_INEP_CODES = 20;
const thisYear = () => new Date().getFullYear();

function fieldSchema(d: FieldDef) {
  if (d.kind === 'multicode') {
    return z.array(z.string()).superRefine((arr, ctx) => {
      if (d.required && arr.length === 0) ctx.addIssue({ code: 'custom', message: 'Selecione ao menos uma opção.' });
      if (arr.length > 1 && (arr.includes('0') || arr.includes('11'))) {
        ctx.addIssue({ code: 'custom', message: '"Não informado" e "Não possui" não podem ser combinados com outras opções.' });
      }
    });
  }
  return z.string().superRefine((raw, ctx) => {
    const v = (raw ?? '').trim();
    const add = (message: string) => ctx.addIssue({ code: 'custom', message });
    if (!v) {
      if (d.required) add(REQUIRED);
      return;
    }
    if (d.maxLength && v.length > d.maxLength) return add(`Máximo de ${d.maxLength} caracteres.`);
    switch (d.kind) {
      case 'cpf':
        if (!isValidCpf(v)) add('CPF inválido.');
        break;
      case 'alpha':
        if (d.key === 'NO_INSTITUICAO_ENSINO_FORMACAO_ACADEMICA' ? !INSTITUTION_NAME_RE.test(v) : !ALPHA_RE.test(v)) add('Use apenas letras.');
        else if (d.key === 'PROFISSIONAL_NOME' && v.length < 3) add('Informe o nome completo.');
        break;
      case 'date':
        if (!isValidIsoDate(v)) add('Data inválida.');
        else if (d.key === 'PROFISSIONAL_DT_NASCIMENTO' && v > todayIso()) add('A data de nascimento não pode ser futura.');
        break;
      case 'phone': {
        const n = onlyDigits(v).length;
        if (n < 10 || n > 12) add('Informe DDD e número (10 a 12 dígitos).');
        break;
      }
      case 'email':
        if (!EMAIL_RE.test(v)) add('E-mail inválido.');
        break;
      case 'cep':
        if (onlyDigits(v).length !== 8) add('CEP deve conter 8 dígitos.');
        break;
      case 'uf':
        if (!/^\d{2}$/.test(v)) add('Selecione a UF.');
        break;
      case 'municipio':
        if (!/^\d{7}$/.test(v)) add('Selecione o município.');
        break;
      case 'inep':
        if (!/^\d{8}$/.test(onlyDigits(v))) add('O código INEP deve conter 8 dígitos.');
        break;
      case 'year': {
        const y = Number(v);
        const max = d.key === 'ANO_INICIO_FORMACAO_ACADEMICA' ? thisYear() : thisYear() + 10;
        if (!/^\d{4}$/.test(v) || y < 1900 || y > max) add(`Informe um ano entre 1900 e ${max}.`);
        break;
      }
      case 'number': {
        const n = Number(v);
        if (!/^\d+$/.test(v) || n < 1 || n > 168) add('Informe a carga horária em horas (1 a 168).');
        break;
      }
      case 'digits':
        if (!/^\d+$/.test(v)) add('Use apenas números.');
        break;
      case 'house':
        if (!/^[0-9A-Za-z]{1,6}$/.test(v)) add('Até 6 caracteres alfanuméricos (sem número, informe 00).');
        break;
      case 'code':
        if (!/^\d+$/.test(v)) add('Selecione uma opção.');
        break;
      default:
        break;
    }
  });
}

/** O campo condicional é exigido? (ex.: área de conhecimento quando o tipo de formação não é 0) */
export function isRequiredNow(d: FieldDef, values: Record<string, unknown>): boolean {
  if (d.required) return true;
  if (!d.requiredWhen) return false;
  const dep = String(values[d.requiredWhen.column] ?? '').trim();
  return dep !== '' && !d.requiredWhen.except.includes(dep);
}

function crossRules(values: Record<string, unknown>, ctx: z.RefinementCtx, includeLink: boolean) {
  const s = (k: string) => String(values[k] ?? '').trim();
  const issue = (path: string, message: string) => ctx.addIssue({ code: 'custom', message, path: [path] });

  for (const d of includeLink ? FIELDS : PROFESSIONAL_FIELDS) {
    if (d.requiredWhen && !s(d.column) && isRequiredNow(d, values)) issue(d.column, d.requiredWhen.message);
  }

  const uf = s('profissional_co_uf_res');
  const mun = s('profissional_co_municipio_res');
  if (uf && mun && !mun.startsWith(uf)) issue('profissional_co_municipio_res', 'O município não pertence à UF selecionada.');

  const ini = s('ano_inicio_formacao_academica');
  const fim = s('ano_conclusao_formacao_academica');
  if (ini && fim && Number(fim) < Number(ini)) issue('ano_conclusao_formacao_academica', 'O ano de conclusão não pode ser anterior ao ano de início.');
  const birth = s('profissional_dt_nascimento');
  if (ini && birth && Number(ini) < Number(birth.slice(0, 4))) issue('ano_inicio_formacao_academica', 'O ano de início não pode ser anterior ao nascimento.');

  if (!includeLink) return;
  const vIni = s('data_inicio_vinculo_profissional_rede');
  const vFim = s('data_fim_vinculo_profissional_rede');
  if (vIni && vFim && vFim < vIni) issue('data_fim_vinculo_profissional_rede', 'A data de fim não pode ser anterior à data de início do vínculo.');
  const fIni = s('data_ingresso');
  const fFim = s('data_fim');
  if (fIni && fFim && fFim < fIni) issue('data_fim', 'A data de fim não pode ser anterior à data de ingresso na função.');
  if (birth && vIni && vIni <= birth) issue('data_inicio_vinculo_profissional_rede', 'A data de início deve ser posterior ao nascimento.');
  if (birth && fIni && fIni <= birth) issue('data_ingresso', 'A data de ingresso deve ser posterior ao nascimento.');

  const extras = Array.isArray(values[EXTRA_INEP_FIELD]) ? (values[EXTRA_INEP_FIELD] as unknown[]).map((v) => onlyDigits(String(v ?? ''))) : [];
  const seen = new Set([onlyDigits(s('co_entidade'))]);
  extras.forEach((code, i) => {
    const path = [EXTRA_INEP_FIELD, i];
    if (!code) ctx.addIssue({ code: 'custom', path, message: 'Informe o código INEP ou remova este campo.' });
    else if (!/^\d{8}$/.test(code)) ctx.addIssue({ code: 'custom', path, message: 'O código INEP deve conter 8 dígitos.' });
    else if (seen.has(code)) ctx.addIssue({ code: 'custom', path, message: 'Este código INEP já foi informado.' });
    seen.add(code);
  });
  if (extras.length + 1 > MAX_INEP_CODES) issue(EXTRA_INEP_FIELD, `Informe no máximo ${MAX_INEP_CODES} códigos INEP.`);
}

export function buildProfessionalSchema(includeLink: boolean) {
  const defs = includeLink ? FIELDS : PROFESSIONAL_FIELDS;
  const shape = Object.fromEntries(defs.map((d) => [d.column, fieldSchema(d)]));
  return z.object(shape).passthrough().superRefine((values, ctx) => crossRules(values, ctx, includeLink));
}

export function buildLinkSchema() {
  const shape = Object.fromEntries(LINK_FIELDS.map((d) => [d.column, fieldSchema(d)]));
  return z.object(shape).passthrough().superRefine((values, ctx) => {
    const s = (k: string) => String((values as Record<string, unknown>)[k] ?? '').trim();
    if (s('data_inicio_vinculo_profissional_rede') && s('data_fim_vinculo_profissional_rede') && s('data_fim_vinculo_profissional_rede') < s('data_inicio_vinculo_profissional_rede'))
      ctx.addIssue({ code: 'custom', path: ['data_fim_vinculo_profissional_rede'], message: 'A data de fim não pode ser anterior à data de início do vínculo.' });
    if (s('data_ingresso') && s('data_fim') && s('data_fim') < s('data_ingresso'))
      ctx.addIssue({ code: 'custom', path: ['data_fim'], message: 'A data de fim não pode ser anterior à data de ingresso na função.' });
  });
}

export function emptyFormValues(includeLink = true): FormValues {
  const defs = includeLink ? FIELDS : PROFESSIONAL_FIELDS;
  const v: Record<string, string | string[]> = {};
  for (const d of defs) v[d.column] = d.kind === 'multicode' ? [] : '';
  if (includeLink) v[EXTRA_INEP_FIELD] = [];
  return v as FormValues;
}

/** Converte um valor do formulário para o tipo esperado pelo banco */
export function toDbValue(d: FieldDef, raw: string | string[] | undefined): unknown {
  if (d.kind === 'multicode') return (Array.isArray(raw) ? raw : []).map(Number);
  const v = String(raw ?? '').trim();
  if (!v) return null;
  switch (d.kind) {
    case 'code':
    case 'uf':
    case 'municipio':
    case 'year':
    case 'number':
      return Number(v);
    case 'cpf':
    case 'phone':
    case 'cep':
    case 'inep':
    case 'digits':
      return onlyDigits(v);
    case 'house':
      return v.toUpperCase();
    case 'email':
      return v.toLowerCase();
    default:
      return v.replace(/\s+/g, ' ');
  }
}

export function toProfessionalPayload(values: Record<string, unknown>) {
  return Object.fromEntries(PROFESSIONAL_FIELDS.map((d) => [d.column, toDbValue(d, values[d.column] as string | string[])]));
}

export function toLinkPayload(values: Record<string, unknown>) {
  return Object.fromEntries(LINK_FIELDS.map((d) => [d.column, toDbValue(d, values[d.column] as string)]));
}

/** Um vínculo por código INEP informado (principal + adicionais), com os mesmos dados */
export function toLinkPayloads(values: Record<string, unknown>) {
  const base = toLinkPayload(values);
  const extras = Array.isArray(values[EXTRA_INEP_FIELD]) ? (values[EXTRA_INEP_FIELD] as unknown[]) : [];
  const codes = extras.map((v) => onlyDigits(String(v ?? ''))).filter(Boolean);
  return [base, ...codes.map((co_entidade) => ({ ...base, co_entidade }))];
}

function toFormValue(d: FieldDef, v: unknown): string | string[] {
  if (d.kind === 'multicode') return Array.isArray(v) ? v.map(String) : [];
  if (v === null || v === undefined) return '';
  return String(v);
}

export function professionalToForm(p: Professional): FormValues {
  const v: Record<string, string | string[]> = {};
  for (const d of PROFESSIONAL_FIELDS) v[d.column] = toFormValue(d, (p as unknown as Record<string, unknown>)[d.column]);
  return v as FormValues;
}

export function linkToForm(l: ProfessionalLink | null): Record<string, string> {
  const v: Record<string, string> = {};
  for (const d of LINK_FIELDS) v[d.column] = l ? (toFormValue(d, (l as unknown as Record<string, unknown>)[d.column]) as string) : '';
  return v;
}

/** Campos de cada etapa do formulário */
export const STEPS = [
  { id: 'identificacao', title: 'Identificação', subtitle: 'Dados pessoais e profissionais' },
  { id: 'endereco', title: 'Endereço', subtitle: 'Residência e localização' },
  { id: 'caracteristicas', title: 'Características', subtitle: 'Deficiência, TEA ou AH/SD' },
  { id: 'formacao', title: 'Formação', subtitle: 'Formação acadêmica' },
  { id: 'vinculo', title: 'Vínculo', subtitle: 'Vínculo e lotação' },
] as const;

export const stepFields = (stepId: string) => [
  ...FIELDS.filter((d) => d.group === stepId).map((d) => d.column),
  ...(stepId === 'vinculo' ? [EXTRA_INEP_FIELD] : []),
];
