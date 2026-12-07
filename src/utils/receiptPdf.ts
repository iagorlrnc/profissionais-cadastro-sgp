/**
 * Comprovante de cadastro em PDF (gerado no navegador, apenas com os dados que a própria pessoa enviou).
 */
import type { jsPDF } from 'jspdf';
import { FIELDS, GROUP_LABELS, type FieldDef, type FieldGroup } from '@/schemas/fields';
import { EXTRA_INEP_FIELD, type FormValues } from '@/schemas/professional';
import type { LookupItem, Municipio, Uf } from '@/types';
import { displayCep, displayCpf, displayPhone, formatDate, formatDateTime } from './format';
import { onlyDigits } from './masks';

export interface ReceiptContext {
  lookups: LookupItem[];
  ufs: Uf[];
  municipios: Municipio[];
  institutions: { co_entidade: string; nome: string }[];
}

export interface ReceiptMeta {
  orgName: string;
  protocolo: string;
  registradoEm: string;
}

export interface ReceiptSection {
  title: string;
  rows: [label: string, value: string][];
}

export interface ReceiptData extends ReceiptMeta {
  nome: string;
  cpf: string;
  sections: ReceiptSection[];
  lotacoes: { inep: string; nome: string }[];
}

const EMPTY = 'Não informado';
const SECTION_ORDER: FieldGroup[] = ['identificacao', 'endereco', 'caracteristicas', 'formacao', 'vinculo'];

function displayValue(d: FieldDef, raw: string | string[] | undefined, ctx: ReceiptContext, values: FormValues): string {
  const lookup = (code: string) => {
    const item = ctx.lookups.find((l) => l.domain === d.domain && l.code === Number(code));
    return item ? `${item.description} (${code})` : `Código ${code}`;
  };
  if (d.kind === 'multicode') {
    const list = Array.isArray(raw) ? raw : [];
    return list.length ? list.map(lookup).join('; ') : EMPTY;
  }
  const v = String(raw ?? '').trim();
  if (!v) return EMPTY;
  switch (d.kind) {
    case 'code':
      return lookup(v);
    case 'cpf':
      return displayCpf(onlyDigits(v));
    case 'phone':
      return displayPhone(onlyDigits(v));
    case 'cep':
      return displayCep(onlyDigits(v));
    case 'date':
      return formatDate(v);
    case 'uf': {
      const uf = ctx.ufs.find((u) => u.code === Number(v));
      return uf ? `${uf.nome} (${uf.sigla})` : `Código ${v}`;
    }
    case 'municipio': {
      const m = ctx.municipios.find((x) => x.code === Number(v));
      const uf = ctx.ufs.find((u) => u.code === Number(values.profissional_co_uf_res));
      return m ? `${m.nome}${uf ? ` - ${uf.sigla}` : ''} (${v})` : `Código IBGE ${v}`;
    }
    case 'number':
      return `${v} horas`;
    case 'house':
      return v.toUpperCase();
    case 'email':
      return v.toLowerCase();
    default:
      return v.replace(/\s+/g, ' ');
  }
}

/** Converte os valores do formulário em seções legíveis para o comprovante */
export function buildReceiptData(values: FormValues, ctx: ReceiptContext, meta: ReceiptMeta): ReceiptData {
  const sections = SECTION_ORDER.map((group) => ({
    title: GROUP_LABELS[group],
    rows: FIELDS.filter((d) => d.group === group && d.column !== 'co_entidade').map(
      (d) => [d.label, displayValue(d, values[d.column], ctx, values)] as [string, string],
    ),
  }));

  const extras = Array.isArray(values[EXTRA_INEP_FIELD]) ? (values[EXTRA_INEP_FIELD] as string[]) : [];
  const codes = [String(values.co_entidade ?? ''), ...extras].map(onlyDigits).filter(Boolean);
  const lotacoes = codes.map((inep) => ({
    inep,
    nome: inep === '99999999' ? 'Lotação na rede (sem instituição específica)' : (ctx.institutions.find((i) => i.co_entidade === inep)?.nome ?? 'Instituição não identificada pelo código'),
  }));

  return {
    ...meta,
    nome: String(values.profissional_nome ?? '').trim().replace(/\s+/g, ' '),
    cpf: displayCpf(onlyDigits(String(values.profissional_cpf ?? ''))),
    sections,
    lotacoes,
  };
}

