import { renderChart } from './chart';

it('fits a self-titled Sankey image to a landscape page without adding another heading', () => {
  const png = 'data:image/png;base64,AAAA';
  const html = renderChart('A & B', png, true);
  expect(html).toContain('alt="A &amp; B"');
  expect(html).toContain('max-height:168mm');
  expect(html).not.toContain('<h1>');
  expect(renderChart('Other', png)).toContain('<h1>Other</h1>');
  expect(() => renderChart('Unsafe', 'https://example.com', true)).toThrow();
});
