/** @jest-environment jsdom */
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { TableProduction, pasteGrid } from './TableProduction';
import { apiClient, type Production } from '@/lib/api-client';

jest.mock('@/lib/api-client', () => ({ apiClient: { updateProduction: jest.fn() } }));
const production = { id: 'p', type: 'table', name: 'Assets', data: {
  columns: ['Item', 'Amount'], rows: [['BTC', '1.00000000']], note: 'Preliminary',
} } as unknown as Production;

it('renders the saved table for viewers without edit controls', () => {
  render(<TableProduction production={production} />);
  expect(screen.getByRole('table', { name: 'Assets' }).textContent).toContain('1.00000000');
  expect(screen.getByText('Preliminary')).toBeTruthy();
  expect(screen.queryByText('Edit table')).toBeNull();
});

it('pastes a rectangle, growing the grid without changing unrelated cells', () => {
  const data = { columns: ['ID', 'Value'], rows: [['001', '5']] };
  expect(pasteGrid(data, -1, 1, 'Loan\tDebt\r\n004\t$2.00\r\n')).toEqual({
    columns: ['ID', 'Loan', 'Debt'], rows: [['001', '004', '$2.00']],
  });
  expect(data.rows[0][1]).toBe('5');
  expect(() => pasteGrid(data, 0, 0, 'x\t'.repeat(25))).toThrow('24 columns');
});

it('edits headers, values and structure, preserving the draft if the save fails', async () => {
  const updated = jest.fn();
  (apiClient.updateProduction as jest.Mock).mockRejectedValueOnce(new Error('Retry save')).mockResolvedValueOnce(production);
  render(<TableProduction production={production} onUpdate={updated} />);
  fireEvent.click(screen.getByText('Edit table'));
  fireEvent.change(screen.getByLabelText('Heading 1'), { target: { value: 'Asset' } });
  fireEvent.change(screen.getByLabelText('Row 1, column 2'), { target: { value: '0.12340000' } });
  fireEvent.click(screen.getByText('Add row'));
  fireEvent.click(screen.getByText('Add column'));
  fireEvent.click(screen.getByLabelText('Remove column 3'));
  fireEvent.click(screen.getByLabelText('Remove row 2'));
  fireEvent.click(screen.getByText('Save table'));
  expect(await screen.findByRole('alert')).toBeTruthy();
  fireEvent.click(screen.getByText('Save table'));
  await waitFor(() => expect(updated).toHaveBeenCalledWith(production));
  expect(apiClient.updateProduction).toHaveBeenCalledWith('p', { data: {
    columns: ['Asset', 'Amount'], rows: [['BTC', '0.12340000']], note: 'Preliminary',
  } });
});

it('displays linked labels, rejects unsafe links and preserves editable URL targets', async () => {
  const value = { label: 'Coin', url: 'https://example.org/key' };
  const linked = { ...production, data: { columns: ['Key'], rows: [[value]] } };
  const updated = jest.fn();
  (apiClient.updateProduction as jest.Mock).mockClear().mockResolvedValueOnce(linked);
  render(<TableProduction production={linked} onUpdate={updated} />);
  const anchor = screen.getByRole('link', { name: 'Coin' });
  expect(anchor.getAttribute('href')).toBe(value.url);
  expect(anchor.getAttribute('rel')).toContain('noreferrer');
  fireEvent.click(screen.getByText('Edit table'));
  fireEvent.click(screen.getByLabelText('Remove link Row 1, column 1'));
  fireEvent.click(screen.getByLabelText('Add link Row 1, column 1'));
  const url = screen.getByLabelText('URL Row 1, column 1');
  fireEvent.change(url, { target: { value: 'javascript:alert(1)' } });
  fireEvent.click(screen.getByText('Save table'));
  expect(apiClient.updateProduction).not.toHaveBeenCalled();
  fireEvent.change(url, { target: { value: value.url } });
  fireEvent.click(screen.getByText('Save table'));
  await waitFor(() => expect(updated).toHaveBeenCalledWith(linked));
  expect(apiClient.updateProduction).toHaveBeenCalledWith('p', { data: linked.data });
});
