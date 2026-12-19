/** @jest-environment jsdom */
import { drawGraphText, placeEdgeLabel } from './graphExportText';
import { EXPORT_THEMES } from './exportTheme';

it('staggered labels on nearby transfers clear other labels', () => {
  const edge = { text: '25 BTC', date: 'Oct 28, 2011', start: { x: 0, y: 0 }, end: { x: 0, y: 180 }, mid: { x: 0, y: 90 } };
  const first = placeEdgeLabel(edge, 60, 28, []);
  const second = placeEdgeLabel(edge, 60, 28, [first]);
  expect(Math.abs(first.y - second.y)).toBeGreaterThanOrEqual(32);
});

it('fits the junction and coin names, preserves case, and renders the date separately', () => {
  const ctx = document.createElement('canvas').getContext('2d')!;
  const draw = jest.spyOn(ctx, 'fillText');
  const node = { x: 50, y: 50, width: 28, height: 28, text: '3 in / 28 out', junction: true, shape: 'rectangle', color: 'white' };
  drawGraphText(ctx, {
    nodes: [node, { ...node, y: 220, shape: 'ellipse', width: 60, height: 60, text: 'Recipient 1 BTC #1', junction: false }],
    edges: [{ text: '1 BTC', date: 'Oct 28, 2011', start: {x: 50,y: 64}, mid: {x: 50,y: 130}, end: {x: 50,y: 190} }],
  }, EXPORT_THEMES.dark, { x1: 0, y1: 0 }, 2);
  const calls = draw.mock.calls as unknown as [string, number, number, number][];
  expect(calls.map(c => c[0])).toEqual(expect.arrayContaining(['3 in', '28 out', '1 BTC', 'Oct 28, 2011']));
  expect(calls.filter(c => c[2] > 180).map(c => c[0]).join(' ')).toBe('Recipient 1 BTC #1');
  expect(calls.find(c => c[0] === '28 out')![3]).toBeLessThan(28);
});
