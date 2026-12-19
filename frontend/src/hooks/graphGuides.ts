import type { Core, EventObject, NodeSingular, Position } from 'cytoscape';

type Point = Position;
type Segment = [Point, Point];
type Peer = Point & { size: number };
type Targets = { peers: Peer[]; segments: Segment[] };

const range = (zoom: number) => Math.min(12, 5 / zoom);
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

export function alignNode(raw: Point, targets: Targets, zoom: number) {
  const tolerance = range(zoom);
  const point = { ...raw };
  const guides: Segment[] = [];
  for (const axis of ['x', 'y'] as const) {
    let best: Point | undefined;
    let gap = tolerance;
    for (const peer of targets.peers) {
      const delta = Math.abs(raw[axis] - peer[axis]);
      if (delta < gap || (delta === gap && (!best || distance(peer, raw) < distance(best, raw)))) {
        best = peer;
        gap = delta;
      }
    }
    if (best) {
      point[axis] = best[axis];
      guides.push([best, point]);
    }
  }
  // When no row or column lines up, project onto the parallel or perpendicular
  // through the shared endpoint of two transactions, even on a rotated branch.
  if (!guides.length) {
    let gap = tolerance;
    for (const [pivot, other] of targets.segments) {
      const length = distance(pivot, other);
      if (!length || distance(raw, pivot) < 3 * tolerance) continue;
      const dx = (other.x - pivot.x) / length;
      const dy = (other.y - pivot.y) / length;
      for (const [nx, ny] of [[dx, dy], [-dy, dx]]) {
        const offset = (raw.x - pivot.x) * nx + (raw.y - pivot.y) * ny;
        if (Math.abs(offset) > gap) continue;
        gap = Math.abs(offset);
        point.x = raw.x - nx * offset;
        point.y = raw.y - ny * offset;
        guides.splice(0, guides.length, [other, pivot], [pivot, point]);
      }
    }
  }
  return { point, guides };
}

export function matchSize(size: number, peers: Peer[], center: Point, zoom: number) {
  let match: Peer | undefined;
  let gap = range(zoom);
  for (const peer of peers) {
    if (peer.size < 20 || peer.size > 300) continue;
    const delta = Math.abs(size - peer.size);
    if (delta < gap || (delta === gap && (!match || distance(peer, center) < distance(match, center)))) {
      match = peer;
      gap = delta;
    }
  }
  return match;
}

// Snapshot visible targets on the first move. A trace or expanded
// group owns its children, so it must never be snapped as a set of leaves.
function targetsFor(cy: Core, node: NodeSingular, resizing = false): Targets {
  const peers: Peer[] = [];
  const segments: Segment[] = [];
  const extent = cy.extent();
  const visible = new Set<string>();
  cy.nodes().forEach(peer => {
    if (peer.id() === node.id() || peer.isParent() || peer.data('collapsed') != null || !peer.visible()) return;
    const { x, y } = peer.position();
    if (x < extent.x1 || x > extent.x2 || y < extent.y1 || y > extent.y2) return;
    peers.push({ x, y, size: peer.width() });
    visible.add(peer.id());
  });
  if (resizing) return { peers, segments };
  node.neighborhood('node').forEach(pivot => {
    if (!visible.has(pivot.id())) return;
    pivot.neighborhood('node').forEach(other => {
      if (visible.has(other.id())) segments.push([{ ...pivot.position() }, { ...other.position() }]);
    });
  });
  return { peers, segments };
}

export function bindGraphGuides(cy: Core, overlay: HTMLElement) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:5';
  svg.setAttribute('stroke', '#67e8f9');
  svg.setAttribute('stroke-dasharray', '4 4');
  svg.setAttribute('opacity', '0.78');
  overlay.appendChild(svg);

  function show(segments: Segment[]) {
    svg.replaceChildren();
    const zoom = cy.zoom();
    const pan = cy.pan();
    for (const [a, b] of segments) {
      const line = document.createElementNS(ns, 'line');
      line.setAttribute('x1', String(a.x * zoom + pan.x));
      line.setAttribute('x2', String(b.x * zoom + pan.x));
      line.setAttribute('y1', String(a.y * zoom + pan.y));
      line.setAttribute('y2', String(b.y * zoom + pan.y));
      svg.appendChild(line);
    }
  }

  let drag: { id: string; offset: Point; targets?: Targets } | undefined;
  const clear = () => { drag = undefined; svg.replaceChildren(); };
  const grab = (event: EventObject) => {
    clear();
    const node: NodeSingular = event.target;
    if (node.isParent() || node.data('collapsed') != null) return;
    const { x, y } = node.position();
    drag = {
      id: node.id(),
      offset: { x: x - event.position.x, y: y - event.position.y },
    };
  };
  const move = (event: EventObject) => {
    const node: NodeSingular = event.target;
    if (!drag || node.id() !== drag.id) return;
    // Use the cursor and initial offset, never the previous snapped position.
    const raw = { x: event.position.x + drag.offset.x, y: event.position.y + drag.offset.y };
    drag.targets ??= targetsFor(cy, node);
    const result = event.originalEvent?.altKey
      ? { point: raw, guides: [] } : alignNode(raw, drag.targets, cy.zoom());
    node.position(result.point);
    show(result.guides);
  };
  cy.on('grabon', 'node', grab);
  cy.on('drag', 'node', move);
  cy.on('freeon', 'node', clear);
  window.addEventListener('blur', clear);
  return {
    startResize(node: NodeSingular) {
      const { peers } = targetsFor(cy, node, true);
      return (size: number, bypass: boolean) => {
        const center = node.position();
        const match = bypass ? undefined : matchSize(size, peers, center, cy.zoom());
        if (!match) { show([]); return size; }
        const half = match.size / 2;
        const lines: Segment[] = [];
        for (const { x, y } of [center, match]) {
          for (const side of [-half, half]) {
            lines.push([{ x: x - half, y: y + side }, { x: x + half, y: y + side }]);
          }
        }
        show(lines);
        return match.size;
      };
    },
    clear,
    dispose() {
      window.removeEventListener('blur', clear);
      cy.off('grabon', 'node', grab);
      cy.off('drag', 'node', move);
      cy.off('freeon', 'node', clear);
      svg.remove();
    },
  };
}
