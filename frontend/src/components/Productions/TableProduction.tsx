'use client';

import { useState, type ClipboardEvent } from 'react';
import { FaLink, FaLinkSlash, FaPenToSquare, FaPlus, FaXmark } from 'react-icons/fa6';
import { apiClient, type Production } from '@/lib/api-client';
import { Button, Modal } from '@/components/ui';

type Cell = string | { label: string; url: string };
type TableData = {
  columns: string[];
  rows: Cell[][];
  note?: string;
  emphasizeLastColumn?: boolean;
};

function validUrl(url: string) {
  if (!/^https?:\/\/[^\s\\]+$/i.test(url)) return false;
  try { return !!new URL(url).hostname; } catch { return false; }
}

function CellValue({ value }: { value: Cell }) {
  if (typeof value === 'string') return <>{value}</>;
  if (!validUrl(value.url)) return <>{value.label}</>;
  return <a href={value.url} target="_blank" rel="noopener noreferrer" className="text-brand underline underline-offset-2">{value.label}</a>;
}

const emptyRow = (width: number) => Array<string>(width).fill('');
const cellStyle = 'w-full min-w-0 px-3 py-2 bg-transparent text-sm focus:outline-none focus:ring-2 focus:ring-inset focus:ring-brand';
const removeStyle = 'p-2 text-ink-faint hover:text-redline focus:text-redline';

// A paste starting in the header uses the first line as headings. Grow both
// dimensions as needed and leave everything outside the pasted rectangle alone.
export function pasteGrid(data: TableData, row: number, column: number, text: string): TableData {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n').map(r => r.split('\t'));
  const width = lines.reduce((w, cells) => Math.max(w, column + cells.length), data.columns.length);
  const height = Math.max(data.rows.length, row + lines.length);
  if (width > 24 || height > 2000) throw new Error('Tables support up to 24 columns and 2,000 rows.');
  const columns = Array.from({ length: width }, (_, i) => data.columns[i] ?? 'Column ' + (i + 1));
  const rows = Array.from({ length: height }, (_, i) => {
    const existing = data.rows[i] ?? [];
    return [...existing, ...emptyRow(width - existing.length)];
  });
  lines.forEach((cells, i) => {
    const target = row + i === -1 ? columns : rows[row + i];
    cells.forEach((value, j) => { target[column + j] = value; });
  });
  return { ...data, columns, rows };
}

