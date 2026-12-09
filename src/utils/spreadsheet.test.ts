import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { FIELDS } from '@/schemas/fields';
import { buildProfessionalSchema, emptyFormValues, toProfessionalPayload } from '@/schemas/professional';
import type { LookupItem } from '@/types';
import { buildCsv, buildXlsx as buildXlsxWith, groupRows, parseWorkbook, type ExportRow } from './spreadsheet';
import { excelDateSerial } from './officialTemplate';

// Arquivo modelo oficial versionado no projeto
// Mesma cópia do modelo oficial servida pela aplicação
const TEMPLATE_PATH = 'public/modelo/planilhas-profissionais-educacao-cadastro-modelo-v4.xlsx';
const templateBuffer = () => { const b = readFileSync(TEMPLATE_PATH); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };
const buildXlsx = (rows: ExportRow[]) => buildXlsxWith(rows, templateBuffer());
import { isValidCpf } from './validators';
import { hideCpf, maskCep, maskCpf, maskPhone } from './masks';

// Domínios mínimos usados no teste (subconjunto dos códigos oficiais)
const L = (domain: string, codes: number[]) => codes.map((code) => ({ id: `${domain}${code}`, domain, code, description: `${domain} ${code}`, group_label: null, sort_order: code, active: true })) as LookupItem[];
const LOOKUPS: LookupItem[] = [
  ...L('sexo', [0, 1, 2, 3, 4]), ...L('genero', [0, 1, 2, 3, 4, 5]), ...L('raca_cor', [0, 1, 2, 3, 4, 5]), ...L('quilombola', [0, 1, 2]),
  ...L('nacionalidade', [0, 76]), ...L('nivel_escolaridade', [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]), ...L('tipo_ensino_medio', [1, 2, 3, 4]),
  ...L('natureza_instituicao_medio', [1, 2]), ...L('localizacao_geografica', [0, 1, 2]), ...L('localizacao_diferenciada', [0, 1, 2, 3, 4, 5]),
  ...L('deficiencia', [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]), ...L('tipo_formacao_academica', [0, 1, 2, 3, 5, 6, 7, 8]),
  ...L('area_conhecimento', [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 99]), ...L('natureza_instituicao_superior', [0, 1, 2]),
  ...L('tipo_vinculo', [0, 1, 2, 3, 4, 5]), ...L('situacao_vinculo', [0, 1, 2, 3, 4, 5]), ...L('funcao', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 15, 16, 17, 99]),
];

function makeCpf(seed: number) {
  const base = String(seed).padStart(9, '0').split('').map(Number);
  const dv = (arr: number[], w: number) => { const r = (arr.reduce((a, d, i) => a + d * (w - i), 0) * 10) % 11; return r === 10 ? 0 : r; };
  const d1 = dv(base, 10);
  return [...base, d1, dv([...base, d1], 11)].join('');
}

const row = (cpf: string, extra: Partial<ExportRow> = {}): ExportRow => ({
  PROFISSIONAL_CPF: cpf, PROFISSIONAL_NOME: 'Maria José Araújo', PROFISSIONAL_NOME_SOCIAL: null, PROFISSIONAL_DT_NASCIMENTO: '1980-05-20',
  PROFISSIONAL_SEXO: 2, PROFISSIONAL_GENERO: null, PROFISSIONAL_RACA_COR: 3, PROFISSIONAL_QUILOMBOLA: 2, PROFISSIONAL_NACIONALIDADE: 76,
  PROFISSIONAL_TELEFONE: '63999990000', PROFISSIONAL_E_MAIL: 'maria@exemplo.com', CO_NIVEL_ESCOLARIDADE: 8, CO_TIPO_ENSINO_MEDIO: 1,
  NATUREZA_INSTITUICAO_MEDIO_PROFISSIONAL: 1, PROFISSIONAL_CO_UF_RES: 17, PROFISSIONAL_CO_MUNICIPIO_RES: 1721000,
  PROFISSIONAL_DS_LOGRADOURO_RES: 'Rua 1', PROFISSIONAL_NU_ENDERECO_RES: '00', PROFISSIONAL_BAIRRO_RES: 'Centro', PROFISSIONAL_CEP_RES: '07700000',
  PROFISSIONAL_LOCALIZACAO_GEOGRAFICA: 1, PROFISSIONAL_LOCALIZACAO_DIFERENCIADA: 1, PROFISSIONAL_DEFICIENCIA: '4;9',
  CO_TIPO_FORMACAO_ACADEMICA: 2, CO_AREA_CONHECIMENTO_FORMACAO_ACADEMICA: 1, NO_INSTITUICAO_ENSINO_FORMACAO_ACADEMICA: 'Universidade Federal do Tocantins',
  NATUREZA_INSTITUICAO_SUPERIOR_PROFISSIONAL: 1, ANO_INICIO_FORMACAO_ACADEMICA: 2000, ANO_CONCLUSAO_FORMACAO_ACADEMICA: 2004,
  CO_ENTIDADE: '17000001', CO_TIPO_VINCULO: 1, SITUACAO_VINCULO_PROFISSIONAL_REDE: 1, DATA_INICIO_VINCULO_PROFISSIONAL_REDE: '2010-02-01',
  DATA_FIM_VINCULO_PROFISSIONAL_REDE: null, CO_FUNCAO: 1, DATA_INGRESSO: '2010-02-01', DATA_FIM: null, CARGA_HORARIA_SEMANAL: 40,
  PROFISSIONAL_IDENTIFICACAO_INSTITUICAO: '000123',
  ...extra,
});

