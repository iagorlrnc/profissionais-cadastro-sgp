import { describe, expect, it } from 'vitest';
import { classifyHeader, parseDependencia, parseInstitutionRows, parseInstitutionWorkbook } from './institutionSheet';

const HEADER = [
  'Código IBGE do Município*',
  'Código INEP da Instituição de Ensino ou Rede (99999999) que o Profissional da Educação está Lotado*',
  'Nome da Instituição de Ensino*',
  'Dependência Administrativa*',
];
// Modelo oficial: título na linha 1, linha 2 vazia, cabeçalho na linha 3 e dados a partir da linha 4
const sheet = (...rows: string[][]) => [['Instituição/Lotação'], [], HEADER, ...rows];

describe('classifyHeader', () => {
  it('reconhece o cabeçalho do modelo e os identificadores técnicos', () => {
    expect(HEADER.map(classifyHeader)).toEqual(['co_municipio', 'co_entidade', 'nome', 'dependencia']);
    expect(['CO_MUNICIPIO', 'CO_ENTIDADE', 'NO_ENTIDADE', 'NO_DEPENDENCIA'].map(classifyHeader)).toEqual(['co_municipio', 'co_entidade', 'nome', 'dependencia']);
    expect(['Nome do Município', 'NO_MUNICIPIO', 'UF', 'Localização'].map(classifyHeader)).toEqual([null, null, null, null]);
  });
});

describe('parseDependencia', () => {
  it('aceita códigos 1/2 e os textos Estadual/Municipal', () => {
    expect(parseDependencia('1').value).toBe('estadual');
    expect(parseDependencia('2.0').value).toBe('municipal');
    expect(parseDependencia('1. Estadual').value).toBe('estadual');
    expect(parseDependencia(' MUNICIPAL ').value).toBe('municipal');
    expect(parseDependencia('Estadual').value).toBe('estadual');
  });
  it('aceita 0 / "Não informada" (instituição sem dependência)', () => {
    expect(parseDependencia('0')).toEqual({ value: 'nao_informada' });
    expect(parseDependencia('0.0').value).toBe('nao_informada');
    expect(parseDependencia('Não informada').value).toBe('nao_informada');
    expect(parseDependencia('NAO INFORMADO').value).toBe('nao_informada');
  });
  it('recusa outros códigos e vazio', () => {
    expect(parseDependencia('3').error).toMatch(/Código 3/);
    expect(parseDependencia('Federal').error).toMatch(/não aceito/);
    expect(parseDependencia('').error).toBe('Campo obrigatório.');
  });
});

describe('parseInstitutionRows', () => {
  it('lê os dados a partir da linha 4 e ignora linhas vazias', () => {
    const r = parseInstitutionRows(sheet(['1721000', '17010535', '  Colégio   Estadual São Pedro ', '1'], ['', '', '', ''], ['1700251', '17038332.0', 'Escola Municipal', 'Municipal']), 17);
    expect(r.headerRow).toBe(3);
    expect(r.missingColumns).toEqual([]);
    expect(r.rows.map((x) => [x.row, x.co_entidade, x.nome, x.co_municipio, x.dependencia, x.errors.length])).toEqual([
      [4, '17010535', 'Colégio Estadual São Pedro', '1721000', 'estadual', 0],
      [6, '17038332', 'Escola Municipal', '1700251', 'municipal', 0],
    ]);
  });

  it('aponta erros por coluna, município de outra UF e INEP repetido', () => {
    const r = parseInstitutionRows(sheet(
      ['1721000', '1701053', 'Escola A', '1'],
      ['2111300', '17010535', 'Escola B', '2'],
      ['1721000', '17010535', 'Escola C', ''],
      ['1721000', '17010536', '', 'Federal'],
    ), 17);
    const errs = r.rows.map((x) => x.errors.map((e) => `${e.letter}:${e.column}`));
    expect(errs).toEqual([['B:co_entidade'], ['A:co_municipio'], ['B:co_entidade', 'D:dependencia'], ['C:nome', 'D:dependencia']]);
    expect(r.rows[1].errors[0].message).toMatch(/UF da rede/);
    expect(r.rows[2].errors[0].message).toMatch(/linha 5/);
  });

  it('aceita planilhas com cabeçalhos em várias linhas e colunas extras', () => {
    const r = parseInstitutionRows([
      ['UF', 'Código do Município', 'Nome do Município', 'Código da INEP', 'Nome da Escola', 'Localização', 'Dependência Administrativa'],
      ['SG_UF', 'CO_MUNICIPIO', 'NO_MUNICIPIO', 'CO_ENTIDADE', 'NO_ENTIDADE', 'NO_CATEGORIA', 'NO_DEPENDENCIA'],
      ['TO', '1700251', 'Abreulândia', '17010535', 'Colégio', 'Urbana', 'Estadual'],
    ]);
    expect(r.headerRow).toBe(1);
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]).toMatchObject({ row: 3, co_municipio: '1700251', co_entidade: '17010535', nome: 'Colégio', dependencia: 'estadual', errors: [] });
  });

  it('não confunde linha de dados que menciona "INEP" com cabeçalho', () => {
    const r = parseInstitutionRows(sheet(['1721000', '17010535', 'Escola A', '1'], ['1721000', '1709000', 'INEP Curto', '2'], ['1721000', '17010537', 'Escola C', '2']), 17);
    expect(r.headerRow).toBe(3);
    expect(r.rows.map((x) => x.row)).toEqual([4, 5, 6]);
    expect(r.rows[1].errors.map((e) => e.column)).toEqual(['co_entidade']);
  });

  it('informa colunas ausentes', () => {
    expect(parseInstitutionRows([['Código INEP', 'Nome']]).missingColumns).toEqual(['Código IBGE do Município', 'Dependência Administrativa']);
    expect(parseInstitutionRows([['qualquer coisa']]).missingColumns).toHaveLength(4);
  });

  it('lê planilha salva com notas e tabelas em caminho absoluto (ex.: /xl/comments/comment1.xml)', async () => {
    const JSZip = (await import('jszip')).default;
    const { readFileSync } = await import('node:fs');
    const zip = await JSZip.loadAsync(readFileSync('public/modelo/modelo-cadastro-instituicao-ensino.xlsx'));
    const rels = 'xl/worksheets/_rels/sheet1.xml.rels';
    const comments = Object.keys(zip.files).find((n) => /^xl\/comments\d+\.xml$/.test(n));
    expect(comments).toBeTruthy();
    zip.file('xl/comments/comment1.xml', await zip.file(comments!)!.async('string'));
    zip.remove(comments!);
    const xml = await zip.file(rels)!.async('string');
    const absolute = xml.replace(/Target="[^"]*comments\d+\.xml"/, 'Target="/xl/comments/comment1.xml"').replace(/Target="\.\.\//g, 'Target="/xl/');
    expect(absolute).toContain('Target="/xl/comments/comment1.xml"');
    zip.file(rels, absolute);
    const buf = await zip.generateAsync({ type: 'arraybuffer' });
    const r = await parseInstitutionWorkbook(buf, 17);
    expect(r.headerRow).toBe(3);
  });
});