export function TableProduction({ production, onUpdate }: {
  production: Production;
  onUpdate?: (updated: Production) => void;
}) {
  const data = production.data as TableData;
  const [draft, setDraft] = useState<TableData | null>(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const last = (j: number) => data.emphasizeLastColumn && j === data.columns.length - 1;

  function edit() {
    setError('');
    setDraft(data.rows.length ? data : { ...data, rows: [emptyRow(data.columns.length)] });
  }

  function paste(event: ClipboardEvent, row: number, column: number) {
    const text = event.clipboardData.getData('text/plain');
    if (!draft || !/[\t\n\r]/.test(text)) return;
    event.preventDefault();
    try {
      setDraft(pasteGrid(draft, row, column, text));
      setError('');
    } catch (err) {
      setError((err as Error).message);
    }
  }

  function setCell(row: number, column: number, cell: Cell) {
    setDraft(current => current && ({
      ...current, rows: current.rows.map((r, i) => i !== row ? r : r.map((v, j) => j === column ? cell : v)),
    }));
  }

  async function save() {
    if (!draft || saving || !onUpdate) return;
    if (draft.columns.some(c => !c.trim())) { setError('Enter a heading for each column.'); return; }
    setError('');
    if (draft.rows.some(r => r.some(v => typeof v !== 'string' && (!v.label.trim() || !validUrl(v.url))))) {
      setError('Each link needs a label and a full http or https URL.');
      return;
    }
    setSaving(true);
    try {
      const updated = await apiClient.updateProduction(production.id, { data: draft });
      onUpdate(updated);
      setDraft(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the table. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="max-w-6xl mx-auto">
      <div className="mb-3 flex items-center justify-between gap-3">
        <span className="text-xs text-ink-muted">{data.rows.length} {data.rows.length === 1 ? 'row' : 'rows'} · {data.columns.length} {data.columns.length === 1 ? 'column' : 'columns'}</span>
        {onUpdate && <Button variant="secondary" size="sm" onClick={edit}><FaPenToSquare /> Edit table</Button>}
      </div>
      <div className="overflow-auto border border-line rounded-lg">
        <table aria-label={production.name} className="w-full text-left text-sm text-ink tabular-nums">
          <thead className="bg-surface-raised"><tr>
            {data.columns.map((c, j) => (
              <th key={j} scope="col" className={'min-w-28 px-4 py-3 font-semibold break-words ' + (last(j) ? 'bg-brand-soft text-brand-ink' : '')}>{c}</th>
            ))}
          </tr></thead>
          <tbody>
            {data.rows.map((r, i) => (
              <tr key={i} className="border-t border-line even:bg-surface-raised/40">
                {r.map((v, j) => <td key={j} className={'px-4 py-3 align-top whitespace-pre-wrap [overflow-wrap:anywhere] first:font-medium ' + (last(j) ? 'bg-brand-soft/60 font-semibold text-brand-ink' : '')}><CellValue value={v} /></td>)}
              </tr>
            ))}
            {!data.rows.length && <tr><td colSpan={data.columns.length} className="py-10 text-center text-ink-muted">
              {onUpdate ? 'Choose Edit table to enter values or paste cells from a spreadsheet.' : 'No rows yet.'}
            </td></tr>}
          </tbody>
        </table>
      </div>
      {data.note && <p className="mt-4 text-sm leading-relaxed text-ink-muted whitespace-pre-wrap break-words">{data.note}</p>}

      {draft && onUpdate && <Modal title="Edit table" maxWidth="max-w-5xl" onClose={() => { if (!saving) setDraft(null); }}
        footer={<div className="flex gap-2 justify-end items-center">
          {error && <span role="alert" className="mr-auto text-xs text-redline">{error}</span>}
          <Button variant="secondary" disabled={saving} onClick={() => setDraft(null)}>Cancel</Button>
          <Button disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save table'}</Button>
        </div>}>
        <fieldset disabled={saving} className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <p className="flex-1 min-w-48 text-xs text-ink-muted">Paste from a spreadsheet into a heading to include column names, or into a cell for values only.</p>
            <Button variant="secondary" size="sm" disabled={draft.rows.length >= 2000}
              onClick={() => setDraft({ ...draft, rows: [...draft.rows, emptyRow(draft.columns.length)] })}><FaPlus />Add row</Button>
            <Button variant="secondary" size="sm" disabled={draft.columns.length >= 24}
              onClick={() => setDraft({ ...draft, columns: [...draft.columns, 'Column ' + (draft.columns.length + 1)], rows: draft.rows.map(r => [...r, '']) })}><FaPlus />Add column</Button>
          </div>
          <div className="overflow-auto max-h-[48vh] rounded-lg border border-line">
            <table className="w-full text-ink text-sm tabular-nums">
              <thead className="sticky top-0 bg-surface-raised"><tr>
                {draft.columns.map((c, j) => <th key={j} className="min-w-40 border-r border-line p-0">
                  <div className="flex items-center">
                    <input aria-label={'Heading ' + (j + 1)} className={cellStyle} value={c} maxLength={120}
                      onFocus={e => e.target.select()} onPaste={e => paste(e, -1, j)}
                      onChange={e => setDraft({ ...draft, columns: draft.columns.map((h, k) => j === k ? e.target.value : h) })} />
                    {draft.columns.length > 1 && <button aria-label={'Remove column ' + (j + 1)} title="Remove column" className={removeStyle}
                      onClick={() => setDraft({ ...draft, columns: draft.columns.filter((_, k) => k !== j), rows: draft.rows.map(r => r.filter((_, k) => j !== k)) })}><FaXmark /></button>}
                  </div>
                </th>)}
                <th aria-label="Row actions" />
              </tr></thead>
              <tbody>
                {draft.rows.map((r, i) => <tr key={i} className="border-t border-line">
                  {r.map((v, j) => {
                    const name = 'Row ' + (i + 1) + ', column ' + (j + 1);
                    const linked = typeof v !== 'string';
                    const label = linked ? v.label : v;
                    const action = linked ? 'Remove link' : 'Add link';
                    return <td key={j} className="p-0 border-r border-line">
                      <div className="flex items-center group">
                        <input aria-label={name} className={cellStyle} value={label} maxLength={4000}
                          onPaste={e => paste(e, i, j)}
                          onChange={e => setCell(i, j, linked ? { ...v, label: e.target.value } : e.target.value)} />
                        <button type="button" title={action} aria-label={action + ' ' + name}
                          className={linked ? removeStyle : 'p-2 text-ink-muted opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'}
                          onClick={() => setCell(i, j, linked ? label : { label, url: '' })}>
                          {linked ? <FaLinkSlash /> : <FaLink />}
                        </button>
                      </div>
                      {linked && <input type="url" aria-label={'URL ' + name} placeholder="https://" className={cellStyle}
                        value={v.url} maxLength={2048} onChange={e => setCell(i, j, { ...v, url: e.target.value })} />}
                    </td>;
                  })}
                  <td className="w-8 p-0"><button aria-label={'Remove row ' + (i + 1)} title="Remove row" className={removeStyle}
                    onClick={() => setDraft({ ...draft, rows: draft.rows.filter((_, k) => k !== i) })}><FaXmark /></button></td>
                </tr>)}
              </tbody>
            </table>
          </div>
          <label className="flex items-center gap-2 my-4 text-sm text-ink-muted">
            <input type="checkbox" checked={!!draft.emphasizeLastColumn} onChange={e => setDraft({ ...draft, emphasizeLastColumn: e.target.checked })} />
            Highlight last column
          </label>
          <label className="block text-xs font-medium text-ink-muted">Note below table
            <textarea className="block w-full mt-1 rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink" rows={2}
              maxLength={2000} value={draft.note ?? ''} onChange={e => setDraft({ ...draft, note: e.target.value })} />
          </label>
        </fieldset>
      </Modal>}
    </section>
  );
}
