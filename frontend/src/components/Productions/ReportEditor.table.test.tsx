/** @jest-environment jsdom */
import { render, screen, waitFor } from '@testing-library/react';
import { ReportEditor } from './ReportEditor';

jest.mock('./CitationPicker', () => ({ CitationPicker: () => null }));

it('keeps embedded report tables when opening the report editor', async () => {
  const content = '<table><tbody><tr><th>Asset</th><th>Amount</th></tr><tr><td>BTC</td><td>1.23000000</td></tr></tbody></table>';
  const view = render(<ReportEditor content={content} editable={false} />);
  await waitFor(() => expect(screen.getByRole('table')).toBeTruthy());
  view.rerender(<ReportEditor content={content} editable />);
  expect(screen.getByRole('columnheader', { name: 'Asset' })).toBeTruthy();
  expect(screen.getByRole('cell', { name: '1.23000000' })).toBeTruthy();
});
