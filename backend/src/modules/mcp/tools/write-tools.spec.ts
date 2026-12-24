/**
 * WriteToolsService unit tests.
 *
 * Mutation tools under test (Task 16 — BYOA MCP security criterion #4:
 * every agent mutation is audited with (session, user, org) attribution):
 *   - create_investigation   — creates an investigation under a case.
 *   - import_transactions    — adds parsed txs to a trace.
 *   - update_trace_nodes     — edits existing node labels, notes and colors.
 *   - create_production      — creates a production under a case.
 *   - update_production      — updates a production (name/data/ops).
 *
 * Acceptance criteria exercised here:
 *   (a) viewer-only / cross-org failures throw → tool result `isError`,
 *       AND an audit row is written with `status='error'` and detail.message.
 *   (b) successful editor mutation calls the service AND writes
 *       `status='ok'` with detail describing the result.
 *   (c) audit rows MUST carry (auth.session.id, auth.principal.userId,
 *       auth.principal.organizationId) exactly.
 *
 * Harness mirrors navigate-tools.spec / read-tools.spec — build a real
 * McpServer, register handlers via WriteToolsService.registerAll(), then
 * pluck the handler out of `_registeredTools` and invoke it directly.
 */

import { ForbiddenException } from '@nestjs/common';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

import { CaseAccessService } from '../../auth/case-access.service';
import { InvestigationsService } from '../../investigations/investigations.service';
import { TracesService } from '../../traces/traces.service';
import { ProductionsService } from '../../productions/productions.service';
import { AgentAuditService } from '../agent-audit.service';
import { AuthSuccess } from '../mcp-auth.helper';
import { WriteToolsService, importTxItemSchema } from './write-tools';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const USER_ID = '11111111-1111-1111-1111-111111111111';
const ORG_ID = '22222222-2222-2222-2222-222222222222';
const SESSION_ID = '33333333-3333-3333-3333-333333333333';
const CASE_ID = '44444444-4444-4444-4444-444444444444';
const TRACE_ID = '55555555-5555-4555-8555-555555555555';
const PROD_ID = '66666666-6666-6666-6666-666666666666';

const USER = { id: USER_ID, email: 'u@example.com' } as any;
const SESSION = { id: SESSION_ID, ownerUserId: USER_ID, organizationId: ORG_ID } as any;

// A realistic Bitcoin payment row: a null-address input (bare script), a
// change output with cited evidence, and an OP_RETURN output.
const FULL_UTXO = {
  inputs: [
    {
      address: 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq',
      value: '250000',
      prevTxid: 'a'.repeat(64),
      prevVout: 0,
      scriptType: 'v0_p2wpkh',
    },
    {
      address: null,
      value: '100000',
      prevTxid: 'b'.repeat(64),
      prevVout: 3,
      coinbase: false,
    },
  ],
  outputs: [
    {
      address: '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa',
      value: '300000',
      index: 0,
      scriptType: 'p2pkh',
    },
    {
      address: 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq',
      value: '48000',
      index: 1,
      change: true,
      changeEvidence: ['self-send back to an input address'],
    },
    { address: null, value: '0', index: 2, opReturn: true },
  ],
  fee: '2000',
  warnings: ['coinjoin-like structure'],
  confirmed: true,
  blockHeight: 830000,
  vout: 0,
  legType: 'output' as const,
  junction: false,
};

const BTC_TX_ITEM = {
  from: 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq',
  to: '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa',
  txHash: 'c'.repeat(64),
  chain: 'bitcoin',
  timestamp: '2026-01-01T00:00:00Z',
  amount: '300000',
  token: 'BTC',
  utxo: FULL_UTXO,
};

// A realistic SPL transfer row: leg 2 of a Jupiter swap signature, flagged as
// spam with its evidence. Every SolanaContext field is populated.
const FULL_SOLANA = {
  transferIndex: 2,
  feePayer: '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM',
  kind: 'spl' as const,
  mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  decimals: 6,
  fromTokenAccount: 'H7bTHGb5Cvo5fGe5jBDNDPUwBHcQ3sBrCXbBrjSyPk5S',
  toTokenAccount: '3emsAVdmGKERbHjmGfQ6oZ1e35dkf5iYcS6U4CPKFVaa',
  type: 'TRANSFER',
  source: 'JUPITER',
  slot: 250_000_000,
  spam: true,
  spamEvidence: ['unsolicited', 'unknown-mint'],
};

