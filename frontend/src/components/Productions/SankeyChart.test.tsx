/** @jest-environment jsdom */
import React, { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { SankeyChart } from './SankeyChart';
import { SankeyEditor } from './SankeyEditor';
import { layout, type SankeyData } from './sankey';

const data: SankeyData = {
  chartType: 'sankey',
  unit: 'ETH',
  flows: [
    { from: 'Sale', to: 'First', amount: 10 },
    { from: 'First', to: 'Second', amount: 6 },
    { from: 'First', to: 'Left', amount: 4 },
    { from: 'Second', to: 'Deposit', amount: 6 },
  ],
};
it('counts only external sources, keeps consistent widths and balances internal transfers', () => {
  const s = layout(data);
  expect(s.total).toBe(10);
  expect(s.links[1].size / s.links[0].size).toBeCloseTo(0.6);
  expect(Math.abs(s.links[2].start - s.links[1].start)).toBeCloseTo(s.links[0].size / 2);
  expect(s.links.every((l) => l.a.x < l.b.x)).toBe(true);
});
it('rejects cycles, invalid amounts and missing branches', () => {
  expect(() =>
    layout({ ...data, flows: [...data.flows, { from: 'Left', to: 'Sale', amount: 4 }] }),
  ).toThrow(/loop/);
  for (const amount of [-1, 0, NaN, Infinity])
    expect(() => layout({ ...data, flows: [{ from: 'A', to: 'B', amount }] })).toThrow(/positive/);
  expect(() => layout({ ...data, flows: data.flows.slice(0, 2) })).toThrow(/unequal/);
});
it('renders labels safely and separates adjacent small nodes', () => {
  const many = {
    ...data,
    title: '<svg onload="foo">',
    flows: Array.from({ length: 20 }, (_, i) => ({ from: 'A', to: String(i), amount: i ? 1 : 10000 })),
  };
  const dest = layout(many).list.filter((n) => !n.outgoing);
  expect(dest.every((n, i) => !i || n.y - dest[i - 1].y >= 56)).toBe(true);
  const { container } = render(<SankeyChart data={many} />);
  expect(container.querySelectorAll('svg')).toHaveLength(1);
  expect(container.textContent).toContain(many.title);
});
it('creates a balanced diagram from pasted columns and saves editable flow data', async () => {
  const save = jest.fn().mockResolvedValue(undefined);
  function Example() {
    const [draft, set] = useState<SankeyData | null>(null);
    return (
      <SankeyEditor data={draft ?? { chartType: 'sankey', flows: [] }} onChange={set} onSave={save} />
    );
  }
  render(<Example />);
  fireEvent.change(screen.getByPlaceholderText(/tab-separated/), {
    target: { value: 'A\tB\t20\nB\tC\t20' },
  });
  fireEvent.click(screen.getByText('Append rows'));
  fireEvent.click(screen.getByText('Save chart'));
  expect(await screen.findByText('Edit flows')).toBeTruthy();
  expect(save.mock.calls[0][0].flows).toEqual([
    { from: 'A', to: 'B', amount: 20 },
    { from: 'B', to: 'C', amount: 20 },
  ]);
});
