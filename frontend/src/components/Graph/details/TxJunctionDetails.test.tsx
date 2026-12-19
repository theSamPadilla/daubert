/** @jest-environment jsdom */
import { render, screen, fireEvent } from '@testing-library/react';
import type { Trace, WalletNode } from '@/types/investigation';
import { TxJunctionDetails } from './TxJunctionDetails';

const node = {
  id: 'j', kind: 'txJunction', address: 'a'.repeat(64), label: '3 in / 28 out',
  utxoTx: {
    inputs: ['30000000000', '30000000000', '10000000000'].map(value => ({ value, address: null })),
    outputs: Array.from({ length: 28 }, (_, index) => ({
      value: '2500000000', address: [12, 15, 16].includes(index) ? 'dest' + index : null, index,
    })),
    fee: '0', confirmed: true, blockHeight: 150887,
    warnings: ['multi-input', 'Scoped view · dashes omit off-path addresses.'],
  },
} as WalletNode;
const trace = {
  nodes: [12, 15, 16].map(i => ({ id: 'n' + i, chain: 'bitcoin', address: 'dest' + i, label: 'Coin ' + i })),
  edges: [12, 15, 16].map(i => ({
    from: 'j', to: 'n' + i, txHash: node.address, utxo: { vout: i, legType: 'output' },
  })),
} as Trace;

it('leads with relevant outputs, preserves output indexes and keeps all other rows accessible', () => {
  render(<TxJunctionDetails node={node} traces={[trace]} />);
  expect(screen.getAllByText('700 BTC').length).toBe(2);
  expect(screen.getByText('Outputs on graph · 3 of 28')).toBeTruthy();
  expect(screen.getByText('75 BTC')).toBeTruthy();
  expect(screen.getByText('Coin 12').closest('details')).toBeNull();
  expect(screen.getByText('#16')).toBeTruthy();
  const expand = screen.getByText('25 more outputs · 625 BTC');
  expect(expand.closest('details')?.open).toBe(false);
  fireEvent.click(expand);
  expect(expand.closest('details')?.open).toBe(true);
  expect(screen.getAllByText('25 BTC')).toHaveLength(28);
  expect(screen.getByTitle('Copy full transaction ID')).toBeTruthy();
});

it('keeps exact satoshis and never mislabels a mismatched address', () => {
  const utxoTx = { ...node.utxoTx!, inputs: [], outputs: [{ index: 12, address: 'other', value: '237800000001' }] };
  render(<TxJunctionDetails node={{ ...node, utxoTx }} traces={[trace]} />);
  expect(screen.getAllByText('2,378.00000001 BTC').length).toBeGreaterThan(0);
  expect(screen.queryByText('Coin 12')).toBeNull();
});
