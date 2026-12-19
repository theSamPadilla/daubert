import { formatShortDate } from './cytoscapeStyle';
import { syncCytoscape } from './cytoscapeSync';
import { makeFakeCy } from './__test-utils__/fakeCytoscape';
import type {
  Investigation,
  Trace,
  WalletNode,
  TransactionEdge,
  Group,
  EdgeBundle,
} from '../types/investigation';

// ── Fixture builders ─────────────────────────────────────────────────────────

function wallet(id: string, overrides: Partial<WalletNode> = {}): WalletNode {
  return {
    id,
    label: id,
    address: `0x${id}`,
    chain: 'eth',
    notes: '',
    tags: [],
    position: { x: 0, y: 0 },
    parentTrace: 'trace-a',
    ...overrides,
  };
}

function edge(id: string, from: string, to: string, overrides: Partial<TransactionEdge> = {}): TransactionEdge {
  return {
    id,
    from,
    to,
    chain: 'eth',
    timestamp: '1700000000',
    amount: '1000000',
    token: { address: '0xtok', symbol: 'USDC', decimals: 6 },
    notes: '',
    tags: [],
    blockNumber: 1,
    crossTrace: false,
    ...overrides,
  };
}

function trace(id: string, overrides: Partial<Trace> = {}): Trace {
  return {
    id,
    name: id,
    criteria: { type: 'custom' },
    visible: true,
    nodes: [],
    edges: [],
    collapsed: false,
    position: { x: 0, y: 0 },
    ...overrides,
  };
}

