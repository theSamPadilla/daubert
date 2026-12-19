import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { CaseAccessService } from '../../auth/case-access.service';
import { InvestigationsService } from '../../investigations/investigations.service';
import { ProductionsService } from '../../productions/productions.service';
import type { ChronologyData } from '../../productions/chronology-schema';
import { ExportService } from '../../export/export.service';
import { renderTable, renderTableCsv } from '../../export/templates/table';
import type { TableData } from '../../productions/table-data';
import { renderChronology, renderChronologyCsv } from '../../export/templates/chronology';
import { AddressClassificationsService, classificationKey, ChainAddressPair } from '../../address-classifications/address-classifications.service';
import { LabeledEntitiesService } from '../../labeled-entities/labeled-entities.service';
import type { AuthSuccess } from '../mcp-auth.helper';
import { errorResult } from './tool-utils';

const MIME = { pdf: 'application/pdf', png: 'image/png', csv: 'text/csv' } as const;
const orientation = z.enum(['landscape', 'portrait']).optional();
const annotations = { readOnlyHint: true, openWorldHint: false, destructiveHint: false };

// Keep binary data out of textResult (which truncates at 8 KB), logs, and public storage.
function fileResult(id: string, name: string, format: keyof typeof MIME, file: Buffer): CallToolResult {
  if (!file.length || file.length > 5 * 1024 * 1024) {
    throw new BadRequestException('Export empty or over 5 MB. Try a smaller selection or another format.');
  }
  const stem = name.toLowerCase().replace(/[^a-z0-9_-]+/g, '_').slice(0, 120).replace(/^_+|_+$/g, '');
  const filename = (stem || 'export') + '.' + format;
  const mimeType = MIME[format];
  const data = file.toString('base64');
  return { content: [
    { type: 'text', text: JSON.stringify({ filename, mimeType, bytes: file.length }) },
    format === 'png' ? { type: 'image', mimeType, data } : {
      type: 'resource',
      resource: { uri: 'daubert://exports/' + id + '/' + filename, mimeType, blob: data },
    },
  ] };
}

@Injectable()
export class ExportToolsService {
  constructor(
    private readonly access: CaseAccessService,
    private readonly investigations: InvestigationsService,
    private readonly productions: ProductionsService,
    private readonly renderer: ExportService,
    private readonly classifications: AddressClassificationsService,
    private readonly entities: LabeledEntitiesService,
  ) {}

  registerAll(server: McpServer, { principal }: AuthSuccess): void {
    server.registerTool('export_graph', {
      description: 'Export the saved visible graph from an investigation. Dates use UTC. Returns file metadata and a PNG image or embedded PDF, up to 5 MB. Defaults to dark PNG, landscape for PDF. Requires case viewer access.',
      annotations,
      inputSchema: {
        caseId: z.string().uuid(), investigationId: z.string().uuid(),
        format: z.enum(['png', 'pdf']).optional(), theme: z.enum(['light', 'dark']).optional(), orientation,
      },
    }, async ({ caseId, investigationId, format = 'png', theme = 'dark', orientation }) => {
      try {
        await this.access.assertRole(principal, caseId, 'viewer');
        const inv = await this.investigations.findOne(investigationId, principal);
        if (inv.caseId !== caseId) throw new NotFoundException('Investigation not found');
        const traces = inv.traces.filter(t => t.visible);
        const pairs: ChainAddressPair[] = [];
        let count = 0;
        for (const { data } of traces) {
          const nodes = Array.isArray(data.nodes) ? data.nodes : [];
          count += nodes.length + (Array.isArray(data.edges) ? data.edges.length : 0);
          if (count > 5000) throw new BadRequestException('Graph exceeds 5,000 visible nodes and edges.');
          for (const n of nodes) {
            if (n?.address && n.chain && n.chain !== 'fiat' && n.kind !== 'txJunction') {
              pairs.push({ chain: n.chain, address: n.address });
            }
          }
        }
        if (!count) throw new BadRequestException('No visible graph to export.');
        const [types, names] = await Promise.all([
          this.classifications.lookupMany(pairs),
          this.entities.lookupByAddresses(pairs.map(p => p.address)),
        ]);
        const addresses = pairs.map(({ chain, address }) => {
          const row = types.get(classificationKey(chain, address));
          return { chain, address, name: names.get(address.toLowerCase())?.at(-1)?.name,
            addressType: row?.addressType, tokenStandard: row?.tokenStandard };
        });
        const png = await this.renderer.graphPng({ id: inv.id, name: inv.name, traces }, theme, addresses);
        const file = format === 'pdf'
          ? await this.renderer.pngToPdf(png, { landscape: orientation !== 'portrait' })
          : Buffer.from(png.slice('data:image/png;base64,'.length), 'base64');
        return fileResult(inv.id, inv.name, format, file);
      } catch (e) {
        return errorResult(e);
      }
    });

    for (const kind of ['chronology', 'table'] as const) {
      server.registerTool('export_' + kind, {
        description: 'Export a saved ' + kind + ' as PDF (default, portrait), PNG or CSV. Returns file metadata and an embedded file or image up to 5 MB. Requires case viewer access.',
        annotations,
        inputSchema: {
          caseId: z.string().uuid(), productionId: z.string().uuid(),
          format: z.enum(['pdf', 'png', 'csv']).optional(), orientation,
        },
      }, async ({ caseId, productionId, format = 'pdf', orientation }) => {
        try {
          await this.access.assertRole(principal, caseId, 'viewer');
          const item = await this.productions.findOne(productionId, principal);
          if (item.caseId !== caseId) throw new NotFoundException('Production not found');
          if (item.type !== kind) throw new BadRequestException('Select a ' + kind + ' production.');
          if (format === 'csv') {
            const csv = kind === 'table' ? renderTableCsv(item.data as TableData)
              : renderChronologyCsv(item.data as unknown as ChronologyData);
            return fileResult(item.id, item.name, format, Buffer.from(csv));
          }
          const html = kind === 'table' ? renderTable(item.name, item.data as TableData, { fontFamily: 'helvetica' })
            : renderChronology(item.name, item.data as unknown as ChronologyData, { fontFamily: 'helvetica' });
          const file = format === 'png'
            ? await this.renderer.htmlToPng(html, { width: 1200 })
            : await this.renderer.htmlToPdf(html, { landscape: orientation === 'landscape' });
          return fileResult(item.id, item.name, format, file);
        } catch (e) {
          return errorResult(e);
        }
      });
    }
  }
}
