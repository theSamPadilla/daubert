import type { Core, EventObject, NodeSingular } from 'cytoscape';
import type { CytoscapeCallbacks, FocusItem } from './useCytoscape';

export interface SelectionSnapshot {
  nodeIds: { id: string; traceId: string }[];
  edgeIds: string[];
}

export interface CytoscapeEventGetters {
  getSelection: () => SelectionSnapshot;
  getCallbacks: () => CytoscapeCallbacks;
  getContainerRect: () => DOMRect;
}

export function bindCytoscapeEvents(cy: Core, getters: CytoscapeEventGetters): () => void {
  // Capture each handler so we can selectively cy.off(event, handler).
  // Do NOT call cy.removeAllListeners() — useCytoscapeOverlays registers
  // cy.on('render', ...) and we'd tear that down too.

  // React owns selection. Cytoscape builds its drag set from native selection
  // BEFORE grab/tapstart, so clearing it in a grab handler is already too late.
  const wasUnselectable = cy.autounselectify();
  cy.elements(':selected').unselect();
  cy.autounselectify(true);

  // ── Node tap ─────────────────────────────────────────────────────────
  const onTapNode = (event: EventObject) => {
    const node = event.target;
    const nodeId = node.data('id');
    const traceId = node.data('traceId') || node.data('parent');
    const isShift = !!event.originalEvent?.shiftKey;
    const isCollapsedGroup = !!node.data('isCollapsedGroup');
    const isExpandedGroup = node.isParent() && !!node.data('isGroup');
    const isTraceCompound = node.isParent() && !node.data('isGroup');

    // Build the FocusItem from Cytoscape data attributes only — page.tsx resolves data.
    const buildFocusItem = (): FocusItem => {
      if (isTraceCompound) return { type: 'trace', id: nodeId };
      if (isCollapsedGroup || isExpandedGroup) return { type: 'group', id: nodeId, traceId };
      if (node.data('kind') === 'txJunction') return { type: 'txJunction', id: nodeId, traceId };
      return { type: 'wallet', id: nodeId, traceId };
    };

    // Trace compound (not a group): always solo-focus the trace, ignore shift.
    // Trace compounds aren't selectable wallets — keep nodeIds/edgeIds empty.
    if (isTraceCompound) {
      getters.getCallbacks().onSelectionChange?.({
        nodeIds: [],
        edgeIds: [],
        focusItem: { type: 'trace', id: nodeId },
      });
      return;
    }

    const selection = getters.getSelection();

    if (isShift) {
      // Shift+click: toggle node in/out of multi-select. Multi-select clears focus panel.
      const exists = selection.nodeIds.some((n) => n.id === nodeId);
      const next = exists
        ? selection.nodeIds.filter((n) => n.id !== nodeId)
        : [...selection.nodeIds, { id: nodeId, traceId }];
      getters.getCallbacks().onSelectionChange?.({
        nodeIds: next,
        edgeIds: selection.edgeIds,
        focusItem: null,
      });
    } else {
      const isSoloSelected =
        selection.nodeIds.length === 1 &&
        selection.nodeIds[0].id === nodeId &&
        selection.edgeIds.length === 0;
      if (isSoloSelected) {
        // Click on the only-selected node deselects.
        getters.getCallbacks().onSelectionChange?.({ nodeIds: [], edgeIds: [], focusItem: null });
      } else {
        getters.getCallbacks().onSelectionChange?.({
          nodeIds: [{ id: nodeId, traceId }],
          edgeIds: [],
          focusItem: buildFocusItem(),
        });
      }
    }
  };

  // ── Edge tap ─────────────────────────────────────────────────────────
  const onTapEdge = (event: EventObject) => {
    const edge = event.target;
    const edgeId = edge.data('id');
    const isShift = !!event.originalEvent?.shiftKey;
    const traceId: string = edge.data('traceId') || '';
    const isBundle = !!edge.data('isBundleEdge');
    const isAggregated = !!edge.data('isAggregatedEdge');

    const buildFocusItem = (): FocusItem => {
      if (isBundle) return { type: 'edgeBundle', id: edgeId, traceId };
      if (isAggregated) {
        const edgeIds: string[] = edge.data('edgeIds') || [];
        return { type: 'aggregatedEdge', id: edgeId, traceId, edgeIds };
      }
      return { type: 'transaction', id: edgeId, traceId };
    };

    const selection = getters.getSelection();

    if (isShift) {
      // Shift+click: toggle edge in/out of multi-select. Multi-select clears focus panel.
      const exists = selection.edgeIds.includes(edgeId);
      const next = exists
        ? selection.edgeIds.filter((id) => id !== edgeId)
        : [...selection.edgeIds, edgeId];
      getters.getCallbacks().onSelectionChange?.({
        nodeIds: selection.nodeIds,
        edgeIds: next,
        focusItem: null,
      });
    } else {
      const isSoloSelected =
        selection.edgeIds.length === 1 &&
        selection.edgeIds[0] === edgeId &&
        selection.nodeIds.length === 0;
      if (isSoloSelected) {
        getters.getCallbacks().onSelectionChange?.({ nodeIds: [], edgeIds: [], focusItem: null });
      } else {
        getters.getCallbacks().onSelectionChange?.({
          nodeIds: [],
          edgeIds: [edgeId],
          focusItem: buildFocusItem(),
        });
      }
    }
  };

  // ── Background tap ───────────────────────────────────────────────────
  const onTapBackground = (event: EventObject) => {
    if (event.target === cy) {
      getters.getCallbacks().onSelectionChange?.({ nodeIds: [], edgeIds: [], focusItem: null });
      getters.getCallbacks().onBackgroundTap?.();
    }
  };

  // ── Box / rubber-band selection ───────────────────────────────────────
  // The renderer emits one 'box' per hit even for unselectable elements.
  // Collect those hits directly without ever arming a native group drag.
  const boxNodes = new Map<string, string>();
  const boxEdges = new Set<string>();
  let pendingFrame: number | undefined;
  const commitBox = () => {
    pendingFrame = undefined;
    const selection = getters.getSelection();
    const nodeIds = new Map(selection.nodeIds.map(n => [n.id, n.traceId]));
    boxNodes.forEach((traceId, id) => nodeIds.set(id, traceId));
    const edgeIds = new Set([...selection.edgeIds, ...boxEdges]);
    boxNodes.clear();
    boxEdges.clear();
    getters.getCallbacks().onSelectionChange?.({
      nodeIds: Array.from(nodeIds, ([id, traceId]) => ({ id, traceId })),
      edgeIds: [...edgeIds],
      focusItem: null,
    });
  };
  const onBox = (event: EventObject) => {
    const item = event.target;
    if (item.isEdge()) {
      boxEdges.add(item.id());
    } else {
      if (item.isParent() && !item.data('isGroup')) return;
      boxNodes.set(item.id(), item.data('traceId') || item.data('parent'));
    }
    if (pendingFrame === undefined) pendingFrame = requestAnimationFrame(commitBox);
  };

  // Only persist the grabbed target. A compound also emits dragfree for
  // each descendant, so use dragfreeon to avoid processing them twice.
  const saveLeaf = (node: NodeSingular) => {
    const { x, y } = node.position();
    const callbacks = getters.getCallbacks();
    if (node.data('isCollapsedGroup')) {
      callbacks.onGroupDrag?.(node.id(), { x, y });
    } else {
      callbacks.onNodeDrag?.(node.id(), { x, y });
    }
  };
  const onDragFreeNode = (event: EventObject) => {
    const node: NodeSingular = event.target;
    if (node.isParent()) {
      node.descendants().not(':parent').forEach(saveLeaf);
    } else {
      saveLeaf(node);
    }
  };

  // Context menu handlers
  const onCxtTapNode = (event: EventObject) => {
    const node = event.target;
    const renderedPos = event.renderedPosition || event.position;
    const modelPos = event.position;
    const containerRect = getters.getContainerRect();
    getters.getCallbacks().onContextMenu?.({
      type: 'node',
      id: node.data('id'),
      x: containerRect.left + renderedPos.x,
      y: containerRect.top + renderedPos.y,
      modelPosition: { x: modelPos.x, y: modelPos.y },
    });
  };

  const onCxtTapEdge = (event: EventObject) => {
    const edge = event.target;
    const renderedPos = event.renderedPosition || event.position;
    const containerRect = getters.getContainerRect();
    getters.getCallbacks().onContextMenu?.({
      type: 'edge',
      id: edge.data('id'),
      x: containerRect.left + renderedPos.x,
      y: containerRect.top + renderedPos.y,
    });
  };

  const onCxtTapBackground = (event: EventObject) => {
    if (event.target === cy) {
      const renderedPos = event.renderedPosition || event.position;
      const modelPos = event.position;
      const containerRect = getters.getContainerRect();
      getters.getCallbacks().onContextMenu?.({
        type: 'background',
        x: containerRect.left + renderedPos.x,
        y: containerRect.top + renderedPos.y,
        modelPosition: { x: modelPos.x, y: modelPos.y },
      });
    }
  };

  // Edge hover highlight
  const onEdgeMouseOver = (event: EventObject) => {
    event.target.addClass('hovered');
  };
  const onEdgeMouseOut = (event: EventObject) => {
    event.target.removeClass('hovered');
  };

  cy.on('tap', 'node', onTapNode);
  cy.on('tap', 'edge', onTapEdge);
  cy.on('tap', onTapBackground);
  cy.on('box', 'node, edge', onBox);
  cy.on('dragfreeon', 'node', onDragFreeNode);
  cy.on('cxttap', 'node', onCxtTapNode);
  cy.on('cxttap', 'edge', onCxtTapEdge);
  cy.on('cxttap', onCxtTapBackground);
  cy.on('mouseover', 'edge', onEdgeMouseOver);
  cy.on('mouseout', 'edge', onEdgeMouseOut);

  return () => {
    cy.off('tap', 'node', onTapNode);
    cy.off('tap', 'edge', onTapEdge);
    cy.off('tap', onTapBackground);
    cy.off('box', 'node, edge', onBox);
    if (pendingFrame !== undefined) cancelAnimationFrame(pendingFrame);
    cy.autounselectify(wasUnselectable);
    cy.off('dragfreeon', 'node', onDragFreeNode);
    cy.off('cxttap', 'node', onCxtTapNode);
    cy.off('cxttap', 'edge', onCxtTapEdge);
    cy.off('cxttap', onCxtTapBackground);
    cy.off('mouseover', 'edge', onEdgeMouseOver);
    cy.off('mouseout', 'edge', onEdgeMouseOut);
  };
}
