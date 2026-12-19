import { TableData } from '../../productions/table-data';
import { buildFontOverrideCss, RenderOptions } from '../render-options';
import { BASE_STYLES, CHRONOLOGY_STYLES, CSP_META } from './styles';
import { escapeHtml } from './util';

export const TABLE_STYLES = `
  .plain-table { font-variant-numeric:tabular-nums; }
  .plain-table th, .plain-table td { padding:9pt 7pt; white-space:pre-wrap; }
  .plain-table tbody tr:nth-child(even) { background:#f3f7fa; }
  .plain-table td:first-child { font-weight:600; }
  .plain-table.totals td:last-child { background:#e2f4ef; color:#105345; font-weight:700; }
  .plain-table.totals th:last-child { background:#17675b; }
  .table-note { margin-top:12pt; white-space:pre-wrap; font-size:0.92em; color:#384c5e; overflow-wrap:anywhere; }
`;

export function renderTableBody(data: TableData) {
  const header = data.columns.map(c => '<th scope="col">' + escapeHtml(c) + '</th>').join('');
  const rows = data.rows.map(r => '<tr>' + r.map(value => '<td>' + escapeHtml(value) + '</td>').join('') + '</tr>').join('');
  const note = data.note ? '<p class="table-note">' + escapeHtml(data.note) + '</p>' : '';
  return '<table class="chronology plain-table' + (data.emphasizeLastColumn ? ' totals' : '') +
    '"><thead><tr>' + header + '</tr></thead><tbody>' + rows + '</tbody></table>' + note;
}

export function renderTable(name: string, data: TableData, opts?: RenderOptions) {
  return `<!DOCTYPE html><html><head><meta charset="utf-8">${CSP_META}<title>${escapeHtml(name)}</title>
<style>${BASE_STYLES}${CHRONOLOGY_STYLES}${TABLE_STYLES}${buildFontOverrideCss(opts)}</style></head>
<body><h1 class="chronology-title">${escapeHtml(name)}</h1>${renderTableBody(data)}</body></html>`;
}

export function renderTableCsv(data: TableData) {
  const cell = (text: string) => {
    // Prevent formula evaluation when opening user-entered text in a spreadsheet.
    const literal = /^\s*[=+@-]/.test(text) && !/^[+-]?\d+(\.\d+)?$/.test(text) ? "'" + text : text;
    return '"' + literal.replace(/"/g, '""') + '"';
  };
  return '\uFEFF' + [data.columns, ...data.rows].map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';
}
