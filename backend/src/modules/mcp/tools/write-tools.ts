/**
 * WriteToolsService — mutation MCP tools for the BYOA MCP session.
 *
 *   - create_investigation   → InvestigationsService.create
 *   - create_trace / update_trace → TracesService.create / update
 *   - add_trace_wallet       → TracesService.addWallet
 *   - create_trace_bundle    → registerBundleTool
 *   - import_transactions    → TracesService.importTransactions
 *   - update_trace_nodes     → TracesService.updateNodes
 *   - create_production      → ProductionsService.create
 *   - update_production      → ProductionsService.update
 *
 * Pattern mirrors NavigateToolsService / ReadToolsService (Tasks 12 + 13) but
 * with the **audit obligation** that defines BYOA security criterion #4:
 *
 *   every agent mutation is audited with (session, user, org) attribution.
 *
 * Per tool:
 *   1. (Where the downstream service has NO role check, e.g.
 *      `InvestigationsService.create`) call
 *      `caseAccess.assertRole(auth.principal, caseId, 'editor')` first.
 *      assertRole IS the gate. The same mcp principal threads through to the
 *      service so any service-side `assertRole` re-runs the cross-org gate
 *      (defense in depth — never re-derive a principal mid-flight).
 *   2. Perform the write.
 *   3. `agentAudit.log({ sessionId, userId, organizationId, action, targetRef,
 *      status, detail? })` — capturing the SAME (auth.session.id,
 *      auth.principal.userId, auth.principal.organizationId) on both
 *      success AND failure paths. Audit BEFORE assertRole is irrelevant —
 *      we audit the OUTCOME, so we must run the assertion first, observe the
 *      result, then log. The failure-path test asserts an audit row is still
 *      written when the gate denies the call.
 *
 * Audit-ordering decision:
 *   - On the success path we audit AFTER `await` on the service has resolved
 *     (so the detail reflects what actually happened).
 *   - On the error path we audit BEFORE returning the `errorResult` envelope.
 *   - If the audit write itself throws, we MUST NOT mask the underlying tool
 *     outcome. We swallow the audit failure (best-effort logging) and return
 *     the tool's real result. The audit table is append-only and lossy by
 *     design — a transient DB hiccup should not turn a successful write into
 *     a 500, and it should not hide an editor-denied error from the model.
 *
 * Role assertions:
 *   - `create_investigation`: the service has no role check, so we must
 *     assertRole('editor') ourselves before calling create.
 *   - For all other tools, the
 *     respective services already call `assertRole(principal, caseId, 'editor')`
 *     internally and resolve the case from their primary key. We do NOT
 *     re-assert here — some tools take only a resource ID, and
 *     adding our own lookup would duplicate the service's resolution path
 *     for no gain. The mcp principal we pass in is what makes the gate fire.
 */

import { Injectable } from '@nestjs/common';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

import { CaseAccessService } from '../../auth/case-access.service';
import { InvestigationsService } from '../../investigations/investigations.service';
import { TracesService } from '../../traces/traces.service';
import { ProductionsService } from '../../productions/productions.service';
import { ProductionType } from '../../../database/entities/production.entity';
import { ImportTransactionItem } from '../../traces/dto/import-transactions.dto';
import { AgentAuditService } from '../agent-audit.service';
import { AuthSuccess } from '../mcp-auth.helper';
import { errorResult, textResult } from './tool-utils';
import { ON_CHAIN_CHAIN_IDS } from '../../../generated/shared/chains';
import { registerBundleTool } from './bundle-tools';

// ---------------------------------------------------------------------------
// Input schemas (zod raw shapes — see NavigateToolsService docstring for why).
//
// Note `token` on the transaction item is a SYMBOL STRING (e.g. "USDT"), not
// an object — TracesService.importTransactions writes it straight into the
// edge's `token` field. The frontend DTO `ImportTransactionItem` also types
// it as a string; matching that here keeps the mcp surface in lock-step with
// the REST surface.
// ---------------------------------------------------------------------------

