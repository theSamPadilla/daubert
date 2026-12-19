import { TableData } from '../../productions/table-data';
import { buildFontOverrideCss, RenderOptions } from '../render-options';
import { BASE_STYLES, CHRONOLOGY_STYLES, CSP_META } from './styles';
import { escapeHtml, sanitizeUrl } from './util';

export const TABLE_STYLES = `
  .plain-table { font-variant-numeric:tabular-nums; }
  .plain-table th, .plain-table td { padding:9pt 7pt; white-space:pre-wrap; }
  .plain-table.wide th, .plain-table.wide td { padding: 5pt 3pt; }
  .plain-table a { text-decoration: underline; }
  .plain-table tbody tr:nth-child(even) { background:#f3f7fa; }
  .plain-table td:first-child { font-weight:600; }
  .plain-table.totals td:last-child { background:#e2f4ef; color:#105345; font-weight:700; }
  .plain-table.totals th:last-child { background:#17675b; }
  .table-note { margin-top:12pt; white-space:pre-wrap; font-size:0.92em; color:#384c5e; overflow-wrap:anywhere; }
`;

type Cell = TableData['rows'][number][number];
function renderCell(value: Cell) {
  if (typeof value === 'string') return escapeHtml(value);
  const label = escapeHtml(value.label);
  const href = sanitizeUrl(value.url);
  return href === '#' ? label : '<a href="' + escapeHtml(href) + '">' + label + '</a>';
}

export function renderTableBody(data: TableData) {
  // Keep long linked identifiers readable when many columns share a printed page.
  const wide = data.columns.length >= 8;
  const linked = data.columns.map((_, j) => wide && data.rows.some(row =>
    typeof row[j] !== 'string' && row[j].label.length > 20));
  const units = data.columns.length + linked.filter(Boolean).length;
  const header = data.columns.map((c, j) => {
    const width = linked[j] ? ' style="width:' + (200 / units) + '%"' : '';
    return '<th scope="col"' + width + '>' + escapeHtml(c) + '</th>';
  }).join('');
  const rows = data.rows.map(r => '<tr>' + r.map(value => '<td>' + renderCell(value) + '</td>').join('') + '</tr>').join('');
  const note = data.note ? '<p class="table-note">' + escapeHtml(data.note) + '</p>' : '';
  return '<table class="chronology plain-table' + (wide ? ' wide' : '') + (data.emphasizeLastColumn ? ' totals' : '') +
    '"><thead><tr>' + header + '</tr></thead><tbody>' + rows + '</tbody></table>' + note;
}

export function renderTable(name: string, data: TableData, opts?: RenderOptions) {
  return `<!DOCTYPE html><html><head><meta charset="utf-8">${CSP_META}<title>${escapeHtml(name)}</title>
<style>${BASE_STYLES}${CHRONOLOGY_STYLES}${TABLE_STYLES}${buildFontOverrideCss(opts)}</style></head>
<body><h1 class="chronology-title">${escapeHtml(name)}</h1>${renderTableBody(data)}</body></html>`;
}

export function renderTableCsv(data: TableData) {
  const cell = (value: Cell) => {
    const text = typeof value === 'string' ? value : value.label;
    // Prevent formula evaluation when opening user-entered text in a spreadsheet.
    const literal = /^\s*[=+@-]/.test(text) && !/^[+-]?\d+(\.\d+)?$/.test(text) ? "'" + text : text;
    return '"' + literal.replace(/"/g, '""') + '"';
  };
  return '\uFEFF' + [data.columns, ...data.rows].map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';
}
