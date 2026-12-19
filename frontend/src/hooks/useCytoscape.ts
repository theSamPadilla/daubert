import { useEffect, useRef, useCallback, useState } from 'react';
import cytoscape, { Core } from 'cytoscape';
import { Investigation, TraceLabel, LabelAnchor } from '../types/investigation';
import { apiClient } from '@/lib/api-client';
import { CYTOSCAPE_STYLE } from './cytoscapeStyle';
import { useCytoscapeOverlays } from './useCytoscapeOverlays';
import { bindCytoscapeEvents } from './cytoscapeEvents';
import { syncCytoscape, type EntityNameLookup } from './cytoscapeSync';
import type { ExportTheme } from '@/lib/exportTheme';
import { renderGraphPng } from '@/lib/renderGraphPng';
export { composeExport } from '@/lib/renderGraphPng';

export type FocusItem =
  | { type: 'wallet'; id: string; traceId: string }
  | { type: 'txJunction'; id: string; traceId: string }
  | { type: 'group'; id: string; traceId: string }
  | { type: 'trace'; id: string }
  | { type: 'transaction'; id: string; traceId: string }
  | { type: 'edgeBundle'; id: string; traceId: string }
  | { type: 'aggregatedEdge'; id: string; traceId: string; edgeIds: string[] }
  | null;

export type SelectionPayload = {
  nodeIds: { id: string; traceId: string }[];
  edgeIds: string[];
  focusItem: FocusItem;
};

export interface CytoscapeCallbacks {
  onSelectionChange?: (payload: SelectionPayload) => void;
  onNodeDrag?: (nodeId: string, position: { x: number; y: number }) => void;
  onGroupDrag?: (groupId: string, newPos: { x: number; y: number }) => void;
  onResizeNode?: (nodeId: string, traceId: string, size: number) => void;
  onContextMenu?: (event: {
    type: 'node' | 'edge' | 'background';
    id?: string;
    x: number;
    y: number;
    /** Model-space coordinates — only present on background context menu events. */
    modelPosition?: { x: number; y: number };
  }) => void;
  /** Fired when the user taps the empty canvas background (not a node or edge). */
  onBackgroundTap?: () => void;
}

/** Label-related controls threaded from GraphCanvas down to useCytoscapeOverlays. */
export interface LabelControls {
  labels: { traceId: string; label: TraceLabel }[];
  onLabelMove: (traceId: string, labelId: string, anchor: LabelAnchor) => void;
  onLabelEdit: (traceId: string, labelId: string) => void;
  onLabelSelect: (labelId: string | null) => void;
  selectedLabelId: string | null;
  /** Fired when the user right-clicks a label overlay div. */
  onLabelContextMenu?: (traceId: string, labelId: string, x: number, y: number) => void;
}

