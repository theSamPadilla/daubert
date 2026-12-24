import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { TracesService } from '../../traces/traces.service';
import type { AuthSuccess } from '../mcp-auth.helper';
import { errorResult, textResult } from './tool-utils';

type Audit = (
  action: string, target: string, status: 'ok' | 'error', detail: Record<string, unknown>,
) => Promise<void>;

interface Transfer {
  id: string;
  from: string;
  to: string;
  chain: string;
  token: string | { address: string; symbol: string; decimals: number };
  tokenId?: string;
  tokenStandard?: string;
}

// Imported human-unit rows can carry just a ticker. Never merge them with
// contract-denominated rows on the strength of a matching ticker alone.
function sameAsset(a: Transfer, b: Transfer): boolean {
  if (a.chain !== b.chain || a.tokenId !== b.tokenId || a.tokenStandard !== b.tokenStandard) return false;
  if (typeof a.token === 'string' || typeof b.token === 'string') return a.token === b.token;
  return a.token.address === b.token.address && a.token.symbol === b.token.symbol
    && a.token.decimals === b.token.decimals;
}

export function registerBundleTool(
  server: McpServer, traces: TracesService, principal: AuthSuccess['principal'], audit: Audit,
) {
  const name = 'create_trace_bundle';
  server.registerTool(name, {
    description: 'Group 2–500 transfers from get_investigation into one expandable line. Use distinct edge IDs from one trace with the same source, destination, network and asset. Preserves each transfer. Requires editor access.',
    inputSchema: {
      traceId: z.string().uuid(),
      edgeIds: z.array(z.string().trim().min(1).max(256)).min(2).max(500),
      label: z.string().trim().min(1).max(200).optional(),
      color: z.string().regex(/^#[a-fA-F0-9]{6}$/).optional(),
    },
  }, async ({ traceId, edgeIds, label, color }) => {
    const target = 'trace:' + traceId;
    try {
      const trace = await traces.findOne(traceId, principal, 'editor');
      const selected = new Set(edgeIds);
      if (selected.size !== edgeIds.length) throw new Error('Provide distinct edge IDs.');
      const edges = (trace.data?.edges ?? []) as Transfer[];
      const byId = new Map(edges.map(e => [e.id, e]));
      const transfers = edgeIds.map(id => {
        const edge = byId.get(id);
        if (!edge) throw new Error('Every edge must belong to the selected trace.');
        return edge;
      });
      const first = transfers[0];
      const token = typeof first.token === 'string' ? first.token : first.token?.symbol;
      if (!token || !first.chain || !first.from || !first.to ||
        transfers.some(e => e.from !== first.from || e.to !== first.to || !sameAsset(first, e))) {
        throw new Error('Select transfers with the same endpoints, direction, network and asset.');
      }
      // The app also supports bundles stored in sibling traces.
      const siblings = await traces.findAllForInvestigation(trace.investigationId, principal);
      for (const sibling of siblings) {
        const bundles = (sibling.data?.edgeBundles ?? []) as { edgeIds: string[] }[];
        if (bundles.some(b => b.edgeIds.some(id => selected.has(id)))) {
          throw new Error('A selected transfer is already in a bundle.');
        }
      }
      const bundle = await traces.createEdgeBundle(traceId, {
        fromNodeId: first.from, toNodeId: first.to, token, edgeIds, collapsed: true,
        ...(label !== undefined && { label }), ...(color !== undefined && { color }),
      }, principal);
      const detail = { bundleId: bundle.id, count: edgeIds.length };
      await audit(name, target, 'ok', detail);
      return textResult({ traceId, ...detail });
    } catch (e) {
      await audit(name, target, 'error', { message: e instanceof Error ? e.message : String(e) });
      return errorResult(e);
    }
  });
}
