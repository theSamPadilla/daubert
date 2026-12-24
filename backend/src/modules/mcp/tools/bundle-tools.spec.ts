import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import type { TracesService } from '../../traces/traces.service';
import { registerBundleTool } from './bundle-tools';

const traceId = '55555555-5555-4555-8555-555555555555';
const principal = { kind: 'mcp' as const, sessionId: 's', userId: 'u', organizationId: 'o' };
const edge = { from: 'a', to: 'b', chain: 'ethereum', token: 'ETH' };
const token = { symbol: 'ABC', decimals: 6, address: 'one' };
const name = 'create_trace_bundle';

describe(name, () => {
  const server = new McpServer({ name: 'test', version: '1' });
  const client = new Client({ name: 'test', version: '1' });
  const audit = jest.fn();
  const traces = {
    findOne: jest.fn(),
    findAllForInvestigation: jest.fn(),
    createEdgeBundle: jest.fn(),
  };
  const call = (args: Record<string, unknown> = {}) =>
    client.callTool({ name, arguments: { traceId, edgeIds: ['e1', 'e2'], ...args } });
  const graph = (first = {}, second = {}) => {
    const edges = [{ ...edge, id: 'e1', ...first }, { ...edge, id: 'e2', ...second }];
    traces.findOne.mockResolvedValue({ investigationId: 'inv', data: { edges } });
  };
  beforeAll(async () => {
    registerBundleTool(server, traces as unknown as TracesService, principal, audit);
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(a), client.connect(b)]);
  });
  afterAll(async () => { await client.close(); await server.close(); });
  beforeEach(() => {
    jest.clearAllMocks();
    graph();
    traces.findAllForInvestigation.mockResolvedValue([]);
    traces.createEdgeBundle.mockResolvedValue({ id: 'bundle' });
  });

  it('bundles only the requested transfers and audits the reference without the label', async () => {
    const result = await call({ label: '6 ETH', color: '#eab308' });
    expect(result.isError).toBeFalsy();
    expect(traces.findOne).toHaveBeenCalledWith(traceId, principal, 'editor');
    expect(traces.findAllForInvestigation).toHaveBeenCalledWith('inv', principal);
    expect(traces.createEdgeBundle).toHaveBeenCalledWith(traceId, {
      fromNodeId: 'a', toNodeId: 'b', edgeIds: ['e1', 'e2'], collapsed: true,
      label: '6 ETH', color: '#eab308', token: 'ETH',
    }, principal);
    expect(audit).toHaveBeenCalledWith(name, 'trace:' + traceId, 'ok', { bundleId: 'bundle', count: 2 });
  });
  it('accepts matching structured assets', async () => {
    graph({ token }, { token: { ...token } });
    expect((await call()).isError).toBeFalsy();
    expect(traces.createEdgeBundle).toHaveBeenCalledWith(traceId, expect.objectContaining({ token: 'ABC' }), principal);
  });
  it('denies viewers before inspecting any sibling trace', async () => {
    traces.findOne.mockRejectedValueOnce(new Error('forbidden'));
    expect((await call()).isError).toBe(true);
    expect(traces.findAllForInvestigation).not.toHaveBeenCalled();
    expect(traces.createEdgeBundle).not.toHaveBeenCalled();
    expect(audit).toHaveBeenCalledWith(name, 'trace:' + traceId, 'error', { message: 'forbidden' });
  });
  it.each([
    { edgeIds: ['e1'] }, { edgeIds: ['e1', 'e1'] }, { edgeIds: ['e1', 'foreign'] },
    { color: 'invalid' }, { label: '   ' },
  ])('rejects invalid selections and styling %j', async args => {
    expect((await call(args)).isError).toBe(true);
    expect(traces.createEdgeBundle).not.toHaveBeenCalled();
  });
  it.each([
    { from: 'b', to: 'a' }, { to: 'other' }, { chain: 'other' }, { token: 'ABC' },
    { token: { ...token, address: 'two' } }, { token: { ...token, decimals: 18 } }, { tokenId: '42' },
  ])('rejects incompatible transfers %j', async override => {
    graph({ token }, { token, ...override });
    expect((await call()).isError).toBe(true);
    expect(traces.createEdgeBundle).not.toHaveBeenCalled();
  });
  it('prevents double counting across layers', async () => {
    traces.findAllForInvestigation.mockResolvedValue([{ data: { edgeBundles: [{ edgeIds: ['e2'] }] } }]);
    expect((await call()).isError).toBe(true);
    expect(traces.createEdgeBundle).not.toHaveBeenCalled();
  });
});