const SOL_TX_ITEM = {
  from: '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM',
  to: '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU',
  txHash: '5'.repeat(87),
  chain: 'solana',
  timestamp: '2026-01-01T00:00:00Z',
  amount: '125.5',
  token: 'USDC',
  solana: FULL_SOLANA,
};

const AUTH: AuthSuccess = {
  kind: 'oauth',
  user: USER,
  session: SESSION,
  principal: {
    kind: 'mcp',
    userId: USER_ID,
    organizationId: ORG_ID,
    sessionId: SESSION_ID,
  },
};

// ---------------------------------------------------------------------------
// Harness
// ---------------------------------------------------------------------------

function buildService(overrides: {
  caseAccess?: any;
  investigations?: any;
  traces?: any;
  productions?: any;
  audit?: any;
} = {}) {
  const caseAccess = {
    assertRole: jest.fn().mockResolvedValue({ id: 'm-1', userId: USER_ID, caseId: CASE_ID, role: 'editor' }),
    ...overrides.caseAccess,
  } as unknown as CaseAccessService;

  const investigations = {
    create: jest.fn().mockResolvedValue({ id: 'inv-new', name: 'Inv A', caseId: CASE_ID }),
    ...overrides.investigations,
  } as unknown as InvestigationsService;

  const traces = {
    updateNodes: jest.fn().mockResolvedValue({ nodeIds: ['n1', 'n2'], count: 2 }),
    importTransactions: jest
      .fn()
      .mockResolvedValue({ added: { nodes: 2, edges: 3 } }),
    ...overrides.traces,
  } as unknown as TracesService;

  const productions = {
    create: jest.fn().mockResolvedValue({ id: PROD_ID, name: 'P', type: 'report', caseId: CASE_ID }),
    update: jest.fn().mockResolvedValue({ id: PROD_ID, name: 'P', type: 'report', caseId: CASE_ID }),
    ...overrides.productions,
  } as unknown as ProductionsService;

  const audit = {
    log: jest.fn().mockResolvedValue(undefined),
    ...overrides.audit,
  } as unknown as AgentAuditService;

  const service = new WriteToolsService(
    caseAccess,
    investigations,
    traces,
    productions,
    audit,
  );
  const server = new McpServer({ name: 'test-mcp', version: '0.0.1' });
  service.registerAll(server, AUTH);

  return { server, caseAccess, investigations, traces, productions, audit };
}

