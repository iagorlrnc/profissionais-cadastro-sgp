import { describe, expect, it } from 'vitest';
import { buildInconsistencyXlsx, inconsistencyFileName, serverInconsistencies, sortInconsistencies } from './inconsistencias';

describe('planilha de inconsistências', () => {
  const items = [
    { row: 12, column: 'B · PROFISSIONAL_NOME', problem: 'Campo obrigatório.' },
    { row: 5, column: 'AI · CO_FUNCAO', problem: 'Código 99 não pertence ao domínio oficial.' },
    { row: 5, column: 'A · PROFISSIONAL_CPF', problem: 'CPF inválido.' },
    { row: 7, column: '', problem: 'Linha não importada: o mesmo CPF tem erro na(s) linha(s) 5.' },
  ];

  it('ordena por linha e coluna (letras em ordem de planilha)', () => {
    expect(sortInconsistencies(items).map((i) => `${i.row}:${i.column.split(' ')[0]}`)).toEqual(['5:A', '5:AI', '7:', '12:B']);
  });

  it('gera o XLSX com linha, coluna e problema', async () => {
    const ExcelJS = (await import('exceljs')).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await buildInconsistencyXlsx(items, 'teste'));
    const ws = wb.worksheets[0];
    expect(ws.name).toBe('Inconsistências');
    const rows = ws.getSheetValues().slice(1).map((r) => (r as unknown[]).slice(1));
    expect(rows).toEqual([
      ['Linha', 'Coluna', 'Problema'],
      [5, 'A · PROFISSIONAL_CPF', 'CPF inválido.'],
      [5, 'AI · CO_FUNCAO', 'Código 99 não pertence ao domínio oficial.'],
      [7, '—', 'Linha não importada: o mesmo CPF tem erro na(s) linha(s) 5.'],
      [12, 'B · PROFISSIONAL_NOME', 'Campo obrigatório.'],
    ]);
  });

  it('monta o nome do arquivo a partir da planilha importada', () => {
    expect(inconsistencyFileName('rede TO 2026.xlsx')).toBe('inconsistencias-rede TO 2026.xlsx');
    expect(inconsistencyFileName('a/b:c.XLSX')).toBe('inconsistencias-a_b_c.xlsx');
  });

  it('converte erros recusados na gravação (por campo ou pela linha inteira)', () => {
    const out = serverInconsistencies([
      { rows: [4, 5], message: 'Dados inválidos', fields: { PROFISSIONAL_E_MAIL: 'E-mail inválido.' } },
      { rows: [9], message: 'CPF já cadastrado em outra rede.', fields: null },
    ], (k) => `X · ${k}`);
    expect(out).toEqual([
      { row: 4, column: 'X · PROFISSIONAL_E_MAIL', problem: 'Recusado na gravação: E-mail inválido.' },
      { row: 5, column: 'X · PROFISSIONAL_E_MAIL', problem: 'Recusado na gravação: E-mail inválido.' },
      { row: 9, column: '', problem: 'Recusado na gravação: CPF já cadastrado em outra rede.' },
    ]);
  });
});