function inv(traces: Trace[]): Investigation {
  return {
    id: 'inv-1',
    name: 'Test',
    description: '',
    createdAt: '2024-01-01',
    traces,
    metadata: {},
  };
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe('syncCytoscape', () => {
  it('1. empty investigation: clears all elements via cy.elements().remove()', () => {
    const cy = makeFakeCy();
    // Pre-populate with an element so we can verify removal actually fires
    cy.add({ group: 'nodes', data: { id: 'pre-existing' } });
    cy.__addCalls.length = 0; // reset so the post-sync assertion ignores setup
    (cy.add as jest.Mock).mockClear();

    syncCytoscape(cy, null);

    expect(cy.elements).toHaveBeenCalled();
    expect(cy.__elements.get('pre-existing')!.__removed).toBe(true);
    expect(cy.add).not.toHaveBeenCalled();
    expect(cy.__addCalls).toHaveLength(0);
  });

  it('2. one trace + 2 wallets + 1 edge: adds parent, both wallets, one edge with right source/target', () => {
    const w1 = wallet('w1', { position: { x: 10, y: 20 } });
    const w2 = wallet('w2', { position: { x: 30, y: 40 } });
    const e1 = edge('e1', 'w1', 'w2');
    const t = trace('trace-a', { nodes: [w1, w2], edges: [e1] });
    const cy = makeFakeCy();

    syncCytoscape(cy, inv([t]));

    const ids = cy.__addCalls.map((c) => c.data.id);
    expect(ids).toContain('trace-a');
    expect(ids).toContain('w1');
    expect(ids).toContain('w2');
    expect(ids).toContain('e1');
    expect(cy.__addCalls).toHaveLength(4);

    const edgeCall = cy.__addCalls.find((c) => c.data.id === 'e1')!;
    expect(edgeCall.group).toBe('edges');
    expect(edgeCall.data.source).toBe('w1');
    expect(edgeCall.data.target).toBe('w2');
  });

  it('3. collapsed trace: single node added with collapsed:true, member wallets not added', () => {
    const w1 = wallet('w1');
    const w2 = wallet('w2');
    const t = trace('trace-a', { nodes: [w1, w2], collapsed: true });
    const cy = makeFakeCy();

    syncCytoscape(cy, inv([t]));

    expect(cy.__addCalls).toHaveLength(1);
    const traceCall = cy.__addCalls[0];
    expect(traceCall.data.id).toBe('trace-a');
    expect(traceCall.data.collapsed).toBe(true);
    expect(traceCall.data.label).toBe('trace-a (2)');

    const ids = cy.__addCalls.map((c) => c.data.id);
    expect(ids).not.toContain('w1');
    expect(ids).not.toContain('w2');
  });

  it('4. collapsed group: leaf added with isCollapsedGroup:true, member wallets skipped', () => {
    const g: Group = { id: 'g1', name: 'Group 1', traceId: 'trace-a', collapsed: true };
    const w1 = wallet('w1', { groupId: 'g1', position: { x: 10, y: 10 } });
    const w2 = wallet('w2', { groupId: 'g1', position: { x: 20, y: 20 } });
    const w3 = wallet('w3'); // ungrouped, should still appear
    const t = trace('trace-a', { nodes: [w1, w2, w3], groups: [g] });
    const cy = makeFakeCy();

    syncCytoscape(cy, inv([t]));

    const ids = cy.__addCalls.map((c) => c.data.id);
    expect(ids).toContain('trace-a');
    expect(ids).toContain('g1');
    expect(ids).toContain('w3');
    expect(ids).not.toContain('w1');
    expect(ids).not.toContain('w2');

    const groupCall = cy.__addCalls.find((c) => c.data.id === 'g1')!;
    expect(groupCall.data.isCollapsedGroup).toBe(true);
    expect(groupCall.data.displayLabel).toBe('Group 1 (2)');
  });

  it('5. collapsed edge bundle: bundle edge added with isBundleEdge:true, individual edges skipped', () => {
    const w1 = wallet('w1');
    const w2 = wallet('w2');
    const e1 = edge('e1', 'w1', 'w2', { timestamp: '1700000000' });
    const e2 = edge('e2', 'w1', 'w2', { timestamp: '1700100000' });
    const bundle: EdgeBundle = {
      id: 'b1',
      traceId: 'trace-a',
      fromNodeId: 'w1',
      toNodeId: 'w2',
      token: 'USDC',
      collapsed: true,
      edgeIds: ['e1', 'e2'],
    };
    const t = trace('trace-a', { nodes: [w1, w2], edges: [e1, e2], edgeBundles: [bundle] });
    const cy = makeFakeCy();

    syncCytoscape(cy, inv([t]));

    const ids = cy.__addCalls.map((c) => c.data.id);
    expect(ids).toContain('b1');
    expect(ids).not.toContain('e1');
    expect(ids).not.toContain('e2');

    const bundleCall = cy.__addCalls.find((c) => c.data.id === 'b1')!;
    expect(bundleCall.group).toBe('edges');
    expect(bundleCall.data.isBundleEdge).toBe(true);
    expect(bundleCall.data.source).toBe('w1');
    expect(bundleCall.data.target).toBe('w2');
  });

  it('6. reparent on re-sync: existing.move({ parent }) called when groupId changes', () => {
    const gA: Group = { id: 'gA', name: 'A', traceId: 'trace-a' };
    const gB: Group = { id: 'gB', name: 'B', traceId: 'trace-a' };
    const w1 = wallet('w1', { groupId: 'gA' });

    const t1 = trace('trace-a', { nodes: [w1], groups: [gA, gB] });
    const cy = makeFakeCy();
    syncCytoscape(cy, inv([t1]));

    // First sync should have added w1 with parent=gA
    const firstAdd = cy.__addCalls.find((c) => c.data.id === 'w1')!;
    expect(firstAdd.data.parent).toBe('gA');

    // Capture the existing element before re-sync
    const existing = cy.__elements.get('w1')!;

    // Re-sync with w1 reparented to gB
    const w1moved = wallet('w1', { groupId: 'gB' });
    const t2 = trace('trace-a', { nodes: [w1moved], groups: [gA, gB] });
    syncCytoscape(cy, inv([t2]));

    expect(existing.move).toHaveBeenCalled();
    expect(existing.__moveCalls.some((c) => c.parent === 'gB')).toBe(true);
  });

  it('7. cross-trace bundled edge: individual edge not rendered when bundle collapsed', () => {
    const wA1 = wallet('wA1', { parentTrace: 'trace-a' });
    const wB1 = wallet('wB1', { parentTrace: 'trace-b' });
    const crossEdge = edge('eX', 'wA1', 'wB1', { crossTrace: true });
    const bundle: EdgeBundle = {
      id: 'bX',
      traceId: 'trace-a',
      fromNodeId: 'wA1',
      toNodeId: 'wB1',
      token: 'USDC',
      collapsed: true,
      edgeIds: ['eX'],
    };
    const tA = trace('trace-a', { nodes: [wA1], edges: [crossEdge], edgeBundles: [bundle] });
    const tB = trace('trace-b', { nodes: [wB1] });
    const cy = makeFakeCy();

    syncCytoscape(cy, inv([tA, tB]));

    const ids = cy.__addCalls.map((c) => c.data.id);
    expect(ids).not.toContain('eX');
    expect(ids).toContain('bX');

    const bundleCall = cy.__addCalls.find((c) => c.data.id === 'bX')!;
    expect(bundleCall.data.source).toBe('wA1');
    expect(bundleCall.data.target).toBe('wB1');
  });

  it('8. deletion cascades: removing a wallet removes the node and its connected edges', () => {
    const w1 = wallet('w1');
    const w2 = wallet('w2');
    const w3 = wallet('w3');
    const e12 = edge('e12', 'w1', 'w2');
    const e23 = edge('e23', 'w2', 'w3');
    const t1 = trace('trace-a', { nodes: [w1, w2, w3], edges: [e12, e23] });
    const cy = makeFakeCy();

    syncCytoscape(cy, inv([t1]));

    // Sanity: all three wallets and both edges present
    expect(cy.__elements.get('w2')!.__removed).toBe(false);
    expect(cy.__elements.get('e12')!.__removed).toBe(false);
    expect(cy.__elements.get('e23')!.__removed).toBe(false);

    // Re-sync without w2 — w2 should be removed and its connected edges
    // (e12, e23) should not survive in the live registry.
    const t2 = trace('trace-a', { nodes: [w1, w3], edges: [] });
    syncCytoscape(cy, inv([t2]));

    expect(cy.__elements.get('w2')!.__removed).toBe(true);
    expect(cy.__elements.get('w2')!.remove).toHaveBeenCalled();
    expect(cy.__elements.get('e12')!.__removed).toBe(true);
    expect(cy.__elements.get('e23')!.__removed).toBe(true);
  });

  it('9. tx junction node: maps kind/shape/size/label/color from node.kind', () => {
    const junction = wallet('j1', {
      kind: 'txJunction',
      label: '3 in / 2 out',
      address: 'deadbeef',
    });
    const t = trace('trace-a', { nodes: [junction] });
    const cy = makeFakeCy();

    syncCytoscape(cy, inv([t]));

    const call = cy.__addCalls.find((c) => c.data.id === 'j1')!;
    expect(call.data.kind).toBe('txJunction');
    expect(call.data.nodeShape).toBe('rectangle');
    expect(call.data.size).toBe(28);
    expect(call.data.label).toBe('3 in / 2 out');
    expect(call.data.displayLabel).toBe('3 in / 2 out');
    expect(call.data.color).toBe('#64748b');
  });

  it('10. tx junction node respects explicit size/color overrides', () => {
    const junction = wallet('j1', { kind: 'txJunction', label: '1 in / 1 out', size: 40, color: '#ff0000' });
    const t = trace('trace-a', { nodes: [junction] });
    const cy = makeFakeCy();

    syncCytoscape(cy, inv([t]));

    const call = cy.__addCalls.find((c) => c.data.id === 'j1')!;
    expect(call.data.size).toBe(40);
    expect(call.data.color).toBe('#ff0000');
  });

  it('11. ordinary wallet node is unaffected by the junction branch (regression)', () => {
    const w = wallet('w1', { label: 'Hot Wallet', address: '0xabcdef1234567890' });
    const t = trace('trace-a', { nodes: [w] });
    const cy = makeFakeCy();

    syncCytoscape(cy, inv([t]));

    const call = cy.__addCalls.find((c) => c.data.id === 'w1')!;
    expect(call.data.kind).toBeUndefined();
    expect(call.data.nodeShape).toBe('ellipse');
    expect(call.data.size).toBe(60);
    expect(call.data.displayLabel).toBe('Hot Wallet');
  });

  describe('labeled entity names', () => {
    const ADDR = '0x1a2a1c938ce3ec39b6d47113c7955baa9dd454f2';
    const lookupEntityName = (_chain: string, address: string) =>
      address.toLowerCase() === ADDR ? 'Ronin Bridge' : undefined;

    it('names an unlabeled node from the registry, with the short address beneath', () => {
      const w = wallet('w1', { label: ADDR, address: ADDR });
      const cy = makeFakeCy();

      syncCytoscape(cy, inv([trace('trace-a', { nodes: [w] })]), undefined, lookupEntityName);

      const data = cy.__addCalls.find((c) => c.data.id === 'w1')!.data;
      expect(data.displayLabel).toBe('Ronin Bridge');
      expect(data.label).toBe('Ronin Bridge');
      expect(data.hasCustomLabel).toBe(true);
      expect(data.truncAddr).toBe('0x1a2a…54f2');
    });

    it('lets a custom label win over the registry name', () => {
      const w = wallet('w1', { label: 'Bridge (hacked)', address: ADDR });
      const cy = makeFakeCy();

      syncCytoscape(cy, inv([trace('trace-a', { nodes: [w] })]), undefined, lookupEntityName);

      const data = cy.__addCalls.find((c) => c.data.id === 'w1')!.data;
      expect(data.displayLabel).toBe('Bridge (hacked)');
      expect(data.label).toBe('Bridge (hacked)');
    });

    it('keeps the short address for a wallet the registry does not know', () => {
      const other = '0xe708f17240732bbfa1baa8513f66b665fbc7ce10';
      const w = wallet('w1', { label: other, address: other });
      const cy = makeFakeCy();

      syncCytoscape(cy, inv([trace('trace-a', { nodes: [w] })]), undefined, lookupEntityName);

      const data = cy.__addCalls.find((c) => c.data.id === 'w1')!.data;
      expect(data.displayLabel).toBe('0xe708…ce10');
      expect(data.hasCustomLabel).toBe(false);
    });
  });

  it('12. aggregated BTC edge keeps sub-1 precision in its label (regression: "0 BTC")', () => {
    const g: Group = { id: 'g1', name: 'Group 1', traceId: 'trace-a', collapsed: true };
    const w1 = wallet('w1', { chain: 'bitcoin' });
    const w2 = wallet('w2', { chain: 'bitcoin', groupId: 'g1' });
    const w3 = wallet('w3', { chain: 'bitcoin', groupId: 'g1' });
    const btc = { address: '', symbol: 'BTC', decimals: 8 };
    // 514,179 + 624,660 sats = 0.01138839 BTC — must not render as "0 BTC (2)"
    const e1 = edge('e1', 'w1', 'w2', { chain: 'bitcoin', token: btc, amount: '514179' });
    const e2 = edge('e2', 'w1', 'w3', { chain: 'bitcoin', token: btc, amount: '624660' });
    const t = trace('trace-a', { nodes: [w1, w2, w3], edges: [e1, e2], groups: [g] });
    const cy = makeFakeCy();

    syncCytoscape(cy, inv([t]));

    const agg = cy.__addCalls.find((c) => c.data.isAggregatedEdge)!;
    expect(agg).toBeDefined();
    expect(agg.data.label).toBe('0.0113 BTC (2)');
  });

  it('13. aggregated BTC edge below 0.0001 keeps extended precision', () => {
    const g: Group = { id: 'g1', name: 'Group 1', traceId: 'trace-a', collapsed: true };
    const w1 = wallet('w1', { chain: 'bitcoin' });
    const w2 = wallet('w2', { chain: 'bitcoin', groupId: 'g1' });
    const btc = { address: '', symbol: 'BTC', decimals: 8 };
    const e1 = edge('e1', 'w1', 'w2', { chain: 'bitcoin', token: btc, amount: '7900' });
    const t = trace('trace-a', { nodes: [w1, w2], edges: [e1], groups: [g] });
    const cy = makeFakeCy();

    syncCytoscape(cy, inv([t]));

    const agg = cy.__addCalls.find((c) => c.data.isAggregatedEdge)!;
    expect(agg.data.label).toBe('0.000079 BTC');
  });

  it('14. token contract node: nodeShape hexagon and tokenStandard synced', () => {
    const w1 = wallet('w1', { addressType: 'contract', tokenStandard: 'erc20' });
    const t = trace('trace-a', { nodes: [w1] });
    const cy = makeFakeCy();

    syncCytoscape(cy, inv([t]));

    const call = cy.__addCalls.find((c) => c.data.id === 'w1')!;
    expect(call.data.nodeShape).toBe('hexagon');
    expect(call.data.tokenStandard).toBe('erc20');
  });

  it('15. plain contract node (no tokenStandard) still syncs roundrectangle', () => {
    const w1 = wallet('w1', { addressType: 'contract' });
    const t = trace('trace-a', { nodes: [w1] });
    const cy = makeFakeCy();

    syncCytoscape(cy, inv([t]));

    const call = cy.__addCalls.find((c) => c.data.id === 'w1')!;
    expect(call.data.nodeShape).toBe('roundrectangle');
    expect(call.data.tokenStandard).toBeUndefined();
  });

  it('16. explicit node.shape overrides both addressType and tokenStandard', () => {
    const w1 = wallet('w1', { addressType: 'contract', tokenStandard: 'erc721', shape: 'diamond' });
    const t = trace('trace-a', { nodes: [w1] });
    const cy = makeFakeCy();

    syncCytoscape(cy, inv([t]));

    const call = cy.__addCalls.find((c) => c.data.id === 'w1')!;
    expect(call.data.nodeShape).toBe('diamond');
  });

  it('17. plain wallet syncs ellipse and no tokenStandard', () => {
    const w1 = wallet('w1');
    const t = trace('trace-a', { nodes: [w1] });
    const cy = makeFakeCy();

    syncCytoscape(cy, inv([t]));

    const call = cy.__addCalls.find((c) => c.data.id === 'w1')!;
    expect(call.data.nodeShape).toBe('ellipse');
    expect(call.data.tokenStandard).toBeUndefined();
  });

  // ── Classification lookup (3rd param) ───────────────────────────────────

  /** Builds a `lookup` fn from a plain map of "chain:address" -> classification. */
  function makeLookup(
    entries: Record<string, { addressType?: string; tokenStandard?: string | null }>,
  ) {
    return (chain: string, address: string) => entries[`${chain}:${address}`];
  }

  it("18. lookup saying 'contract' overrides a stored 'unknown' — shape becomes roundrectangle", () => {
    const w1 = wallet('w1', { addressType: 'unknown' });
    const t = trace('trace-a', { nodes: [w1] });
    const cy = makeFakeCy();
    const lookup = makeLookup({ 'eth:0xw1': { addressType: 'contract' } });

    syncCytoscape(cy, inv([t]), lookup);

    const call = cy.__addCalls.find((c) => c.data.id === 'w1')!;
    expect(call.data.addressType).toBe('contract');
    expect(call.data.nodeShape).toBe('roundrectangle');
  });

  it('19. lookup with tokenStandard erc20 yields hexagon and puts tokenStandard in data', () => {
    const w1 = wallet('w1');
    const t = trace('trace-a', { nodes: [w1] });
    const cy = makeFakeCy();
    const lookup = makeLookup({ 'eth:0xw1': { addressType: 'contract', tokenStandard: 'erc20' } });

    syncCytoscape(cy, inv([t]), lookup);

    const call = cy.__addCalls.find((c) => c.data.id === 'w1')!;
    expect(call.data.nodeShape).toBe('hexagon');
    expect(call.data.tokenStandard).toBe('erc20');
  });

  it('20. with no lookup passed, behaviour is exactly as today (regression guard for the optional param)', () => {
    const w1 = wallet('w1', { addressType: 'contract', tokenStandard: 'erc20' });
    const t = trace('trace-a', { nodes: [w1] });
    const cy = makeFakeCy();

    syncCytoscape(cy, inv([t])); // no 3rd argument at all

    const call = cy.__addCalls.find((c) => c.data.id === 'w1')!;
    expect(call.data.addressType).toBe('contract');
    expect(call.data.nodeShape).toBe('hexagon');
    expect(call.data.tokenStandard).toBe('erc20');
  });

  it('21. an explicit node.shape still overrides everything, even with a contradicting lookup', () => {
    const w1 = wallet('w1', { shape: 'diamond' });
    const t = trace('trace-a', { nodes: [w1] });
    const cy = makeFakeCy();
    const lookup = makeLookup({ 'eth:0xw1': { addressType: 'contract', tokenStandard: 'erc721' } });

    syncCytoscape(cy, inv([t]), lookup);

    const call = cy.__addCalls.find((c) => c.data.id === 'w1')!;
    expect(call.data.nodeShape).toBe('diamond');
  });

  it('22. a node absent from the lookup keeps its stored value', () => {
    const w1 = wallet('w1', { addressType: 'contract' });
    const w2 = wallet('w2', { addressType: 'unknown' });
    const t = trace('trace-a', { nodes: [w1, w2] });
    const cy = makeFakeCy();
    // lookup only knows about w1 — w2 is absent from it entirely
    const lookup = makeLookup({ 'eth:0xw1': { addressType: 'contract' } });

    syncCytoscape(cy, inv([t]), lookup);

    const call1 = cy.__addCalls.find((c) => c.data.id === 'w1')!;
    const call2 = cy.__addCalls.find((c) => c.data.id === 'w2')!;
    expect(call1.data.addressType).toBe('contract');
    expect(call2.data.addressType).toBe('unknown');
    expect(call2.data.nodeShape).toBe('ellipse');
  });

  it('23. a determined contract with tokenStandard: null clears a stale erc20', () => {
    const w1 = wallet('w1', { addressType: 'contract', tokenStandard: 'erc20' });
    const t = trace('trace-a', { nodes: [w1] });
    const cy = makeFakeCy();
    // The authoritative lookup determined this is a plain contract, not a
    // token — its explicit null must win over the stale stored 'erc20',
    // unlike a plain `??` chain which would let the stored value survive.
    const lookup = makeLookup({ 'eth:0xw1': { addressType: 'contract', tokenStandard: null } });

    syncCytoscape(cy, inv([t]), lookup);

    const call = cy.__addCalls.find((c) => c.data.id === 'w1')!;
    expect(call.data.tokenStandard).toBeFalsy();
    expect(call.data.nodeShape).toBe('roundrectangle');
  });

  describe('off-chain accounts and fiat edges', () => {
    const usd = { address: '', symbol: 'USD', decimals: 2 };

    it('24. account node: custom label, masked address, barrel shape', () => {
      const a1 = wallet('a1', { kind: 'account', chain: 'fiat', address: 'WESTLAND-TRUST-4417', label: 'Westland Client Trust' });
      const cy = makeFakeCy();
      syncCytoscape(cy, inv([trace('trace-a', { nodes: [a1] })]));
      const call = cy.__addCalls.find((c) => c.data.id === 'a1')!;
      expect(call.data.displayLabel).toBe('Westland Client Trust');
      expect(call.data.truncAddr).toBe('•••• 4417');
      expect(call.data.hasCustomLabel).toBe(true);
      expect(call.data.nodeShape).toBe('barrel');
    });

    it('25. unlabeled account (label equals address) shows the masked address', () => {
      const a1 = wallet('a1', { kind: 'account', chain: 'fiat', address: 'WESTLAND-TRUST-4417', label: 'WESTLAND-TRUST-4417' });
      const cy = makeFakeCy();
      syncCytoscape(cy, inv([trace('trace-a', { nodes: [a1] })]));
      const call = cy.__addCalls.find((c) => c.data.id === 'a1')!;
      expect(call.data.displayLabel).toBe('•••• 4417');
      expect(call.data.hasCustomLabel).toBe(false);
    });

    it('26. fiat edge label is exact currency text', () => {
      const a1 = wallet('a1', { kind: 'account', chain: 'fiat', address: 'ACCT-1111' });
      const a2 = wallet('a2', { kind: 'account', chain: 'fiat', address: 'ACCT-2222' });
      const e1 = edge('e1', 'a1', 'a2', { chain: 'fiat', amount: '40000000', token: usd });
      const cy = makeFakeCy();
      syncCytoscape(cy, inv([trace('trace-a', { nodes: [a1, a2], edges: [e1] })]));
      const call = cy.__addCalls.find((c) => c.data.id === 'e1')!;
      expect(call.data.label).toContain('$400,000.00');
    });

    it('27. aggregated fiat edges sum exactly', () => {
      const g: Group = { id: 'g1', name: 'Group 1', traceId: 'trace-a', collapsed: true };
      const a1 = wallet('a1', { kind: 'account', chain: 'fiat', address: 'ACCT-1111' });
      const a2 = wallet('a2', { kind: 'account', chain: 'fiat', address: 'ACCT-2222', groupId: 'g1' });
      const a3 = wallet('a3', { kind: 'account', chain: 'fiat', address: 'ACCT-3333', groupId: 'g1' });
      const e1 = edge('e1', 'a1', 'a2', { chain: 'fiat', amount: '40000000', token: usd });
      const e2 = edge('e2', 'a1', 'a3', { chain: 'fiat', amount: '40000000', token: usd });
      const cy = makeFakeCy();
      syncCytoscape(cy, inv([trace('trace-a', { nodes: [a1, a2, a3], edges: [e1, e2], groups: [g] })]));
      const agg = cy.__addCalls.find((c) => c.data.isAggregatedEdge)!;
      expect(agg.data.label).toContain('$800,000.00');
    });

    it('28. collapsed bundle of fiat edges sums exactly', () => {
      const a1 = wallet('a1', { kind: 'account', chain: 'fiat', address: 'ACCT-1111' });
      const a2 = wallet('a2', { kind: 'account', chain: 'fiat', address: 'ACCT-2222' });
      const e1 = edge('e1', 'a1', 'a2', { chain: 'fiat', amount: '40000000', token: usd });
      const e2 = edge('e2', 'a1', 'a2', { chain: 'fiat', amount: '40000000', token: usd });
      const bundle: EdgeBundle = { id: 'b1', traceId: 'trace-a', fromNodeId: 'a1', toNodeId: 'a2', token: 'USD', collapsed: true, edgeIds: ['e1', 'e2'] };
      const cy = makeFakeCy();
      syncCytoscape(cy, inv([trace('trace-a', { nodes: [a1, a2], edges: [e1, e2], edgeBundles: [bundle] })]));
      const call = cy.__addCalls.find((c) => c.data.id === 'b1')!;
      expect(call.data.label).toContain('$800,000.00');
    });

    it('29. fiat edge with a non-integer amount does not throw', () => {
      const g: Group = { id: 'g1', name: 'Group 1', traceId: 'trace-a', collapsed: true };
      const a1 = wallet('a1', { kind: 'account', chain: 'fiat', address: 'ACCT-1111' });
      const a2 = wallet('a2', { kind: 'account', chain: 'fiat', address: 'ACCT-2222' });
      const a3 = wallet('a3', { kind: 'account', chain: 'fiat', address: 'ACCT-3333', groupId: 'g1' });
      const e1 = edge('e1', 'a1', 'a2', { chain: 'fiat', amount: '1.5', token: usd });
      const e2 = edge('e2', 'a1', 'a3', { chain: 'fiat', amount: '1.5', token: usd });
      const e3 = edge('e3', 'a1', 'a3', { chain: 'fiat', amount: '100', token: usd });
      const bundle: EdgeBundle = { id: 'b1', traceId: 'trace-a', fromNodeId: 'a1', toNodeId: 'a2', token: 'USD', collapsed: true, edgeIds: ['e1'] };
      const cy = makeFakeCy();
      expect(() => syncCytoscape(cy, inv([trace('trace-a', { nodes: [a1, a2, a3], edges: [e1, e2, e3], groups: [g], edgeBundles: [bundle] })]))).not.toThrow();
      expect(() => syncCytoscape(makeFakeCy(), inv([trace('trace-a', { nodes: [a1, a2], edges: [e1] })]))).not.toThrow();
    });
  });
});

it('uses the same UTC date for graph transfers across time zones and year boundaries', () => {
  expect(formatShortDate('2011-10-26T23:17:31-07:00')).toBe('Oct 27, 2011');
  expect(formatShortDate('2020-01-01T00:05:00+05:00')).toBe('Dec 31, 2019');
  expect(formatShortDate('')).toBe('');
});