async function callTool(
  server: McpServer,
  name: string,
  args: Record<string, unknown> = {},
): Promise<{ content: { type: string; text: string }[]; isError?: boolean }> {
  const tools = (server as any)._registeredTools as Record<
    string,
    { handler: (...handlerArgs: unknown[]) => Promise<unknown> }
  >;
  const tool = tools[name];
  if (!tool) throw new Error(`Tool not registered: ${name}`);
  const extra = {} as unknown;
  const result =
    Object.keys(args).length > 0
      ? await tool.handler(args, extra)
      : await tool.handler(extra);
  return result as { content: { type: string; text: string }[]; isError?: boolean };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('WriteToolsService', () => {
  describe('trace layers and wallets', () => {
    const investigationId = '77777777-7777-4777-8777-777777777777';
    const layer = { id: TRACE_ID, investigationId, name: 'Overview', visible: false, color: '#00abcd', collapsed: false };
    const wallet = { chain: 'ethereum', address: '0x' + 'ab'.repeat(20), label: 'Known', notes: 'Private',
      size: 120, color: '#ab00cd', position: { x: 22, y: -10 } };

    it('advertises the workflow in tools/list and validates layer and wallet options', async () => {
      const { server } = buildService();
      const handler = (server.server as any)._requestHandlers.get('tools/list');
      const res = await handler({ method: 'tools/list', params: {} }, {});
      const fields = Object.fromEntries(res.tools.map((t: any) => [t.name, Object.keys(t.inputSchema.properties)]));
      expect(fields.create_investigation).toContain('initialTraceName');
      expect(fields.create_trace).toEqual(expect.arrayContaining(['investigationId', 'name', 'visible', 'collapsed', 'color']));
      expect(fields.update_trace).toEqual(expect.arrayContaining(['traceId', 'name', 'visible', 'collapsed', 'color']));
      expect(fields.add_trace_wallet).toEqual(expect.arrayContaining(['traceId', ...Object.keys(wallet)]));
      expect(fields.create_trace_bundle).toEqual(expect.arrayContaining(['traceId', 'edgeIds', 'label', 'color']));
      const tools = (server as any)._registeredTools;
      expect(tools.create_trace.inputSchema.safeParse({ investigationId, name: '  ' }).success).toBe(false);
      expect(tools.update_trace.inputSchema.safeParse({ traceId: TRACE_ID, visible: 'true' }).success).toBe(false);
      const valid = (extra: object) => tools.add_trace_wallet.inputSchema.safeParse({
        traceId: TRACE_ID, ...wallet, ...extra,
      }).success;
      expect(valid({})).toBe(true);
      for (const invalid of [{ address: ' ' }, { chain: 'fiat' }, { color: 'blue' }, { size: 121 },
        { position: { x: 1 } }, { position: { x: Infinity, y: 1 } }]) expect(valid(invalid)).toBe(false);
    });

    it('names the initial trace and creates an empty sibling without accepting graph payloads', async () => {
      const create = jest.fn().mockResolvedValue({ ...layer, data: { nodes: ['private'] } });
      const { server, investigations, audit } = buildService({ traces: { create } });
      await callTool(server, 'create_investigation', { caseId: CASE_ID, name: 'Case', initialTraceName: 'Overview' });
      expect(investigations.create).toHaveBeenCalledWith(CASE_ID, { name: 'Case', initialTraceName: 'Overview' });
      const result = await callTool(server, 'create_trace', {
        investigationId, name: 'Overview', visible: false, data: { nodes: ['bad'] },
      });
      expect(create).toHaveBeenCalledWith(investigationId, expect.objectContaining({
        name: 'Overview', visible: false, data: { nodes: [], edges: [] },
      }), AUTH.principal);
      expect(JSON.parse(result.content[0].text)).toMatchObject({ traceId: TRACE_ID, visible: false });
      expect(result.content[0].text).not.toContain('private');
      expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({
        action: 'create_trace', status: 'ok', targetRef: 'investigation:' + investigationId, detail: { traceId: TRACE_ID },
      }));
    });

    it('only forwards named metadata fields, rejects empty edits and audits the changed fields', async () => {
      const update = jest.fn().mockResolvedValue(layer);
      const { server, audit } = buildService({ traces: { update } });
      const empty = await callTool(server, 'update_trace', { traceId: TRACE_ID, data: { nodes: [] } });
      expect(empty.isError).toBe(true);
      expect(update).not.toHaveBeenCalled();
      await callTool(server, 'update_trace', { traceId: TRACE_ID, data: {}, visible: false, name: 'Overview' });
      expect(update).toHaveBeenCalledWith(TRACE_ID, { name: 'Overview', visible: false }, AUTH.principal);
      expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({
        action: 'update_trace', status: 'ok', detail: { fields: ['name', 'visible'] },
      }));
    });

    it('passes the MCP principal to addWallet and only audits the ID and outcome', async () => {
      const detail = { nodeId: 'n1', created: true };
      const addWallet = jest.fn().mockResolvedValue(detail);
      const { server, audit } = buildService({ traces: { addWallet } });
      const result = await callTool(server, 'add_trace_wallet', { traceId: TRACE_ID, ...wallet });
      expect(JSON.parse(result.content[0].text)).toEqual({ traceId: TRACE_ID, ...detail });
      expect(addWallet).toHaveBeenCalledWith(TRACE_ID, wallet, AUTH.principal);
      expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({
        action: 'add_trace_wallet', status: 'ok', targetRef: 'trace:' + TRACE_ID, detail,
      }));
    });

    it.each([
      ['create_trace', 'create', { investigationId, name: 'Overview' }],
      ['update_trace', 'update', { traceId: TRACE_ID, visible: true }],
      ['add_trace_wallet', 'addWallet', { traceId: TRACE_ID, ...wallet }],
    ] as const)('records denied %s with the acting session', async (action, method, args) => {
      const { server, audit } = buildService({ traces: { [method]: jest.fn().mockRejectedValue(new ForbiddenException('Denied')) } });
      expect((await callTool(server, action, args)).isError).toBe(true);
      expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({
        action, status: 'error', sessionId: SESSION_ID, organizationId: ORG_ID, userId: USER_ID, detail: { message: 'Denied' },
      }));
    });
  });

  describe('update_trace_nodes', () => {
    const updates = [{ nodeId: 'n1', label: 'Example', color: '#aBc123' }, { nodeId: 'n2', notes: 'private note' }];

    it('publishes the fields and validates batches through the SDK schema', async () => {
      const { server } = buildService();
      const handler = (server.server as any)._requestHandlers.get('tools/list');
      const res = await handler({ method: 'tools/list', params: {} }, {});
      const tool = res.tools.find((t: any) => t.name === 'update_trace_nodes');
      expect(Object.keys(tool.inputSchema.properties.updates.items.properties).sort())
        .toEqual(['color', 'label', 'nodeId', 'notes', 'position', 'size']);
      const schema = (server as any)._registeredTools.update_trace_nodes.inputSchema;
      const valid = (items: unknown[]) => schema.safeParse({ traceId: TRACE_ID, updates: items }).success;
      expect(valid(updates)).toBe(true);
      expect(valid([{ nodeId: 'n1', notes: '' }])).toBe(true);
      expect(valid([])).toBe(false);
      expect(valid([{ nodeId: 'n1' }])).toBe(false);
      expect(valid([{ nodeId: 'n1', color: 'green' }])).toBe(false);
      expect(valid([{ ...updates[0], address: 'new' }])).toBe(false);
      expect(valid([updates[0], updates[0]])).toBe(false);
      expect(valid(Array.from({ length: 101 }, (_, i) => ({ nodeId: String(i), label: 'X' })))).toBe(false);
    });

    it('updates selected node fields and audits only IDs, count and field names', async () => {
      const { server, traces, audit } = buildService();
      const result = await callTool(server, 'update_trace_nodes', { traceId: TRACE_ID, updates });
      expect(result.isError).toBeFalsy();
      expect(traces.updateNodes).toHaveBeenCalledWith(TRACE_ID, updates, AUTH.principal);
      expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({
        action: 'update_trace_nodes', targetRef: `trace:${TRACE_ID}`, status: 'ok',
        detail: { nodeIds: ['n1', 'n2'], count: 2, fields: ['color', 'label', 'notes'] },
      }));
    });

    it('audits an editor denial and reports failure', async () => {
      const updateNodes = jest.fn().mockRejectedValue(new ForbiddenException('Denied'));
      const { server, audit } = buildService({ traces: { updateNodes } });
      const result = await callTool(server, 'update_trace_nodes', { traceId: TRACE_ID, updates });
      expect(result.isError).toBe(true);
      expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({
        action: 'update_trace_nodes', targetRef: `trace:${TRACE_ID}`, status: 'error', detail: { message: 'Denied' },
      }));
    });
  });

  // -------------------------------------------------------------------------
  // create_investigation
  // -------------------------------------------------------------------------

  describe('create_investigation', () => {
    it('asserts editor before creating; audits ok with attribution', async () => {
      const assertRole = jest.fn().mockResolvedValue({ role: 'editor' });
      const { server, investigations, audit } = buildService({
        caseAccess: { assertRole },
      });

      const result = await callTool(server, 'create_investigation', {
        caseId: CASE_ID,
        name: 'Inv A',
        notes: 'notes here',
      });

      expect(assertRole).toHaveBeenCalledWith(AUTH.principal, CASE_ID, 'editor');
      expect(investigations.create).toHaveBeenCalledWith(CASE_ID, {
        name: 'Inv A',
        notes: 'notes here',
      });
      expect(result.isError).toBeUndefined();

      // Audit row carries exact (session, user, org) attribution.
      expect(audit.log).toHaveBeenCalledTimes(1);
      const params = (audit.log as jest.Mock).mock.calls[0][0];
      expect(params).toMatchObject({
        sessionId: SESSION_ID,
        userId: USER_ID,
        organizationId: ORG_ID,
        action: 'create_investigation',
        targetRef: `case:${CASE_ID}`,
        status: 'ok',
      });
    });

    it('on a viewer-only case: tool result isError, audits status=error, service NOT called', async () => {
      const assertRole = jest
        .fn()
        .mockRejectedValue(new ForbiddenException(`Requires role 'editor' or higher`));
      const { server, investigations, audit } = buildService({
        caseAccess: { assertRole },
      });

      const result = await callTool(server, 'create_investigation', {
        caseId: CASE_ID,
        name: 'Inv A',
      });

      expect(result.isError).toBe(true);
      expect(result.content[0].text).toContain('editor');
      expect(investigations.create).not.toHaveBeenCalled();

      expect(audit.log).toHaveBeenCalledTimes(1);
      const params = (audit.log as jest.Mock).mock.calls[0][0];
      expect(params).toMatchObject({
        sessionId: SESSION_ID,
        userId: USER_ID,
        organizationId: ORG_ID,
        action: 'create_investigation',
        targetRef: `case:${CASE_ID}`,
        status: 'error',
      });
      // detail captures the error message so operators can grep audit rows.
      expect(params.detail).toBeDefined();
      expect(JSON.stringify(params.detail)).toContain('editor');
    });
  });

  // -------------------------------------------------------------------------
  // import_transactions
  // -------------------------------------------------------------------------

  describe('import_transactions', () => {
    it('calls tracesService.importTransactions with the mcp principal; audits ok with detail.added', async () => {
      const importFn = jest
        .fn()
        .mockResolvedValue({ added: { nodes: 1, edges: 4 } });
      const { server, traces, audit } = buildService({
        traces: { importTransactions: importFn },
      });

      const txs = [
        {
          from: '0xabc',
          to: '0xdef',
          txHash: '0xhash1',
          chain: 'ethereum',
          timestamp: '2026-01-01T00:00:00Z',
          amount: '1.5',
          token: 'USDT', // SYMBOL STRING, not an object
        },
      ];

      const result = await callTool(server, 'import_transactions', {
        traceId: TRACE_ID,
        transactions: txs,
      });

      expect(importFn).toHaveBeenCalledTimes(1);
      const [traceIdArg, dtoArg, principalArg] = importFn.mock.calls[0];
      expect(traceIdArg).toBe(TRACE_ID);
      expect(dtoArg).toEqual({ transactions: txs });
      // Defense-in-depth: the SAME mcp principal must flow into the service.
      expect(principalArg).toBe(AUTH.principal);

      expect(result.isError).toBeUndefined();

      expect(audit.log).toHaveBeenCalledTimes(1);
      const params = (audit.log as jest.Mock).mock.calls[0][0];
      expect(params).toMatchObject({
        sessionId: SESSION_ID,
        userId: USER_ID,
        organizationId: ORG_ID,
        action: 'import_transactions',
        targetRef: `trace:${TRACE_ID}`,
        status: 'ok',
      });
      // detail surfaces the service's count payload.
      expect(params.detail).toMatchObject({ added: { nodes: 1, edges: 4 } });
    });

    it('audits status=error when the service rejects (e.g. forbidden)', async () => {
      const importFn = jest
        .fn()
        .mockRejectedValue(new ForbiddenException('cross_org_access'));
      const { server, audit } = buildService({
        traces: { importTransactions: importFn },
      });

      const result = await callTool(server, 'import_transactions', {
        traceId: TRACE_ID,
        transactions: [
          {
            from: '0xa',
            to: '0xb',
            txHash: '0xh',
            chain: 'ethereum',
            timestamp: '2026-01-01T00:00:00Z',
            amount: '1',
            token: 'ETH',
          },
        ],
      });

      expect(result.isError).toBe(true);
      expect(result.content[0].text).toContain('cross_org_access');

      expect(audit.log).toHaveBeenCalledTimes(1);
      const params = (audit.log as jest.Mock).mock.calls[0][0];
      expect(params).toMatchObject({
        sessionId: SESSION_ID,
        userId: USER_ID,
        organizationId: ORG_ID,
        action: 'import_transactions',
        targetRef: `trace:${TRACE_ID}`,
        status: 'error',
      });
      expect(JSON.stringify(params.detail)).toContain('cross_org_access');
    });

    it('forwards utxo provenance to the service untouched (BTC import)', async () => {
      const importFn = jest
        .fn()
        .mockResolvedValue({ added: { nodes: 3, edges: 2 } });
      const { server } = buildService({
        traces: { importTransactions: importFn },
      });

      const result = await callTool(server, 'import_transactions', {
        traceId: TRACE_ID,
        transactions: [BTC_TX_ITEM],
      });

      expect(result.isError).toBeUndefined();
      const [, dtoArg] = importFn.mock.calls[0];
      expect(dtoArg.transactions[0].utxo).toEqual(FULL_UTXO);
    });

    it('forwards solana provenance to the service untouched (SOL import)', async () => {
      const importFn = jest
        .fn()
        .mockResolvedValue({ added: { nodes: 2, edges: 1 } });
      const { server } = buildService({
        traces: { importTransactions: importFn },
      });

      const result = await callTool(server, 'import_transactions', {
        traceId: TRACE_ID,
        transactions: [SOL_TX_ITEM],
      });

      expect(result.isError).toBeUndefined();
      const [, dtoArg] = importFn.mock.calls[0];
      expect(dtoArg.transactions[0].solana).toEqual(FULL_SOLANA);
    });
  });

  // -------------------------------------------------------------------------
  // importTxItemSchema — the MCP-side whitelist layer.
  //
  // zod strips unknown keys by default, exactly like the REST DTO's
  // `whitelist: true`. If `utxo` were not declared on this schema, a model's
  // Bitcoin import would reach the service with the provenance deleted and no
  // error raised anywhere. The utxo sub-objects are strict, so junk inside
  // utxo is REJECTED rather than dropped.
  // -------------------------------------------------------------------------

  describe('importTxItemSchema (zod whitelist layer)', () => {
    it('parses a BTC item and keeps the full utxo payload', () => {
      const parsed = importTxItemSchema.parse(BTC_TX_ITEM);

      expect(parsed.utxo).toEqual(FULL_UTXO);
      expect(parsed.utxo!.inputs[1].address).toBeNull();
      expect(parsed.utxo!.outputs[1].change).toBe(true);
      expect(parsed.utxo!.outputs[1].changeEvidence).toEqual([
        'self-send back to an input address',
      ]);
      expect(parsed.utxo!.outputs[2].opReturn).toBe(true);
      expect(parsed.utxo!.legType).toBe('output');
      expect(parsed.utxo!.junction).toBe(false);
    });

    it('REJECTS an unknown key inside utxo (strict)', () => {
      const res = importTxItemSchema.safeParse({
        ...BTC_TX_ITEM,
        utxo: { ...FULL_UTXO, rawHex: '0200000001' },
      });

      expect(res.success).toBe(false);
    });

    it('REJECTS an unknown key inside a utxo output (strict)', () => {
      const outputs = FULL_UTXO.outputs.map((o, i) =>
        i === 0 ? { ...o, spentBy: 'deadbeef' } : o,
      );
      const res = importTxItemSchema.safeParse({
        ...BTC_TX_ITEM,
        utxo: { ...FULL_UTXO, outputs },
      });

      expect(res.success).toBe(false);
    });

    it('REJECTS a structurally invalid utxo (inputs not an array)', () => {
      const res = importTxItemSchema.safeParse({
        ...BTC_TX_ITEM,
        utxo: { ...FULL_UTXO, inputs: 'nope' },
      });

      expect(res.success).toBe(false);
    });

    it('REJECTS an out-of-range legType', () => {
      const res = importTxItemSchema.safeParse({
        ...BTC_TX_ITEM,
        utxo: { ...FULL_UTXO, legType: 'sideways' },
      });

      expect(res.success).toBe(false);
    });

    it('accepts blockHeight: null (unconfirmed rows)', () => {
      const parsed = importTxItemSchema.parse({
        ...BTC_TX_ITEM,
        utxo: { ...FULL_UTXO, confirmed: false, blockHeight: null },
      });

      expect(parsed.utxo!.blockHeight).toBeNull();
    });

    it('reaches the model: tools/list advertises utxo on import_transactions', async () => {
      // The schema is useless if the JSON-Schema conversion the SDK performs
      // for tools/list drops or chokes on it — a model that never sees `utxo`
      // will never send one.
      const { server } = buildService();
      const handler = (server.server as any)._requestHandlers.get('tools/list');
      const res = await handler({ method: 'tools/list', params: {} }, {} as any);

      const tool = res.tools.find((t: any) => t.name === 'import_transactions');
      const schema = JSON.stringify(tool.inputSchema);

      expect(schema).toContain('utxo');
      expect(schema).toContain('prevTxid');
      expect(schema).toContain('changeEvidence');
      // strict → the three utxo objects plus solana forbid extra properties.
      expect(schema.match(/"additionalProperties":false/g)).toHaveLength(4);
    });

    it('reaches the model: tools/list advertises solana on import_transactions', async () => {
      // Same reasoning as the utxo case — a model that never sees `solana`
      // will never send a transferIndex, and multi-leg signatures collapse.
      const { server } = buildService();
      const handler = (server.server as any)._requestHandlers.get('tools/list');
      const res = await handler({ method: 'tools/list', params: {} }, {} as any);

      const tool = res.tools.find((t: any) => t.name === 'import_transactions');
      const schema = JSON.stringify(tool.inputSchema);

      expect(schema).toContain('solana');
      expect(schema).toContain('transferIndex');
      expect(schema).toContain('feePayer');
      expect(schema).toContain('spamEvidence');
    });

    it('EVM regression: an item with no utxo parses and gains no utxo field', () => {
      const parsed = importTxItemSchema.parse({
        from: '0xabc',
        to: '0xdef',
        txHash: '0xhash1',
        chain: 'ethereum',
        timestamp: '2026-01-01T00:00:00Z',
        amount: '1.5',
        token: 'USDT',
      });

      expect(parsed.utxo).toBeUndefined();
      expect(parsed.solana).toBeUndefined();
      expect(parsed.token).toBe('USDT');
    });

    // Solana per-transfer context — the same zod whitelist layer. `solana` is
    // also a strictObject: a model that invents a field inside it is told, not
    // quietly obeyed.

    it('parses a SOL item and keeps the full solana payload', () => {
      const parsed = importTxItemSchema.parse(SOL_TX_ITEM);

      expect(parsed.solana).toEqual(FULL_SOLANA);
      expect(parsed.solana!.transferIndex).toBe(2);
      expect(parsed.solana!.kind).toBe('spl');
      expect(parsed.solana!.spam).toBe(true);
      expect(parsed.solana!.spamEvidence).toEqual(['unsolicited', 'unknown-mint']);
    });

    it('parses a native SOL item carrying only the required fields', () => {
      const parsed = importTxItemSchema.parse({
        ...SOL_TX_ITEM,
        token: 'SOL',
        solana: {
          transferIndex: 0,
          feePayer: '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM',
          kind: 'native',
        },
      });

      expect(parsed.solana!.kind).toBe('native');
      expect(parsed.solana!.mint).toBeUndefined();
    });

    it('REJECTS an unknown key inside solana (strict)', () => {
      const res = importTxItemSchema.safeParse({
        ...SOL_TX_ITEM,
        solana: { ...FULL_SOLANA, rawHex: '0x00' },
      });

      expect(res.success).toBe(false);
    });

    it('REJECTS a solana context missing transferIndex', () => {
      const { transferIndex: _i, ...noIndex } = FULL_SOLANA;
      const res = importTxItemSchema.safeParse({ ...SOL_TX_ITEM, solana: noIndex });

      expect(res.success).toBe(false);
    });

    it('REJECTS a solana context missing feePayer', () => {
      const { feePayer: _f, ...noPayer } = FULL_SOLANA;
      const res = importTxItemSchema.safeParse({ ...SOL_TX_ITEM, solana: noPayer });

      expect(res.success).toBe(false);
    });

    it('REJECTS a solana context missing kind', () => {
      const { kind: _k, ...noKind } = FULL_SOLANA;
      const res = importTxItemSchema.safeParse({ ...SOL_TX_ITEM, solana: noKind });

      expect(res.success).toBe(false);
    });

    it('REJECTS an out-of-range kind', () => {
      const res = importTxItemSchema.safeParse({
        ...SOL_TX_ITEM,
        solana: { ...FULL_SOLANA, kind: 'nft' },
      });

      expect(res.success).toBe(false);
    });

    it('REJECTS an oversized spamEvidence array', () => {
      const res = importTxItemSchema.safeParse({
        ...SOL_TX_ITEM,
        solana: {
          ...FULL_SOLANA,
          spamEvidence: Array.from({ length: 11 }, (_v, i) => `reason-${i}`),
        },
      });

      expect(res.success).toBe(false);
    });
  });

  // -------------------------------------------------------------------------
  // create_production
  // -------------------------------------------------------------------------

  describe('create_production', () => {
    it('calls productionsService.create and audits ok', async () => {
      const create = jest
        .fn()
        .mockResolvedValue({ id: PROD_ID, name: 'P', type: 'report' });
      const { server, productions, audit } = buildService({
        productions: { create },
      });

      const data = { foo: 'bar' };
      const result = await callTool(server, 'create_production', {
        caseId: CASE_ID,
        name: 'P',
        type: 'report',
        data,
      });

      expect(create).toHaveBeenCalledTimes(1);
      const [caseIdArg, dtoArg, principalArg] = create.mock.calls[0];
      expect(caseIdArg).toBe(CASE_ID);
      expect(dtoArg).toMatchObject({ name: 'P', type: 'report', data });
      expect(principalArg).toBe(AUTH.principal);

      expect(result.isError).toBeUndefined();

      expect(audit.log).toHaveBeenCalledTimes(1);
      const params = (audit.log as jest.Mock).mock.calls[0][0];
      expect(params).toMatchObject({
        sessionId: SESSION_ID,
        userId: USER_ID,
        organizationId: ORG_ID,
        action: 'create_production',
        targetRef: `case:${CASE_ID}`,
        status: 'ok',
      });
    });

    it('cross-org case: assertRole throws, audits status=error, service NOT called', async () => {
      const assertRole = jest
        .fn()
        .mockRejectedValue(new ForbiddenException('cross_org_access'));
      const { server, productions, audit } = buildService({
        caseAccess: { assertRole },
      });

      const result = await callTool(server, 'create_production', {
        caseId: CASE_ID,
        name: 'P',
        type: 'report',
        data: {},
      });

      expect(result.isError).toBe(true);
      expect(result.content[0].text).toContain('cross_org_access');
      expect(productions.create).not.toHaveBeenCalled();

      expect(audit.log).toHaveBeenCalledTimes(1);
      const params = (audit.log as jest.Mock).mock.calls[0][0];
      expect(params).toMatchObject({
        sessionId: SESSION_ID,
        userId: USER_ID,
        organizationId: ORG_ID,
        action: 'create_production',
        targetRef: `case:${CASE_ID}`,
        status: 'error',
      });
      expect(JSON.stringify(params.detail)).toContain('cross_org_access');
    });
  });

  // -------------------------------------------------------------------------
  // update_production
  // -------------------------------------------------------------------------

  describe('update_production', () => {
    it('calls productionsService.update and audits ok with attribution', async () => {
      const update = jest
        .fn()
        .mockResolvedValue({ id: PROD_ID, name: 'P2' });
      const { server, productions, audit } = buildService({
        productions: { update },
      });

      const ops = [{ op: 'chart_set_height', height: 400 }];
      const result = await callTool(server, 'update_production', {
        productionId: PROD_ID,
        name: 'P2',
        ops,
      });

      expect(update).toHaveBeenCalledTimes(1);
      const [prodIdArg, dtoArg, principalArg] = update.mock.calls[0];
      expect(prodIdArg).toBe(PROD_ID);
      expect(dtoArg).toMatchObject({ name: 'P2', ops });
      expect(principalArg).toBe(AUTH.principal);

      expect(result.isError).toBeUndefined();

      expect(audit.log).toHaveBeenCalledTimes(1);
      const params = (audit.log as jest.Mock).mock.calls[0][0];
      expect(params).toMatchObject({
        sessionId: SESSION_ID,
        userId: USER_ID,
        organizationId: ORG_ID,
        action: 'update_production',
        targetRef: `production:${PROD_ID}`,
        status: 'ok',
      });
    });

    it('audits status=error when the service rejects', async () => {
      const update = jest
        .fn()
        .mockRejectedValue(new ForbiddenException(`Requires role 'editor' or higher`));
      const { server, audit } = buildService({
        productions: { update },
      });

      const result = await callTool(server, 'update_production', {
        productionId: PROD_ID,
        name: 'P2',
      });

      expect(result.isError).toBe(true);

      expect(audit.log).toHaveBeenCalledTimes(1);
      const params = (audit.log as jest.Mock).mock.calls[0][0];
      expect(params).toMatchObject({
        sessionId: SESSION_ID,
        userId: USER_ID,
        organizationId: ORG_ID,
        action: 'update_production',
        targetRef: `production:${PROD_ID}`,
        status: 'error',
      });
    });
  });
});
