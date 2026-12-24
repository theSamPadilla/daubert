// Loaded only when a user previews a spreadsheet or Office document. The
// renderer receives text, never markup, external relationships or code.
import { strFromU8, unzipSync } from 'fflate';
import { format } from 'ssf';
import Papa from 'papaparse';

export interface Sheet {
  rows: string[][];
  columns: number;
  limited: boolean;
}

export type DocumentPreview =
  | { kind: 'text'; text: string }
  | { kind: 'workbook'; names: string[]; sheet: (index: number) => Sheet };

export const MAX_ROWS = 5000;
export const MAX_COLUMNS = 128;
const MAX_CELL = 32768;
const TOO_LARGE = 'This document is too large to preview safely. Download the original to view it.';

export function delimited(text: string, tsv: boolean): DocumentPreview {
  const rows: string[][] = [];
  let columns = 0;
  let limited = false;
  Papa.parse<string[]>(text, {
    delimiter: tsv ? '\t' : '',
    step({ data, errors }, parser) {
      if (errors.some(e => e.type === 'Quotes')) throw new Error('Invalid quoted field');
      if (rows.length >= MAX_ROWS) {
        limited = true;
        parser.abort();
        return;
      }
      if (data.length > MAX_COLUMNS) limited = true;
      const row = data.slice(0, MAX_COLUMNS);
      rows.push(row);
      columns = Math.max(columns, row.length);
    },
  });
  return { kind: 'workbook', names: [tsv ? 'TSV' : 'CSV'], sheet: () => ({ rows, columns, limited }) };
}

function tags(node: Document | Element, tag: string): Element[] {
  return Array.from(node.getElementsByTagNameNS('*', tag));
}

function textRuns(node: Element) {
  return tags(node, 't').map(t => t.textContent).join('');
}

export function officePreview(bytes: Uint8Array, type: 'xlsx' | 'docx' | 'pptx'): DocumentPreview {
  const include = {
    xlsx: /^xl\/(?:workbook|styles|sharedStrings|worksheets\/[^/]+)\.xml$/,
    docx: /^word\/document\.xml$/,
    pptx: /^ppt\/slides\/slide\d+\.xml$/,
  }[type];
  // Bound allocation before decompression. Skip media, macros, external links
  // and every part that isn't necessary for reading the displayed values.
  let total = 0;
  let entries = 0;
  const files = unzipSync(bytes, {
    filter({ name, size, originalSize }) {
      if (++entries > 4096) throw new Error(TOO_LARGE);
      if (!include.test(name) && !(type === 'xlsx' && name === 'xl/_rels/workbook.xml.rels')) return false;
      const extent = Math.max(size, originalSize);
      total += extent;
      if (extent > 12 * 1024 * 1024 || total > 32 * 1024 * 1024 || originalSize > size * 500) {
        throw new Error(TOO_LARGE);
      }
      return true;
    },
  });
  function xml(path: string) {
    if (!files[path]) throw new Error('Missing document part');
    const source = strFromU8(files[path]);
    if (/<!DOCTYPE|<!ENTITY/i.test(source)) throw new Error('Unsupported document type');
    const doc = new DOMParser().parseFromString(source, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('Invalid document');
    return doc;
  }
  if (type === 'docx' || type === 'pptx') {
    const parts = Object.keys(files).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
    const text = parts.map((part, index) => {
      const paragraphs = tags(xml(part), 'p').map(textRuns).join('\n');
      return type === 'pptx' ? `Slide ${index + 1}\n${paragraphs}` : paragraphs;
    }).join('\n\n').trim();
    if (!text) throw new Error('No readable text');
    return { kind: 'text', text };
  }

  const workbook = xml('xl/workbook.xml');
  const date1904 = ['1', 'true'].includes(tags(workbook, 'workbookPr')[0]?.getAttribute('date1904') ?? '');
  const paths = new Map<string, string>();
  for (const rel of tags(xml('xl/_rels/workbook.xml.rels'), 'Relationship')) {
    const target = rel.getAttribute('Target') || '';
    if (rel.getAttribute('TargetMode') !== 'External' && /^(?:\/xl\/)?worksheets\/[^/]+\.xml$/.test(target)) {
      paths.set(rel.getAttribute('Id')!, target.startsWith('/') ? target.slice(1) : 'xl/' + target);
    }
  }
  const sheets = tags(workbook, 'sheet').map(s => ({
    name: s.getAttribute('name')!,
    path: paths.get(s.getAttribute('r:id')!),
  })).filter(s => s.path);
  if (!sheets.length) throw new Error('Missing worksheets');
  const strings = files['xl/sharedStrings.xml'] ? tags(xml('xl/sharedStrings.xml'), 'si').map(textRuns) : [];
  const style = files['xl/styles.xml'] ? xml('xl/styles.xml') : null;
  const custom = new Map<number, string>();
  if (style) {
    for (const f of tags(style, 'numFmt')) {
      const code = f.getAttribute('formatCode');
      if (code && code.length <= 255) custom.set(Number(f.getAttribute('numFmtId')), code);
    }
  }
  const cellStyles = style && tags(style, 'cellXfs')[0];
  const formats = cellStyles ? tags(cellStyles, 'xf').map(f => Number(f.getAttribute('numFmtId'))) : [];

  function cellText(cell: Element) {
    const type = cell.getAttribute('t');
    if (type === 'inlineStr') return textRuns(cell);
    const raw = cell.getElementsByTagNameNS('*', 'v')[0]?.textContent;
    if (!raw) {
      const formula = cell.getElementsByTagNameNS('*', 'f')[0];
      return formula ? (formula.textContent ? '=' + formula.textContent : '[No saved result]') : '';
    }
    if (type === 's') return strings[Number(raw)] ?? '';
    if (type === 'b') return raw === '1' ? 'TRUE' : 'FALSE';
    if (type && type !== 'n') return raw;
    const id = formats[Number(cell.getAttribute('s'))];
    if (!Number.isFinite(Number(raw))) return raw;
    // Excel General displays up to 15 significant digits. Leave integers
    // untouched so identifiers cannot be rounded by the JS number parser.
    if (!id) return /[.eE]/.test(raw) ? String(Number(Number(raw).toPrecision(15))) : raw;
    try {
      return format(custom.get(id) || id, Number(raw), { date1904 }) || raw;
    } catch {
      return raw;
    }
  }

  return {
    kind: 'workbook',
    names: sheets.map(s => s.name),
    sheet(index) {
      // Ignore the untrusted dimension hint. A single far-away cell must
      // never allocate a grid that spans Excel's entire address space.
      const rows: string[][] = [];
      let columns = 0;
      let limited = false;
      const sheet = xml(sheets[index].path!);
      const cells = sheet.getElementsByTagNameNS('*', 'c');
      let textSize = 0;
      for (let i = 0, count = cells.length; i < count; i++) {
        const cell = cells[i];
        const ref = /^([A-Z]{1,3})(\d{1,7})$/.exec(cell.getAttribute('r') || '');
        if (!ref) { limited = true; continue; }
        const row = Number(ref[2]) - 1;
        const col = [...ref[1]].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1;
        if (row < 0 || row >= MAX_ROWS || col >= MAX_COLUMNS) { limited = true; continue; }
        const value = cellText(cell);
        if (!value) continue;
        if ((textSize += value.length) > 8_000_000) throw new Error(TOO_LARGE);
        if (value.length > MAX_CELL) limited = true;
        (rows[row] ??= [])[col] = value.slice(0, MAX_CELL);
        columns = Math.max(columns, col + 1);
      }
      return { rows, columns, limited };
    },
  };
}