async function toFile(blob: Blob, name: string) {
  return new File([await blob.arrayBuffer()], name);
}

describe('validadores e máscaras', () => {
  it('valida CPF', () => {
    expect(isValidCpf(makeCpf(123456789))).toBe(true);
    expect(isValidCpf('111.111.111-11')).toBe(false);
    expect(isValidCpf('12345678900')).toBe(false);
  });
  it('aplica máscaras', () => {
    expect(maskCpf('12345678909')).toBe('123.456.789-09');
    expect(maskPhone('63999998888')).toBe('(63) 99999-8888');
    expect(maskPhone('6332221111')).toBe('(63) 3222-1111');
    expect(maskCep('77000000')).toBe('77000-000');
    expect(hideCpf('12345678909')).toBe('***.456.789-**');
  });
});

describe('schema do formulário', () => {
  const schema = buildProfessionalSchema(true);
  it('exige campos obrigatórios', () => {
    const r = schema.safeParse(emptyFormValues(true));
    expect(r.success).toBe(false);
    const paths = new Set(r.error!.issues.map((i) => i.path[0]));
    for (const d of FIELDS.filter((f) => f.required)) expect(paths.has(d.column)).toBe(true);
  });
  it('impede datas de fim anteriores ao início e município de outra UF', () => {
    const v = { ...emptyFormValues(true) } as Record<string, unknown>;
    Object.assign(v, {
      profissional_co_uf_res: '17', profissional_co_municipio_res: '5208707',
      data_inicio_vinculo_profissional_rede: '2020-01-10', data_fim_vinculo_profissional_rede: '2019-01-01',
      data_ingresso: '2020-01-10', data_fim: '2020-01-01', ano_inicio_formacao_academica: '2010', ano_conclusao_formacao_academica: '2008',
    });
    const r = schema.safeParse(v);
    const paths = new Set(r.error!.issues.map((i) => i.path[0]));
    expect(paths.has('profissional_co_municipio_res')).toBe(true);
    expect(paths.has('data_fim_vinculo_profissional_rede')).toBe(true);
    expect(paths.has('data_fim')).toBe(true);
    expect(paths.has('ano_conclusao_formacao_academica')).toBe(true);
  });
  it('converte para o payload do banco', () => {
    const p = toProfessionalPayload({ profissional_cpf: '123.456.789-09', profissional_deficiencia: ['4', '9'], profissional_sexo: '2', profissional_cep_res: '77000-000' });
    expect(p.profissional_cpf).toBe('12345678909');
    expect(p.profissional_deficiencia).toEqual([4, 9]);
    expect(p.profissional_sexo).toBe(2);
    expect(p.profissional_cep_res).toBe('77000000');
  });
});

