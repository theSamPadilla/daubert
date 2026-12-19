// Offline entry point bundled into the API image. No app session, network,
// local storage or browser navigation is required to render saved geometry.
import cytoscape from 'cytoscape';
import { CYTOSCAPE_STYLE } from '@/hooks/cytoscapeStyle';
import { syncCytoscape } from '@/hooks/cytoscapeSync';
import { normalizeInvestigation } from '@/utils/normalizeInvestigation';
import type { ExportTheme } from './exportTheme';
import { renderGraphPng } from './renderGraphPng';

type Lookup = { chain: string; address: string; name?: string; addressType?: string; tokenStandard?: string | null };

export async function render(
  saved: Parameters<typeof normalizeInvestigation>[0],
  theme: ExportTheme,
  addresses: Lookup[],
) {
  const inv = normalizeInvestigation(saved);
  const byAddress = new Map(addresses.map(a => [a.chain + ':' + a.address, a]));
  const lookup = (chain: string, address: string) => byAddress.get(chain + ':' + address);
  const container = document.createElement('div');
  container.style.cssText = 'width:1400px;height:900px';
  document.body.appendChild(container);
  const cy = cytoscape({ container, style: CYTOSCAPE_STYLE, layout: { name: 'preset' } });
  try {
    syncCytoscape(cy, inv, (chain, address) => {
      const row = lookup(chain, address);
      return row?.addressType ? row : undefined;
    }, (chain, address) => lookup(chain, address)?.name);
    if (!cy.nodes().length) throw new Error('No visible nodes');
    await new Promise(requestAnimationFrame);
    return await renderGraphPng(cy, inv, theme, 16_000_000);
  } finally {
    cy.destroy();
    container.remove();
  }
}
