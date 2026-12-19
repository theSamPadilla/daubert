import { randomUUID } from 'crypto';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { ExportToolsService } from './export-tools';

function setup() {
  const caseId = randomUUID(), investigationId = randomUUID(), productionId = randomUUID();
  const principal = { kind: 'mcp', userId: randomUUID(), organizationId: randomUUID() };
  const assertRole = jest.fn().mockResolvedValue(undefined);
  const trace = { visible: true, data: { nodes: [{ address: 'xyz', chain: 'bitcoin' }] } };
  const investigation = { caseId, id: investigationId, name: 'Chart / Test', traces: [trace, { ...trace, visible: false }] };
  const production = { caseId, id: productionId, name: 'Chronology', type: 'chronology',
    data: { entries: [{ date: '1 Jan', description: 'Order', source: null }] } };
  const getInv = jest.fn().mockResolvedValue(investigation);
  const getProd = jest.fn().mockResolvedValue(production);
  const pdf = Buffer.alloc(15000, 42);
  const renderer = {
    graphPng: jest.fn().mockResolvedValue('data:image/png;base64,YQ=='),
    htmlToPng: jest.fn().mockResolvedValue(Buffer.from('b')),
    htmlToPdf: jest.fn().mockResolvedValue(pdf),
    pngToPdf: jest.fn().mockResolvedValue(pdf),
  };
  const service = new ExportToolsService(
    { assertRole } as any, { findOne: getInv } as any, { findOne: getProd } as any, renderer as any,
    { lookupMany: async () => new Map() } as any,
    { lookupByAddresses: async () => new Map([['xyz', [{ name: 'Registry label' }]]]) } as any,
  );
  const server = new McpServer({ name: 'test', version: '1' });
  service.registerAll(server, { principal } as any);
  const run = (name: string, input: object) => (server as any)._registeredTools[name].handler(input);
  const graph = (opts = {}) => run('export_graph', { caseId, investigationId, ...opts });
  const chronology = (opts = {}) => run('export_chronology', { caseId, productionId, ...opts });
  const table = (opts = {}) => run('export_table', { caseId, productionId, ...opts });
  return { graph, table, chronology, assertRole, principal, caseId, investigation, production, renderer, getInv, getProd, trace, pdf };
}

it('checks viewer access before loading either resource', async () => {
  const { graph, chronology, assertRole, getInv, getProd, principal, caseId } = setup();
  assertRole.mockRejectedValue(new Error('denied'));
  expect((await graph()).isError).toBe(true);
  expect((await chronology()).isError).toBe(true);
  expect(assertRole).toHaveBeenCalledWith(principal, caseId, 'viewer');
  expect(getInv).not.toHaveBeenCalled();
  expect(getProd).not.toHaveBeenCalled();
});

it('rejects cross-case ids even when the caller can read both cases', async () => {
  const { graph, chronology, renderer } = setup();
  expect((await graph({ caseId: randomUUID() })).isError).toBe(true);
  expect((await chronology({ caseId: randomUUID() })).isError).toBe(true);
  expect(renderer.graphPng).not.toHaveBeenCalled();
  expect(renderer.htmlToPdf).not.toHaveBeenCalled();
});

it('exports only visible layers with registry labels, file metadata and image bytes', async () => {
  const { graph, renderer, trace } = setup();
  const result = await graph();
  expect(renderer.graphPng).toHaveBeenCalledWith(expect.objectContaining({ traces: [trace] }),
    'dark', [expect.objectContaining({ name: 'Registry label' })]);
  expect(JSON.parse(result.content[0].text)).toEqual({ filename: 'chart_test.png', mimeType: 'image/png', bytes: 1 });
  expect(result.content[1]).toEqual({ type: 'image', data: 'YQ==', mimeType: 'image/png' });
});

it('embeds untruncated graph and chronology PDFs with chosen orientation', async () => {
  const { graph, chronology, renderer, pdf } = setup();
  const a = await graph({ format: 'pdf', theme: 'light', orientation: 'portrait' });
  const b = await chronology({ orientation: 'landscape' });
  expect(renderer.pngToPdf).toHaveBeenCalledWith(expect.any(String), { landscape: false });
  expect(renderer.htmlToPdf).toHaveBeenCalledWith(expect.stringContaining('Order'), { landscape: true });
  for (const result of [a, b]) {
    expect(result.content[1].type).toBe('resource');
    expect(result.content[1].resource.mimeType).toBe('application/pdf');
    expect(result.content[1].resource.blob).toEqual(pdf.toString('base64'));
  }
});

it('supports CSV and PNG from the same saved chronology', async () => {
  const { chronology } = setup();
  const csv = await chronology({ format: 'csv' });
  expect(Buffer.from(csv.content[1].resource.blob, 'base64').toString()).toContain('Order');
  expect((await chronology({ format: 'png' })).content[1].type).toBe('image');
});

it('rejects unsupported productions, empty charts and oversized results explicitly', async () => {
  const { graph, chronology, production, investigation, renderer } = setup();
  production.type = 'report';
  expect((await chronology()).isError).toBe(true);
  renderer.pngToPdf.mockResolvedValue(Buffer.alloc(5 * 1024 * 1024 + 1));
  expect((await graph({ format: 'pdf' })).isError).toBe(true);
  investigation.traces = [];
  expect((await graph()).isError).toBe(true);
});

it('exports a table only through the matching case-scoped tool', async () => {
  const { table, production, chronology } = setup();
  expect((await table()).isError).toBe(true);
  Object.assign(production, { type: 'table', data: { columns: ['BTC'], rows: [['0.00000001']] } });
  expect((await chronology()).isError).toBe(true);
  const result = await table({ format: 'csv' });
  expect(Buffer.from(result.content[1].resource.blob, 'base64').toString()).toContain('0.00000001');
});