// ------------------------------------------------------------------ desenho do PDF

const BRAND: [number, number, number] = [30, 58, 95];
const BRAND_LIGHT: [number, number, number] = [238, 243, 247];
const TEXT: [number, number, number] = [30, 41, 59];
const MUTED: [number, number, number] = [100, 116, 139];
const LINE: [number, number, number] = [203, 213, 225];
const MARGIN = 14;

/** Permite quebrar rótulos longos em "/" (ex.: habilidades/superdotação) */
const breakable = (label: string) => (label.length > 20 ? label.replace(/\//g, ' / ') : label);

type Cell = string | { content: string; colSpan: number };

/** Agrupa os pares rótulo/valor em linhas com duas colunas de dados (o último par ocupa a linha toda) */
function pairRows(rows: [string, string][]): Cell[][] {
  const out: Cell[][] = [];
  for (let i = 0; i < rows.length; i += 2) {
    const [a, b] = [rows[i], rows[i + 1]];
    out.push(b ? [breakable(a[0]), a[1], breakable(b[0]), b[1]] : [breakable(a[0]), { content: a[1], colSpan: 3 }]);
  }
  return out;
}

export async function buildReceiptPdf(data: ReceiptData): Promise<Blob> {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc: jsPDF = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const contentW = pageW - MARGIN * 2;
  const geradoEm = formatDateTime(new Date().toISOString());

  doc.setProperties({
    title: `Comprovante de cadastro - protocolo ${data.protocolo}`,
    subject: 'Cadastro de Profissional da Educação',
    author: data.orgName,
    creator: 'SGP Profissionais da Educação',
  });

  // Cabeçalho
  doc.setFillColor(...BRAND);
  doc.rect(0, 0, pageW, 30, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(data.orgName, MARGIN, 13);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text('Cadastro de Profissionais da Educação', MARGIN, 19.5);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('COMPROVANTE DE CADASTRO', pageW - MARGIN, 13, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(`Emitido em ${geradoEm}`, pageW - MARGIN, 19.5, { align: 'right' });

  // Quadro do protocolo
  let y = 38;
  const boxH = 30;
  doc.setFillColor(...BRAND_LIGHT);
  doc.setDrawColor(...LINE);
  doc.roundedRect(MARGIN, y, contentW, boxH, 2.5, 2.5, 'FD');
  doc.setTextColor(...MUTED);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text('NÚMERO DO PROTOCOLO', MARGIN + 6, y + 8);
  doc.setTextColor(...BRAND);
  doc.setFont('courier', 'bold');
  doc.setFontSize(24);
  doc.text(data.protocolo, MARGIN + 6, y + 19);
  doc.setTextColor(...MUTED);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.text('Informe este número à secretaria de educação para consultar ou corrigir o cadastro.', MARGIN + 6, y + 25.5);

  const infoX = MARGIN + contentW * 0.5;
  const info: [string, string][] = [
    ['Profissional', data.nome],
    ['CPF', data.cpf],
    ['Enviado em', formatDateTime(data.registradoEm)],
  ];
  info.forEach(([k, v], i) => {
    const ly = y + 8 + i * 7;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(...MUTED);
    doc.text(k.toUpperCase(), infoX, ly);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(...TEXT);
    // Reduz a fonte para nomes longos em vez de cortá-los
    const maxW = MARGIN + contentW - 5 - (infoX + 24);
    let size = 9.5;
    while (size > 6.5 && doc.getTextWidth(v) * (size / doc.getFontSize()) > maxW) size -= 0.5;
    doc.setFontSize(size);
    doc.text(doc.splitTextToSize(v, maxW)[0] as string, infoX + 24, ly);
  });
  y += boxH + 8;

  // Seções com os dados informados
  const tableBase = {
    theme: 'grid' as const,
    margin: { left: MARGIN, right: MARGIN, top: 16, bottom: 22 },
    styles: { font: 'helvetica', fontSize: 8.5, cellPadding: { top: 2, right: 2.5, bottom: 2, left: 2.5 }, textColor: TEXT, lineColor: LINE, lineWidth: 0.2, valign: 'middle' as const, overflow: 'linebreak' as const },
    headStyles: { fillColor: BRAND, textColor: [255, 255, 255] as [number, number, number], fontStyle: 'bold' as const, fontSize: 9.5, cellPadding: { top: 2.6, right: 3, bottom: 2.6, left: 3 } },
  };
  const labelStyle = { fontStyle: 'bold' as const, textColor: MUTED, fillColor: [248, 250, 252] as [number, number, number], fontSize: 7.8 };
  const lastY = () => (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y;

  data.sections.forEach((section, index) => {
    autoTable(doc, {
      ...tableBase,
      startY: index === 0 ? y : lastY() + 6,
      head: [[{ content: section.title, colSpan: 4 }]],
      body: pairRows(section.rows),
      columnStyles: {
        0: { ...labelStyle, cellWidth: contentW * 0.18 },
        1: { cellWidth: contentW * 0.32 },
        2: { ...labelStyle, cellWidth: contentW * 0.18 },
        3: { cellWidth: contentW * 0.32 },
      },
      rowPageBreak: 'avoid',
      pageBreak: 'avoid', // não divide uma seção entre páginas
    });
  });

  // Lotações (um vínculo por código INEP)
  autoTable(doc, {
    ...tableBase,
    startY: lastY() + 6,
    head: [
      [{ content: `Lotações informadas (${data.lotacoes.length} ${data.lotacoes.length === 1 ? 'vínculo' : 'vínculos'})`, colSpan: 3 }],
      ['#', 'Código INEP', 'Instituição de ensino ou rede'],
    ],
    body: data.lotacoes.map((l, i) => [String(i + 1), l.inep, l.nome]),
    columnStyles: {
      0: { cellWidth: 10, halign: 'center', textColor: MUTED },
      1: { cellWidth: 34, font: 'courier', fontStyle: 'bold' },
      2: {},
    },
    didParseCell: (hook) => {
      if (hook.section === 'head' && hook.row.index === 1) {
        hook.cell.styles.fillColor = BRAND_LIGHT;
        hook.cell.styles.textColor = BRAND;
        hook.cell.styles.fontSize = 8;
      }
    },
  });

  // Observações finais
  let ny = lastY() + 8;
  const notes = [
    data.lotacoes.length > 1
      ? 'Cada código INEP corresponde a um vínculo registrado com os mesmos dados de vínculo informados acima.'
      : 'O vínculo foi registrado com os dados informados acima.',
    'Os dados foram enviados à secretaria de educação e serão analisados pela equipe responsável. Para corrigir alguma informação, procure a secretaria informando o número do protocolo.',
    'Este comprovante contém dados pessoais protegidos pela Lei Geral de Proteção de Dados Pessoais (Lei nº 13.709/2018). Guarde-o em local seguro.',
  ];
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  const noteLines = notes.flatMap((n) => doc.splitTextToSize(`•  ${n}`, contentW - 8) as string[]);
  const notesH = noteLines.length * 4 + 10;
  if (ny + notesH > pageH - 22) {
    doc.addPage();
    ny = 16;
  }
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(...LINE);
  doc.roundedRect(MARGIN, ny, contentW, notesH, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...BRAND);
  doc.text('Observações', MARGIN + 4, ny + 6);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(...TEXT);
  doc.text(noteLines, MARGIN + 4, ny + 11);

  // Rodapé em todas as páginas
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setDrawColor(...LINE);
    doc.setLineWidth(0.2);
    doc.line(MARGIN, pageH - 14, pageW - MARGIN, pageH - 14);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...MUTED);
    doc.text(`${data.orgName} · Protocolo ${data.protocolo}`, MARGIN, pageH - 9);
    doc.text(`Página ${p} de ${pages}`, pageW - MARGIN, pageH - 9, { align: 'right' });
  }

  return doc.output('blob');
}

export const receiptFileName = (protocolo: string) => `comprovante-cadastro-${protocolo}.pdf`;