export function useCytoscape(
  investigation: Investigation | null,
  selectedNodeIds: { id: string; traceId: string }[],
  selectedEdgeIds: string[],
  callbacks: CytoscapeCallbacks = {},
  labelControls?: LabelControls,
  /** Resolves the shared on-chain classification for a wallet node's shape/badge. See useAddressClassifications. */
  lookupClassification?: (chain: string, address: string) => { addressType?: string; tokenStandard?: string | null } | undefined,
  /** Names unlabeled wallet nodes from the labeled-entity registry. Like lookupClassification, its identity must change when the registry loads. */
  lookupEntityName?: EntityNameLookup,
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const cyRef = useRef<Core | null>(null);
  // State mirror of cyRef so child hooks (e.g. useCytoscapeOverlays) re-run
  // once Cytoscape is initialized. Refs alone don't trigger re-evaluation.
  const [cy, setCy] = useState<Core | null>(null);
  const callbacksRef = useRef(callbacks);
  const investigationRef = useRef(investigation);
  const selectedNodeIdsRef = useRef(selectedNodeIds);
  const selectedEdgeIdsRef = useRef(selectedEdgeIds);

  // Keep refs updated
  callbacksRef.current = callbacks;
  investigationRef.current = investigation;
  selectedNodeIdsRef.current = selectedNodeIds;
  selectedEdgeIdsRef.current = selectedEdgeIds;

  // Init effect — runs once
  useEffect(() => {
    if (!containerRef.current) return;

    const cy = cytoscape({
      container: containerRef.current,
      style: CYTOSCAPE_STYLE,
      layout: { name: 'preset' },
      minZoom: 0.15,
      maxZoom: 3,
      wheelSensitivity: 0.3,
    });

    cyRef.current = cy;
    setCy(cy);

    const unbind = bindCytoscapeEvents(cy, {
      getSelection: () => ({
        nodeIds: selectedNodeIdsRef.current,
        edgeIds: selectedEdgeIdsRef.current,
      }),
      getCallbacks: () => callbacksRef.current,
      getContainerRect: () => containerRef.current!.getBoundingClientRect(),
    });

    return () => {
      unbind();
      cy.destroy();
      cyRef.current = null;
      setCy(null);
    };
  }, []); // Only init once

  // Stable wrapper so the overlays effect doesn't tear down every render when
  // the parent's callbacks object changes identity.
  const onResizeNode = useCallback((nodeId: string, traceId: string, size: number) => {
    callbacksRef.current.onResizeNode?.(nodeId, traceId, size);
  }, []);

  // Stable unselectAll passed into useCytoscapeOverlays so label clicks can clear Cytoscape
  // selection. Uses the same ref-delegation pattern as onResizeNode — stable identity regardless
  // of callbacks object churn, and avoids a temporal dependency since unselectAll is declared
  // later in the function body.
  const unselectAllForOverlays = useCallback(() => {
    callbacksRef.current.onSelectionChange?.({ nodeIds: [], edgeIds: [], focusItem: null });
  }, []);

  useCytoscapeOverlays(
    cy,
    containerRef.current,
    onResizeNode,
    labelControls?.labels,
    labelControls?.onLabelMove,
    labelControls?.onLabelEdit,
    labelControls?.onLabelSelect,
    labelControls?.selectedLabelId,
    unselectAllForOverlays,
    labelControls?.onLabelContextMenu,
  );
  // Selection paint: React state is the source of truth for cy-sel.
  // Reads from refs so the function identity is stable; effect deps below
  // drive when it actually runs.
  const paintSelection = useCallback(() => {
    const cy = cyRef.current;
    if (!cy) return;
    cy.elements('.cy-sel').removeClass('cy-sel');
    selectedNodeIdsRef.current.forEach(({ id }) => {
      const n = cy.getElementById(id);
      if (n.length) n.addClass('cy-sel');
    });
    selectedEdgeIdsRef.current.forEach((id) => {
      const e = cy.getElementById(id);
      if (e.length) e.addClass('cy-sel');
    });
  }, []);

  // Sync effect — diffs investigation data into Cytoscape.
  // `lookupClassification`'s identity changes whenever new address
  // classifications land (see useAddressClassifications) — it MUST stay in
  // this dependency list so the effect below re-runs and repaints nodes once
  // classifications arrive. Without it, the graph would never fill in: nodes
  // would keep whatever shape/badge they had at the first sync forever.
  const syncToCytoscape = useCallback(() => {
    const cy = cyRef.current;
    if (!cy) return;
    syncCytoscape(cy, investigation, lookupClassification, lookupEntityName);
    paintSelection();
  }, [investigation, paintSelection, lookupClassification, lookupEntityName]);

  useEffect(() => {
    syncToCytoscape();
  }, [syncToCytoscape]);

  useEffect(() => {
    paintSelection();
  }, [selectedNodeIds, selectedEdgeIds, paintSelection]);

  // Fit on first load
  const hasInitialFit = useRef(false);
  useEffect(() => {
    const cy = cyRef.current;
    if (cy && investigation && !hasInitialFit.current) {
      // Small delay to let elements render
      const timer = setTimeout(() => {
        if (!cy.destroyed() && cy.elements().length > 0) {
          cy.fit(undefined, 50);
          hasInitialFit.current = true;
        }
      }, 100);
      return () => clearTimeout(timer);
    }
  }, [investigation]);

  const unselectAll = useCallback(() => {
    callbacksRef.current.onSelectionChange?.({ nodeIds: [], edgeIds: [], focusItem: null });
  }, []);

  const exportPngDataUrl = useCallback(async (theme: ExportTheme = 'dark'): Promise<string> => {
    const cy = cyRef.current;
    if (!cy) throw new Error('Cytoscape not initialized');
    return renderGraphPng(cy, investigationRef.current, theme);
  }, []);

  const exportImage = useCallback(
    async (
      format: 'png' | 'pdf',
      filename = 'graph',
      theme: ExportTheme = 'dark',
      orientation?: 'portrait' | 'landscape',
    ) => {
      const dataUrl = await exportPngDataUrl(theme);

      if (format === 'png') {
        const a = document.createElement('a');
        a.href = dataUrl;
        a.download = `${filename}.png`;
        a.click();
      } else {
        await apiClient.exportGraph(filename, filename, dataUrl, { orientation });
      }
    },
    [exportPngDataUrl],
  );

  const setEdgeArc = useCallback((edgeId: string, delta: number | null) => {
    const cy = cyRef.current;
    if (!cy) return;
    const edge = cy.getElementById(edgeId);
    if (!edge || edge.length === 0) return;
    if (delta === null) {
      // Reset: remove arc, fall back to auto bezier fanning
      edge.removeData('arcOffset');
      edge.removeData('hasArc');
    } else {
      const next = ((edge.data('arcOffset') as number) || 0) + delta;
      edge.data('arcOffset', next);
      edge.data('hasArc', true);
    }
  }, []);

  return { containerRef, cy, unselectAll, exportImage, exportPngDataUrl, setEdgeArc };
}