// UTXO provenance (Bitcoin). This is the SECOND of four whitelist layers the
// payload must survive — zod silently strips unknown keys the same way the
// REST DTO's `whitelist: true` does, so `utxo` has to be declared here or a
// model's import loses the inputs/outputs/fee evidence with no error.
//
// These three objects are `strictObject`: unknown keys INSIDE utxo are
// REJECTED rather than dropped. A model that invents `utxo.rawHex` or
// misspells `changeEvidence` should be told, not quietly obeyed — the utxo
// block is evidentiary, and a silently-dropped field there is a silently
// wrong exhibit. The surrounding item keeps zod's default strip behavior so
// the tool stays forgiving about extra top-level fields.
//
// Mirrors `traces/dto/import-transactions.dto.ts#UtxoContextDto` and
// `blockchain/types.ts#UtxoContext`.
const utxoInputSchema = z.strictObject({
  address: z.string().nullable(),
  value: z.string(),
  prevTxid: z.string(),
  prevVout: z.number(),
  scriptType: z.string().optional(),
  coinbase: z.boolean().optional(),
});

const utxoOutputSchema = z.strictObject({
  address: z.string().nullable(),
  value: z.string(),
  index: z.number(),
  scriptType: z.string().optional(),
  change: z.boolean().optional(),
  changeEvidence: z.array(z.string()).max(20).optional(),
  opReturn: z.boolean().optional(),
});

const utxoContextSchema = z.strictObject({
  inputs: z.array(utxoInputSchema).max(500),
  outputs: z.array(utxoOutputSchema).max(500),
  fee: z.string(),
  warnings: z.array(z.string()).max(20).optional(),
  confirmed: z.boolean().optional(),
  blockHeight: z.number().nullable().optional(),
  vout: z.number().optional(),
  legType: z.enum(['input', 'output']).optional(),
  legIndex: z.number().optional(),
  junction: z.boolean().optional(),
});

// Solana per-transfer provenance. Same layer, same reasoning as utxo above,
// and `strictObject` for the same reason: a model that invents a field inside
// `solana` (or misspells `transferIndex`) must be REJECTED loudly, not quietly
// obeyed — a dropped transferIndex collapses every leg of a multi-transfer
// signature onto one edge identity.
//
// Mirrors `traces/dto/import-transactions.dto.ts#SolanaContextDto` and
// `blockchain/types.ts#SolanaContext`.
const solanaContextSchema = z.strictObject({
  transferIndex: z.number(),
  feePayer: z.string(),
  kind: z.enum(['native', 'spl']),
  mint: z.string().optional(),
  decimals: z.number().optional(),
  fromTokenAccount: z.string().optional(),
  toTokenAccount: z.string().optional(),
  type: z.string().optional(),
  source: z.string().optional(),
  slot: z.number().optional(),
  spam: z.boolean().optional(),
  spamEvidence: z.array(z.string()).max(10).optional(),
});

export const importTxItemSchema = z.object({
  from: z.string(),
  to: z.string(),
  txHash: z.string(),
  chain: z.string(),
  timestamp: z.string(),
  amount: z.string(),
  token: z.string(),
  blockNumber: z.number().optional(),
  fromLabel: z.string().optional(),
  toLabel: z.string().optional(),
  utxo: utxoContextSchema.optional(),
  solana: solanaContextSchema.optional(),
  // Structured token context: when present, `amount` is in the token's
  // smallest unit (wei, satoshi, cents) and `decimals` scales it.
  tokenMeta: z
    .object({ address: z.string(), decimals: z.number().int().min(0).max(36) })
    .optional(),
});

const traceName = z.string().trim().min(1).max(200);
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const traceOptions = {
  color: color.optional(),
  visible: z.boolean().optional(),
  collapsed: z.boolean().optional(),
};
const coordinate = z.number().min(-1_000_000).max(1_000_000);
const nodeFields = {
  color: color.optional(),
  label: z.string().max(500).optional(),
  notes: z.string().max(10000).optional(),
  size: z.number().int().min(30).max(120).optional(),
  position: z.strictObject({ x: coordinate, y: coordinate }).optional(),
};
const editableFields = Object.keys(nodeFields) as Array<keyof typeof nodeFields>;

@Injectable()
export class WriteToolsService {
  constructor(
    private readonly caseAccess: CaseAccessService,
    private readonly investigationsService: InvestigationsService,
    private readonly tracesService: TracesService,
    private readonly productionsService: ProductionsService,
    private readonly agentAudit: AgentAuditService,
  ) {}

  /**
   * Best-effort audit write. A failing audit must NEVER mask the real tool
   * outcome — operators can grep server logs for the silent failure. We log
   * to stderr so a regression is visible but the tool response is honest.
   */
  private async safeAudit(params: {
    sessionId: string;
    userId: string;
    organizationId: string;
    action: string;
    targetRef: string;
    status: 'ok' | 'error';
    detail?: Record<string, unknown>;
  }): Promise<void> {
    try {
      await this.agentAudit.log(params);
    } catch (e) {
      // eslint-disable-next-line no-console
      console.error(
        `[mcp][audit] failed to persist audit row for action=${params.action} target=${params.targetRef}:`,
        e instanceof Error ? e.message : String(e),
      );
    }
  }