describe('planilha: exportação e importação', () => {
  it('exporta 39 colunas na ordem oficial (CSV)', async () => {
    const text = await buildCsv([row(makeCpf(1))]).text();
    const header = text.replace(/^﻿/, '').split('\r\n')[0].split(';');
    expect(header).toEqual(FIELDS.map((d) => d.key));
    expect(text).toContain('20/05/1980');
  });

  it('CSV neutraliza fórmulas (injeção via Excel)', async () => {
    const text = await buildCsv([row(makeCpf(2), {
      PROFISSIONAL_DS_LOGRADOURO_RES: '=HYPERLINK("http://x","clique")',
      PROFISSIONAL_BAIRRO_RES: '+cmd|calc',
      PROFISSIONAL_NOME_SOCIAL: '@SUM(1)',
    })]).text();
    expect(text).toContain(`"'=HYPERLINK(""http://x"",""clique"")"`);
    expect(text).toContain(";'+cmd|calc;");
    expect(text).toContain(";'@SUM(1);");
    expect(text).not.toMatch(/;=|;\+|;@/);
  });

  it('reimporta a própria exportação sem erros (ida e volta)', async () => {
    const cpfA = makeCpf(10203);
    const cpfB = makeCpf(55555);
    const blob = await buildXlsx([
      row(cpfA),
      row(cpfA, { CO_ENTIDADE: '99999999', CO_FUNCAO: 14, DATA_INGRESSO: '2015-03-01' }),
      row(cpfB, { PROFISSIONAL_NOME: 'João Lima', PROFISSIONAL_DEFICIENCIA: '11' }),
    ]);
    const parsed = await parseWorkbook(await toFile(blob, 'export.xlsx'), LOOKUPS);
    expect(parsed.missingColumns).toEqual([]);
    expect(parsed.headerRow).toBe(2);
    expect(parsed.rows).toHaveLength(3);
    expect(parsed.rows.flatMap((r) => r.errors)).toEqual([]);
    // CPF e CEP com zeros à esquerda preservados
    expect(parsed.rows[0].values.profissional_cep_res).toBe('07700000');
    expect(parsed.rows[0].values.profissional_identificacao_instituicao).toBe('000123');
    const groups = groupRows(parsed.rows, new Set([cpfB]));
    expect(groups).toHaveLength(2);
    expect(groups.find((g) => g.cpf === cpfA)!.links).toHaveLength(2);
    expect(groups.find((g) => g.cpf === cpfB)!.existing).toBe(true);
    expect(groups.every((g) => g.valid)).toBe(true);
  });

  it('aponta erros por linha e coluna e divergências do mesmo CPF', async () => {
    const cpf = makeCpf(777);
    const blob = await buildXlsx([
      row('12345678900'),
      row(cpf, { PROFISSIONAL_SEXO: 9, DATA_FIM: '2000-01-01' }),
      row(makeCpf(888)),
      row(makeCpf(888), { PROFISSIONAL_NOME: 'Outro Nome', CO_FUNCAO: 10, DATA_INGRESSO: '2012-01-01' }),
    ]);
    const parsed = await parseWorkbook(await toFile(blob, 'erros.xlsx'), LOOKUPS);
    const byRow = Object.fromEntries(parsed.rows.map((r) => [r.row, r.errors.map((e) => e.column)]));
    expect(byRow[4]).toContain('PROFISSIONAL_CPF');
    expect(byRow[5]).toEqual(expect.arrayContaining(['PROFISSIONAL_SEXO', 'DATA_FIM']));
    const groups = groupRows(parsed.rows, new Set());
    expect(parsed.rows.find((r) => r.row === 7)!.errors.map((e) => e.column)).toContain('PROFISSIONAL_NOME');
    expect(groups.find((g) => g.cpf === makeCpf(888))!.valid).toBe(false);
  });

  it('formação: tipo 0 ou em branco dispensa os demais campos; outro tipo exige a área de conhecimento', async () => {
    const vazio = { CO_AREA_CONHECIMENTO_FORMACAO_ACADEMICA: null, NO_INSTITUICAO_ENSINO_FORMACAO_ACADEMICA: null, NATUREZA_INSTITUICAO_SUPERIOR_PROFISSIONAL: null, ANO_INICIO_FORMACAO_ACADEMICA: null, ANO_CONCLUSAO_FORMACAO_ACADEMICA: null };
    const blob = await buildXlsx([
      row(makeCpf(301), { CO_TIPO_FORMACAO_ACADEMICA: 0, ...vazio }),
      row(makeCpf(302), { CO_TIPO_FORMACAO_ACADEMICA: 2, ...vazio }),
      row(makeCpf(303), {
        CO_TIPO_FORMACAO_ACADEMICA: null, PROFISSIONAL_QUILOMBOLA: null, PROFISSIONAL_SEXO: null, PROFISSIONAL_RACA_COR: null,
        CO_NIVEL_ESCOLARIDADE: null, PROFISSIONAL_DEFICIENCIA: null, CO_TIPO_VINCULO: null, ...vazio,
      }),
    ]);
    const parsed = await parseWorkbook(await toFile(blob, 'formacao.xlsx'), LOOKUPS);
    const byRow = Object.fromEntries(parsed.rows.map((r) => [r.row, r.errors.map((e) => e.column)]));
    expect(byRow[4]).toEqual([]);
    expect(byRow[5]).toEqual(['CO_AREA_CONHECIMENTO_FORMACAO_ACADEMICA']);
    expect(parsed.rows.find((r) => r.row === 5)!.errors[0].message).toMatch(/diferente de 0/);
    // Tipo em branco equivale a 0 (Não informada)
    expect(byRow[6]).toEqual([]);
    expect(parsed.rows.find((r) => r.row === 6)!.values.co_tipo_formacao_academica).toBe('0');
    const v6 = parsed.rows.find((r) => r.row === 6)!.values;
    for (const col of ['profissional_quilombola', 'profissional_sexo', 'profissional_raca_cor', 'co_nivel_escolaridade', 'co_tipo_vinculo']) expect(v6[col]).toBe('0');
    expect(v6.profissional_deficiencia).toEqual(['0']);
  });

  it('completa CPF sem zeros à esquerda e troca número de residência não numérico por 00', async () => {
    const cpf = makeCpf(4567); // começa com zeros
    expect(cpf.startsWith('00')).toBe(true);
    const formatted = `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}`;
    const blob = await buildXlsx([
      row(cpf.replace(/^0+/, ''), { PROFISSIONAL_NU_ENDERECO_RES: 'S/N' }),
      row(formatted.replace(/^0+/, ''), { PROFISSIONAL_NU_ENDERECO_RES: '12A' }),
      row(makeCpf(4568), { PROFISSIONAL_NU_ENDERECO_RES: '123' }),
    ]);
    const parsed = await parseWorkbook(await toFile(blob, 'cpf.xlsx'), LOOKUPS);
    const [r4, r5, r6] = parsed.rows;
    expect(r4.values.profissional_cpf).toBe(cpf);
    expect(r4.values.profissional_nu_endereco_res).toBe('00');
    expect(r4.errors.map((e) => e.column)).not.toContain('PROFISSIONAL_CPF');
    expect(r5.values.profissional_nu_endereco_res).toBe('00');
    expect(r6.values.profissional_nu_endereco_res).toBe('123');
  });

  it('rejeita planilha sem a estrutura oficial', async () => {
    const ExcelJS = (await import('exceljs')).default;
    const wb = new ExcelJS.Workbook();
    wb.addWorksheet('x').addRow(['NOME', 'CPF']);
    const buf = await wb.xlsx.writeBuffer();
    await expect(parseWorkbook(new File([buf], 'x.xlsx'), LOOKUPS)).rejects.toThrow(/Estrutura não reconhecida/);
  });

  it('aceita o conteúdo do arquivo (worker), informa o progresso e recusa arquivo inválido', async () => {
    const blob = await buildXlsx(Array.from({ length: 600 }, (_, i) => row(makeCpf(1000 + i))));
    const progress: [number, number][] = [];
    const parsed = await parseWorkbook(await blob.arrayBuffer(), LOOKUPS, (done, total) => progress.push([done, total]));
    expect(parsed.rows).toHaveLength(600);
    expect(progress.length).toBeGreaterThanOrEqual(3);
    expect(progress.at(-1)![0]).toBe(progress.at(-1)![1]);
    await expect(parseWorkbook(new TextEncoder().encode('não é xlsx').buffer as ArrayBuffer, LOOKUPS)).rejects.toThrow(/Não foi possível ler/);
  });

  it('reconhece o modelo oficial vazio', async () => {
    const parsed = await parseWorkbook(new File([readFileSync(TEMPLATE_PATH)], 'modelo.xlsx'), LOOKUPS);
    expect(parsed.missingColumns).toEqual([]);
    expect(parsed.rows).toHaveLength(0);
  });

  it('preenche o modelo oficial mantendo cabeçalho, comentários e validações', async () => {
    const original = await JSZip.loadAsync(templateBuffer());
    const blob = await buildXlsx([row(makeCpf(1)), row(makeCpf(1), { CO_ENTIDADE: '17000002' })]);
    const out = await JSZip.loadAsync(await blob.arrayBuffer());
    expect(Object.keys(out.files).sort()).toEqual(Object.keys(original.files).sort());
    for (const f of ['xl/comments1.xml', 'xl/sharedStrings.xml', 'xl/styles.xml', 'xl/tables/table1.xml']) {
      expect(await out.file(f)!.async('string')).toBe(await original.file(f)!.async('string'));
    }
    const before = await original.file('xl/worksheets/sheet1.xml')!.async('string');
    const after = await out.file('xl/worksheets/sheet1.xml')!.async('string');
    const head = (x: string) => x.slice(0, x.indexOf('<row r="4"'));
    const tail = (x: string) => x.slice(x.indexOf('<row r="6"'));
    expect(head(after)).toBe(head(before)); // linhas 1–3 intactas
    expect(tail(after)).toBe(tail(before)); // demais linhas, validações e mesclagens intactas
    expect(after).toContain('<t xml:space="preserve">' + makeCpf(1) + '</t>');
    expect(after).toContain(`<c r="D4" s="28"><v>${excelDateSerial('1980-05-20')}</v></c>`);
  });

  it('converte datas para o formato de data do Excel', () => {
    expect(excelDateSerial('1900-03-01')).toBe(61);
    expect(excelDateSerial('20/05/1980')).toBe(excelDateSerial('1980-05-20'));
    expect(excelDateSerial('2024-02-30')).toBeNull();
  });
});
