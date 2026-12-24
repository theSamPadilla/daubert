'use client';

import { useState } from 'react';
import { layout, type SankeyData, type FlowStyle } from './sankey';

type Props = {
  data: SankeyData;
  onChange: (next: SankeyData | null) => void;
  onSave: (next: SankeyData) => Promise<void>;
};

const field = 'min-w-0 w-full rounded border border-line-strong bg-surface px-2 py-1.5 text-sm text-ink';
const button =
  'rounded border border-line-strong px-3 py-1.5 text-sm font-medium text-ink hover:bg-surface-sunken';

export function SankeyEditor({ data, onChange, onSave }: Props) {
  const [active, setActive] = useState(!data.flows?.length);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [pasted, setPasted] = useState('');
  const flows = data.flows ?? [];
  const names = Array.from(new Set(flows.flatMap((f) => [f.from, f.to]).filter(Boolean)));
  const notes = data.notes ?? [];
  let issue = '';
  let nodes: ReturnType<typeof layout>['list'] | undefined;
  try {
    nodes = layout(data).list;
  } catch (e) {
    issue = (e as Error).message;
  }
  const change = (patch: Partial<SankeyData>) => {
    setError('');
    onChange({ ...data, ...patch });
  };
  const updateNode = (name: string, patch: Partial<FlowStyle>) => {
    const styles =
      nodes?.map(({ name, color, center, detail }) => ({ name, color, center, detail })) ?? [];
    change({ nodes: styles.map((n) => (n.name === name ? { ...n, ...patch } : n)) });
  };
  function addRows() {
    const rows = pasted
      .trim()
      .split(/\r?\n/)
      .map((line) => line.split('\t').map((s) => s.trim()));
    if (
      rows.some(
        (row) =>
          row.length !== 3 ||
          !row[0] ||
          !row[1] ||
          !(Number(row[2]) > 0) ||
          !Number.isFinite(Number(row[2])),
      )
    ) {
      setError(
        'Paste three spreadsheet columns without headings. Use plain positive numbers for amounts.',
      );
      return;
    }
    change({
      flows: [...flows, ...rows.map(([from, to, value]) => ({ from, to, amount: Number(value) }))],
    });
    setPasted('');
  }
  async function save() {
    setSaving(true);
    try {
      await onSave(data);
      setActive(false);
      setPasted('');
    } catch {
      setError('Unable to save. Your changes are still here. Try again.');
    } finally {
      setSaving(false);
    }
  }
  if (!active)
    return (
      <button className={button} onClick={() => setActive(true)}>
        Edit flows
      </button>
    );
  return (
    <fieldset className="space-y-3 rounded-lg border border-line p-4 text-sm text-ink" disabled={saving}>
      <div className="flex gap-3 items-end">
        <label className="flex-1">
          Chart title
          <input
            className={field}
            maxLength={100}
            value={data.title ?? ''}
            onChange={(e) => change({ title: e.target.value })}
          />
        </label>
        <label className="w-28">
          Unit
          <input
            className={field}
            placeholder="ETH"
            maxLength={12}
            value={data.unit ?? ''}
            onChange={(e) => change({ unit: e.target.value })}
          />
        </label>
      </div>
      <label className="block">
        Subtitle
        <input
          className={field}
          maxLength={155}
          value={data.subtitle ?? ''}
          onChange={(e) => change({ subtitle: e.target.value })}
        />
      </label>
      <p className="text-ink-muted">
        Use the same name to connect rows. At each stop, the amounts in and out must match. Include
        balances and fees as destinations.
      </p>
      <datalist id="sankey-names">
        {names.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
      <div className="max-h-80 overflow-auto">
        <table className="w-full table-fixed text-left">
          <thead className="sticky top-0 bg-surface">
            <tr>
              <th>From</th>
              <th>To</th>
              <th className="w-1/5">Amount</th>
              <th>Note</th>
              <th className="w-8" />
            </tr>
          </thead>
          <tbody>
            {flows.map((f, i) => (
              <tr key={i}>
                {(['from', 'to', 'amount', 'note'] as const).map((k) => (
                  <td key={k} className="pr-1 py-0.5">
                    <input
                      aria-label={k + ' ' + (i + 1)}
                      className={field}
                      type={k === 'amount' ? 'number' : 'text'}
                      step="any"
                      min="0"
                      list={k === 'from' || k === 'to' ? 'sankey-names' : undefined}
                      maxLength={k === 'note' ? 280 : 48}
                      value={k === 'amount' ? f.amount || '' : (f[k] ?? '')}
                      onChange={(e) =>
                        change({
                          flows: flows.map((row, j) =>
                            j === i
                              ? { ...row, [k]: k === 'amount' ? Number(e.target.value) : e.target.value }
                              : row,
                          ),
                        })
                      }
                    />
                  </td>
                ))}
                <td>
                  <button
                    aria-label={'Remove flow ' + (i + 1)}
                    className="p-2"
                    onClick={() => change({ flows: flows.filter((_, j) => j !== i) })}
                  >
                    ×
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button
        className={button}
        onClick={() => change({ flows: [...flows, { from: '', to: '', amount: 0 }] })}
      >
        + Add flow
      </button>
      <details>
        <summary className="cursor-pointer">Paste from a spreadsheet</summary>
        <textarea
          className={field}
          rows={4}
          placeholder="From, To and Amount in three tab-separated columns without headings"
          value={pasted}
          onChange={(e) => setPasted(e.target.value)}
        />
        <button className={button} disabled={!pasted.trim()} onClick={addRows}>
          Append rows
        </button>
      </details>
      {nodes && (
        <details>
          <summary className="cursor-pointer">Colors, positions and descriptions</summary>
          <div className="max-h-64 overflow-auto">
            {nodes.map((n) => (
              <div key={n.name} className="flex items-center gap-2 py-1">
                <input
                  type="color"
                  aria-label={n.name + ' color'}
                  value={n.color}
                  onChange={(e) => updateNode(n.name, { color: e.target.value })}
                />
                <span className="w-1/4 truncate">{n.name}</span>
                <input
                  type="number"
                  min="0"
                  max="100"
                  placeholder="Auto"
                  className={field + ' max-w-24'}
                  aria-label={n.name + ' vertical position in percent'}
                  value={n.center === undefined ? '' : Math.round(n.center * 100)}
                  onChange={(e) =>
                    updateNode(n.name, {
                      center:
                        e.target.value === ''
                          ? undefined
                          : Math.min(100, Math.max(0, Number(e.target.value))) / 100,
                    })
                  }
                />
                %
                <input
                  className={field}
                  aria-label={n.name + ' description'}
                  maxLength={180}
                  value={n.detail}
                  placeholder="Hover description"
                  onChange={(e) => updateNode(n.name, { detail: e.target.value })}
                />
              </div>
            ))}
          </div>
        </details>
      )}
      <details>
        <summary className="cursor-pointer">Chart notes</summary>
        {notes.map((n, i) => (
          <div key={i} className="flex items-center gap-2 py-1">
            <input
              className={field + ' max-w-48'}
              maxLength={45}
              value={n.heading}
              placeholder="Heading"
              onChange={(e) =>
                change({ notes: notes.map((v, j) => (i === j ? { ...v, heading: e.target.value } : v)) })
              }
            />
            <textarea
              className={field}
              maxLength={350}
              value={n.text}
              placeholder="Explanation"
              onChange={(e) =>
                change({ notes: notes.map((v, j) => (i === j ? { ...v, text: e.target.value } : v)) })
              }
            />
            <button
              aria-label={'Remove note ' + (i + 1)}
              onClick={() => change({ notes: notes.filter((_, j) => i !== j) })}
            >
              ×
            </button>
          </div>
        ))}
        {notes.length < 4 && (
          <button
            className={button}
            onClick={() => change({ notes: [...notes, { heading: '', text: '' }] })}
          >
            + Add note
          </button>
        )}
      </details>
      {(error || issue) && (
        <p role="alert" className="text-amber-700">
          {error || issue}
        </p>
      )}
      <div className="flex gap-2">
        <button
          className="rounded bg-brand px-3 py-1.5 text-white disabled:opacity-50"
          disabled={!!issue}
          onClick={save}
        >
          {saving ? 'Saving…' : 'Save chart'}
        </button>
        <button
          className={button}
          onClick={() => {
            onChange(null);
            setActive(false);
            setError('');
            setPasted('');
          }}
        >
          Cancel
        </button>
      </div>
    </fieldset>
  );
}