  /**
   * Register every write-scope tool on `server`. `auth` is captured by closure
   * so the (session, user, org) audit tuple is fixed at handler-build time —
   * a tool handler cannot substitute a different principal.
   */
  registerAll(server: McpServer, auth: AuthSuccess): void {
    const { principal, session } = auth;

    const audit = (
      action: string,
      targetRef: string,
      status: 'ok' | 'error',
      detail?: Record<string, unknown>,
    ) =>
      this.safeAudit({
        sessionId: session.id,
        userId: principal.userId,
        organizationId: principal.organizationId,
        action,
        targetRef,
        status,
        detail,
      });

    // -----------------------------------------------------------------------
    // create_investigation — create an investigation under a case.
    //
    // InvestigationsService.create has NO role check, so assertRole('editor')
    // here IS the gate. assertRole also enforces the cross-org rejection that
    // protects against caseId smuggling.
    // -----------------------------------------------------------------------
    server.registerTool(
      'create_investigation',
      {
        description:
          'Create an investigation and its first trace. Use initialTraceName to name that trace, then create_trace for additional layers. Requires editor access.',
        inputSchema: {
          caseId: z.string().uuid(),
          name: z.string(),
          notes: z.string().optional(),
          initialTraceName: traceName.optional(),
        },
      },
      async ({ caseId, name, notes, initialTraceName }) => {
        const targetRef = `case:${caseId}`;
        try {
          await this.caseAccess.assertRole(principal, caseId, 'editor');
          const dto = { name, ...(notes !== undefined && { notes }), ...(initialTraceName && { initialTraceName }) };
          const created = await this.investigationsService.create(caseId, dto);
          await audit('create_investigation', targetRef, 'ok', {
            investigationId: (created as { id: string }).id,
          });
          return textResult(created);
        } catch (e) {
          const message = e instanceof Error ? e.message : String(e);
          await audit('create_investigation', targetRef, 'error', { message });
          return errorResult(e);
        }
      },
    );

    // Never accept a caller-supplied graph blob. These tools edit layer
    // metadata or append one wallet while preserving the rest of the trace.
    server.registerTool(
      'create_trace',
      {
        description: 'Create an empty trace (graph layer) in an existing investigation. Defaults to visible, expanded and the next palette color. Use #RRGGBB for color. Requires editor access.',
        inputSchema: { investigationId: z.string().uuid(), name: traceName, ...traceOptions },
      },
      async ({ investigationId, name, color, visible, collapsed }) => {
        const target = `investigation:${investigationId}`;
        try {
          const layer = await this.tracesService.create(investigationId, {
            name, color, visible, collapsed, data: { nodes: [], edges: [] },
          }, principal);
          await audit('create_trace', target, 'ok', { traceId: layer.id });
          return textResult({ traceId: layer.id, investigationId, name: layer.name,
            color: layer.color, visible: layer.visible, collapsed: layer.collapsed });
        } catch (e) {
          await audit('create_trace', target, 'error', { message: e instanceof Error ? e.message : String(e) });
          return errorResult(e);
        }
      },
    );

    server.registerTool(
      'update_trace',
      {
        description: 'Rename, show, hide, collapse, expand or recolor (#RRGGBB) an existing trace. Supply at least one change. Omitted settings and graph contents are preserved. Requires editor access.',
        inputSchema: { traceId: z.string().uuid(), name: traceName.optional(), ...traceOptions },
      },
      async ({ traceId, name, color, visible, collapsed }) => {
        const target = `trace:${traceId}`;
        try {
          const changes = { name, color, visible, collapsed };
          const fields = Object.entries(changes).filter(([, value]) => value !== undefined).map(([key]) => key);
          if (!fields.length) throw new Error('Supply name, color, visible or collapsed');
          const layer = await this.tracesService.update(traceId, changes, principal);
          await audit('update_trace', target, 'ok', { fields });
          return textResult({ traceId, investigationId: layer.investigationId, name: layer.name,
            color: layer.color, visible: layer.visible, collapsed: layer.collapsed });
        } catch (e) {
          await audit('update_trace', target, 'error', { message: e instanceof Error ? e.message : String(e) });
          return errorResult(e);
        }
      },
    );

    server.registerTool(
      'add_trace_wallet',
      {
        description: 'Add one wallet to a trace without creating a transaction. Optional fields include color (#RRGGBB), size (30–120) and graph position {x, y}. An existing wallet in this trace is returned unchanged. Requires editor access.',
        inputSchema: {
          traceId: z.string().uuid(),
          chain: z.enum(ON_CHAIN_CHAIN_IDS),
          address: z.string().trim().min(1).max(100),
          ...nodeFields,
        },
      },
      async ({ traceId, ...wallet }) => {
        const target = `trace:${traceId}`;
        try {
          const result = await this.tracesService.addWallet(traceId, wallet, principal);
          await audit('add_trace_wallet', target, 'ok', result);
          return textResult({ traceId, ...result });
        } catch (e) {
          await audit('add_trace_wallet', target, 'error', { message: e instanceof Error ? e.message : String(e) });
          return errorResult(e);
        }
      },
    );

    registerBundleTool(server, this.tracesService, principal, audit);

    // -----------------------------------------------------------------------
    // import_transactions — add parsed transactions to a trace.
    //
    // TracesService.importTransactions resolves the trace's case and asserts
    // editor internally — we pass the mcp principal straight through so its
    // assertRole branch re-validates the cross-org gate.
    // -----------------------------------------------------------------------
    server.registerTool(
      'import_transactions',
      {
        description:
          'Import parsed transactions into a trace. Auto-creates nodes for unknown addresses, deduplicates by (txHash, from, to). Requires editor access on the trace\'s case.',
        inputSchema: {
          traceId: z.string().uuid(),
          transactions: z.array(importTxItemSchema),
        },
      },
      async ({ traceId, transactions }) => {
        const targetRef = `trace:${traceId}`;
        try {
          // Map zod-parsed plain objects to the class-validator DTO shape
          // TracesService expects. `token` is a string symbol — copied through.
          const items: ImportTransactionItem[] = transactions.map((t) => {
            const item = new ImportTransactionItem();
            item.from = t.from;
            item.to = t.to;
            item.txHash = t.txHash;
            item.chain = t.chain;
            item.timestamp = t.timestamp;
            item.amount = t.amount;
            item.token = t.token;
            if (t.blockNumber !== undefined) item.blockNumber = t.blockNumber;
            if (t.fromLabel !== undefined) item.fromLabel = t.fromLabel;
            if (t.toLabel !== undefined) item.toLabel = t.toLabel;
            // UTXO / Solana provenance rides through untouched — zod already
            // validated the shape, and the DTO class is a plain data holder.
            if (t.utxo !== undefined) item.utxo = t.utxo;
            if (t.solana !== undefined) item.solana = t.solana;
            if (t.tokenMeta !== undefined) item.tokenMeta = t.tokenMeta;
            return item;
          });

          const result = await this.tracesService.importTransactions(
            traceId,
            { transactions: items },
            principal,
          );
          await audit('import_transactions', targetRef, 'ok', {
            added: (result as { added: unknown }).added,
          });
          return textResult(result);
        } catch (e) {
          const message = e instanceof Error ? e.message : String(e);
          await audit('import_transactions', targetRef, 'error', { message });
          return errorResult(e);
        }
      },
    );

    server.registerTool(
      'update_trace_nodes',
      {
        description: 'Edit labels, notes, colors (#RRGGBB), sizes (30–120) or positions {x, y} on 1–100 distinct existing nodes in one trace. Supply node IDs from get_investigation. Omitted fields are preserved. Notes replace existing text. Requires editor access.',
        inputSchema: {
          traceId: z.string().uuid(),
          updates: z.array(z.strictObject({
            nodeId: z.string().min(1).max(200),
            ...nodeFields,
          }).refine(
            (item) => editableFields.some((field) => item[field] !== undefined),
            'Each update must change at least one field',
          )).min(1).max(100).refine(
            (items) => new Set(items.map((item) => item.nodeId)).size === items.length,
            'nodeIds must be unique',
          ),
        },
      },
      async ({ traceId, updates }) => {
        const targetRef = `trace:${traceId}`;
        try {
          const result = await this.tracesService.updateNodes(traceId, updates, principal);
          const fields = editableFields.filter(
            (field) => updates.some((item) => item[field] !== undefined),
          );
          const detail = { nodeIds: result.nodeIds, count: result.count, fields };
          await audit('update_trace_nodes', targetRef, 'ok', detail);
          return textResult(detail);
        } catch (e) {
          const message = e instanceof Error ? e.message : String(e);
          await audit('update_trace_nodes', targetRef, 'error', { message });
          return errorResult(e);
        }
      },
    );

    // -----------------------------------------------------------------------
    // create_production — create a production under a case.
    //
    // ProductionsService.create asserts editor internally — but we ALSO call
    // assertRole up-front to give the audit row a clean, uniform shape on the
    // denial path: when access fails we want the audit row to read
    // `status='error'` with the role-violation message, NOT a confusing
    // service-side trace. Engineering choice: pay one extra DB round-trip on
    // the happy path for a much clearer audit trail.
    // -----------------------------------------------------------------------
    server.registerTool(
      'create_production',
      {
        description:
          'Create a new production (report, table, chart, chronology, declaration, or redline) under a case. Requires editor access. For Sankey charts pass { chartType: "sankey", title, unit, flows: [{ from, to, amount }] } with balanced intermediate nodes. For tables pass { columns: string[], rows: (string | { label: string, url: string })[][], note?: string, emphasizeLastColumn?: boolean }. For declarations pass `data: { formatId, caption?, declarantName?, declarantDateOfBirth?, declarantAddress? }` — `formatId` is one of `ca-declaration`, `ny-affirmation`, `federal-1746`, `tx-declaration`, `fl-declaration`; the server seeds the section skeleton and renders the jurisdiction\'s oath, caption chrome, and numbering automatically. `tx-declaration` additionally requires `declarantDateOfBirth` and `declarantAddress`. Build declaration content afterwards with `update_production` declaration ops — read the `declarations` skill first. For redlines pass `data: { sourceFileId }` — a data-room file id for the draft to review (.docx preferred, .pdf fallback); the server snapshots its text into an immutable baseText. Read the `redlining` prompt first.',
        inputSchema: {
          caseId: z.string().uuid(),
          name: z.string(),
          type: z.nativeEnum(ProductionType),
          data: z.record(z.string(), z.unknown()),
        },
      },
      async ({ caseId, name, type, data }) => {
        const targetRef = `case:${caseId}`;
        try {
          await this.caseAccess.assertRole(principal, caseId, 'editor');
          const dto = {
            name,
            type,
            data: data as Record<string, unknown>,
          };
          const created = await this.productionsService.create(
            caseId,
            dto,
            principal,
          );
          await audit('create_production', targetRef, 'ok', {
            productionId: (created as { id: string }).id,
            type,
          });
          return textResult(created);
        } catch (e) {
          const message = e instanceof Error ? e.message : String(e);
          await audit('create_production', targetRef, 'error', { message });
          return errorResult(e);
        }
      },
    );

    // -----------------------------------------------------------------------
    // update_production — patch a production (name, full data, or atomic ops).
    //
    // ProductionsService.update asserts editor internally and enforces the
    // `data` / `ops` mutual-exclusion contract. We accept either (or just
    // `name`) and forward.
    // -----------------------------------------------------------------------
    server.registerTool(
      'update_production',
      {
        description:
          'Update a production: rename, replace its `data` payload, or apply atomic `ops`. `data` and `ops` are mutually exclusive. Requires editor access. Table (table_set_cell, table_append, report_to_table), chronology and chart ops are documented in the `productions` skill; declaration ops (declaration_set_caption, declaration_add_section, declaration_add_paragraph, declaration_add_exhibit, …) in the `declarations` skill; redline productions support redline_* ops (add_edit/update_edit/remove_edit + add/update/remove_comment) with anchors quoted verbatim, at least 8 characters, within one paragraph — full shapes in the `redlining` skill. Read the relevant skill before applying ops.',
        inputSchema: {
          productionId: z.string().uuid(),
          name: z.string().optional(),
          data: z.record(z.string(), z.unknown()).optional(),
          ops: z.array(z.record(z.string(), z.unknown())).optional(),
        },
      },
      async ({ productionId, name, data, ops }) => {
        const targetRef = `production:${productionId}`;
        try {
          const dto: {
            name?: string;
            data?: Record<string, unknown>;
            ops?: Record<string, unknown>[];
          } = {};
          if (name !== undefined) dto.name = name;
          if (data !== undefined) dto.data = data as Record<string, unknown>;
          if (ops !== undefined) dto.ops = ops as Record<string, unknown>[];

          const updated = await this.productionsService.update(
            productionId,
            dto,
            principal,
          );
          await audit('update_production', targetRef, 'ok', {
            fields: Object.keys(dto),
          });
          return textResult(updated);
        } catch (e) {
          const message = e instanceof Error ? e.message : String(e);
          await audit('update_production', targetRef, 'error', { message });
          return errorResult(e);
        }
      },
    );
  }
}
