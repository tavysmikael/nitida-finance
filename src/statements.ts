import { kinds, validDate, type Entry, type Kind } from './finance.ts';

export const maxBytes = 512 * 1024;

export interface Statement {
  rows: { line: number; entry: Entry }[];
  errors: { line: number; reason: string }[];
}

function parseCents(value: string) {
  const match = /^([+-]?)(\d{1,10})[.,](\d{2})$/.exec(value);
  if (!match) return null;
  return (Number(match[2]) * 100 + Number(match[3])) * (match[1] === '-' ? -1 : 1);
}

export function parseStatement(input: string, format: 'csv' | 'ofx'): Statement {
  const result: Statement = { rows: [], errors: [] };
  if (!input.trim() || input.length > maxBytes || input.includes('\0')) {
    throw new Error('Arquivo vazio, inválido ou acima do limite de 512 KB.');
  }
  const ids = new Set<string>();
  function add(line: number, date: string, description: string, amount: string, kind: string, id = '') {
    const cents = parseCents(amount);
    const positive = kind === 'receita' || kind === 'estorno';
    const negative = ['despesa', 'compra', 'pagamento'].includes(kind);
    if (!validDate(date) || !description || description.length > 256 || !cents ||
        !kinds.some((item) => item === kind) || (positive && cents < 0) ||
        (negative && cents > 0) || id.length > 255) {
      result.errors.push({ line, reason: 'Verifique data, descrição, valor, tipo e identificador.' });
      return;
    }
    if (id && ids.has(id)) {
      result.errors.push({ line, reason: 'Identificador repetido no mesmo arquivo.' });
      return;
    }
    if (id) ids.add(id);
    result.rows.push({ line, entry: { date, description, cents, kind: kind as Kind, externalId: id || null } });
  }

  if (format === 'csv') {
    const [header, ...lines] = input.replace(/^\uFEFF/, '').split(/\r?\n/);
    if (header.trim() !== 'data;descricao;valor;tipo;id') throw new Error('Cabeçalho CSV não reconhecido.');
    lines.forEach((row, index) => {
      if (!row.trim()) return;
      const fields = /^([^;]*);("(?:[^"]|"")*"|[^;"]*);([^;]*);([^;]*);([^;]*)$/.exec(row);
      if (!fields) {
        result.errors.push({ line: index + 2, reason: 'Esperadas cinco colunas separadas por ponto e vírgula.' });
        return;
      }
      const [, date, rawDescription, amount, kind, id] = fields;
      const description = rawDescription.startsWith('"')
        ? rawDescription.slice(1, -1).replace(/""/g, '"') : rawDescription;
      add(index + 2, date.trim(), description.trim(), amount.trim(), kind.trim(), id.trim());
    });
  } else {
    const currency = /<CURDEF>\s*([^<\s]+)/i.exec(input)?.[1]?.toUpperCase();
    if (currency && currency !== 'BRL') throw new Error('O extrato OFX deve estar em reais (BRL).');
    const list = /<BANKTRANLIST>([\s\S]*?)<\/BANKTRANLIST>/i.exec(input)?.[1];
    if (!/<OFX>/i.test(input) || !/<\/OFX>\s*$/i.test(input) || !list ||
        [...input.matchAll(/<BANKTRANLIST>/gi)].length !== 1) {
      throw new Error('OFX inválido ou com mais de um extrato.');
    }
    const field = (block: string, name: string) =>
      new RegExp('<' + name + '>([^<\r\n]*)', 'i').exec(block)?.[1].trim() ?? '';
    const blocks = [...list.matchAll(/<STMTTRN>([\s\S]*?)<\/STMTTRN>/gi)];
    if (blocks.length !== [...list.matchAll(/<STMTTRN>/gi)].length) {
      throw new Error('OFX contém lançamento incompleto.');
    }
    blocks.forEach(([, block], index) => {
      const amount = field(block, 'TRNAMT');
      const rawDate = field(block, 'DTPOSTED');
      const date = rawDate.replace(/^(\d{4})(\d{2})(\d{2}).*$/, '$1-$2-$3');
      const kind = field(block, 'TRNTYPE').toUpperCase() === 'XFER'
        ? 'transferencia' : Number(amount) > 0 ? 'receita' : 'despesa';
      add(index + 1, date, field(block, 'NAME') || field(block, 'MEMO'), amount, kind, field(block, 'FITID'));
    });
  }

  if (!result.rows.length && !result.errors.length) throw new Error('O arquivo não contém lançamentos.');
  return result;
}

export const demoStatement = `data;descricao;valor;tipo;id
2026-12-01;Salário fictício;4800,00;receita;demo-1
2026-12-04;Mercado do Bairro;-186,90;despesa;demo-2
2026-12-05;Café da Praça;-24,00;despesa;demo-3
2026-12-05;Café da Praça;-24,00;despesa;demo-4
2026-12-08;Livraria • parcela 1 de 3;-120,00;compra;demo-5
2026-12-09;Estorno da livraria;30,00;estorno;demo-6
2026-12-10;Envio para reserva;-500,00;transferencia;demo-7
2026-12-12;Pagamento de fatura;-90,00;pagamento;demo-8
`;
