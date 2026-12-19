import { renderTable, renderTableCsv } from './table';

const data = { columns: ['Name', 'Value'], rows: [['<i>Test</i>', '$1,234.56'], ['"A"', '=1+1']], note: '<b>Terms</b>' };

it('escapes headers, values, title and notes while keeping real table markup', () => {
  const html = renderTable('A & B', data);
  expect(html).toContain('<thead>');
  expect(html).toContain('A &amp; B');
  expect(html).toContain('&lt;i&gt;Test');
  expect(html).toContain('&lt;b&gt;Terms');
});

it('preserves CSV precision and commas, escapes quotes and protects formula cells', () => {
  expect(renderTableCsv(data)).toEqual('\uFEFF"Name","Value"\r\n"<i>Test</i>","$1,234.56"\r\n"""A""","\'=1+1"\r\n');
});
