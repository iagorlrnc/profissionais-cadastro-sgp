import { describe, expect, it } from 'vitest';
import { emptyFormValues, type FormValues } from '@/schemas/professional';
import type { LookupItem } from '@/types';
import { buildReceiptData, buildReceiptPdf, type ReceiptContext } from './receiptPdf';

const item = (domain: string, code: number, description: string) =>
  ({ id: `${domain}${code}`, domain, code, description, group_label: null, sort_order: code, active: true }) as LookupItem;

const ctx: ReceiptContext = {
  lookups: [item('sexo', 2, 'Feminino'), item('deficiencia', 1, 'Baixa visão'), item('deficiencia', 9, 'Transtorno do espectro autista'), item('funcao', 10, 'Diretor(a)')],
  ufs: [{ code: 17, sigla: 'TO', nome: 'Tocantins' }],
  municipios: [{ code: 1721000, nome: 'Palmas', uf_code: 17 }],
  institutions: [{ co_entidade: '17000001', nome: 'Escola Estadual Alfa' }],
};

const values = (): FormValues => ({
  ...emptyFormValues(true),
  profissional_cpf: '529.982.247-25',
  profissional_nome: '  Maria   José Araújo ',
  profissional_dt_nascimento: '1984-03-15',
  profissional_sexo: '2',
  profissional_telefone: '(63) 99988-7766',
  profissional_co_uf_res: '17',
  profissional_co_municipio_res: '1721000',
  profissional_cep_res: '77006-014',
  profissional_deficiencia: ['1', '9'],
  co_entidade: '17000001',
  co_entidades_adicionais: ['99999999', '17000555'],
  co_funcao: '10',
  carga_horaria_semanal: '40',
});

const meta = { orgName: 'Secretaria de Educação', protocolo: 'BE87451AE6', registradoEm: '2026-12-07T15:00:00Z' };

describe('comprovante em PDF', () => {
  it('monta as seções com descrições legíveis', () => {
    const d = buildReceiptData(values(), ctx, meta);
    const rows = Object.fromEntries(d.sections.flatMap((s) => s.rows));
    expect(d.nome).toBe('Maria José Araújo');
    expect(d.cpf).toBe('529.982.247-25');
    expect(d.sections.map((s) => s.title)).toHaveLength(5);
    expect(rows['Sexo']).toBe('Feminino (2)');
    expect(rows['Data de nascimento']).toBe('15/03/1984');
    expect(rows['Município de residência']).toBe('Palmas - TO (1721000)');
    expect(rows['UF de residência']).toBe('Tocantins (TO)');
    expect(rows['Deficiência, TEA ou altas habilidades/superdotação']).toBe('Baixa visão (1); Transtorno do espectro autista (9)');
    expect(rows['Função exercida']).toBe('Diretor(a) (10)');
    expect(rows['Carga horária semanal']).toBe('40 horas');
    expect(rows['Nome social']).toBe('Não informado');
    // o código INEP vai para a tabela de lotações, não para os dados do vínculo
    expect(d.sections.flatMap((s) => s.rows).some(([, v]) => v.includes('17000001'))).toBe(false);
    expect(d.lotacoes).toEqual([
      { inep: '17000001', nome: 'Escola Estadual Alfa' },
      { inep: '99999999', nome: 'Lotação na rede (sem instituição específica)' },
      { inep: '17000555', nome: 'Instituição não identificada pelo código' },
    ]);
  });

  it('gera um PDF válido com o protocolo', async () => {
    const blob = await buildReceiptPdf(buildReceiptData(values(), ctx, meta));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const head = new TextDecoder('latin1').decode(bytes.slice(0, 8));
    expect(head.startsWith('%PDF-')).toBe(true);
    expect(blob.size).toBeGreaterThan(3000);
  });
});
