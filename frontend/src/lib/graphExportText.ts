import type { Core, Position } from 'cytoscape';
import type { ExportThemePalette } from './exportTheme';

type Rect = Position & { width: number; height: number };
type NodeLabel = Rect & { text: string; shape: string; color: string; junction: boolean };
type EdgeLabel = { text: string; date: string; mid: Position; start: Position; end: Position };

const font = (size: number, bold = true) => `${bold ? 700 : 400} ${size}px Arial, sans-serif`;

// Snapshot in model coordinates before awaiting the PNG decoder. Panning or
// editing during export must not move the text relative to the image.
export function captureGraphText(cy: Core) {
  const nodes: NodeLabel[] = [];
  const edges: EdgeLabel[] = [];
  cy.nodes().forEach(node => {
    if (node.isParent() || !node.visible()) return;
    const color = node.data('color') || '';
    // WCAG relative luminance crossover for dark ink versus white.
    const channels = /^#[a-f0-9]{6}$/i.test(color) ? color.slice(1).match(/../g) as string[] : [];
    const [r, g, b] = channels.map(c => {
      const v = parseInt(c, 16) / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    nodes.push({
      ...node.position(), width: node.width(), height: node.height(),
      text: node.data('displayLabel') ?? node.data('label') ?? '',
      shape: node.style('shape'), junction: node.data('kind') === 'txJunction',
      color: channels.length ? (0.2126 * r + 0.7152 * g + 0.0722 * b > 0.18 ? '#081322' : '#fff')
        : node.data('textColor') || '#fff',
    });
  });
  cy.edges().forEach(edge => {
    if (!edge.visible()) return;
    const text = edge.data('label') || '';
    const date = edge.data('date') || '';
    if (!text && !date) return;
    edges.push({ text, date, mid: edge.midpoint(), start: edge.sourceEndpoint(), end: edge.targetEndpoint() });
  });
  return { nodes, edges };
}

function drawNode(ctx: CanvasRenderingContext2D, node: NodeLabel) {
  if (!node.text) return;
  const text = node.junction ? node.text.replace(/ in\s*\/\s*/, ' in\n') : node.text;
  const width = node.width * (node.shape === 'diamond' ? 0.64 : 0.85);
  const height = node.height * (node.shape === 'diamond' ? 0.44 : 0.68);
  let lines: string[] = [];
  let size = Math.min(14, height);
  for (; size >= 6; size -= 0.5) {
    ctx.font = font(size);
    lines = [];
    for (const paragraph of text.split('\n')) {
      let line = '';
      for (const word of paragraph.split(/\s+/)) {
        const next = line ? line + ' ' + word : word;
        if (line && ctx.measureText(next).width > width) {
          lines.push(line);
          line = word;
        } else line = next;
      }
      lines.push(line);
    }
    if (lines.length * size * 1.08 <= height && lines.every(l => ctx.measureText(l).width <= width)) break;
  }
  if (!lines.length) lines = [text];
  size = Math.min(Math.max(size, 6), height / (lines.length * 1.08));
  ctx.font = font(size);
  ctx.fillStyle = node.color;
  lines.forEach((line, i) => ctx.fillText(line, node.x, node.y + (i - (lines.length - 1) / 2) * size * 1.08, width));
}

// Search around the true midpoint (including curved edges). Prefer moving
// along the path before offsetting a label beside a crowded fan of edges.
export function placeEdgeLabel(edge: EdgeLabel, width: number, height: number, occupied: Rect[]): Rect {
  const { mid, start, end } = edge;
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.hypot(dx, dy) || 1;
  let best = { ...mid, width, height };
  let least = Infinity;
  for (const offset of [0, 15, -15, 30, -30, 45, -45]) {
    for (const t of [0, 0.12, -0.12, 0.24, -0.24, 0.34, -0.34]) {
      const x = mid.x + dx * t + dy / length * offset;
      const y = mid.y + dy * t - dx / length * offset;
      let overlap = 0;
      for (const box of occupied) {
        const w = (width + box.width) / 2 + 4 - Math.abs(x - box.x);
        const h = (height + box.height) / 2 + 4 - Math.abs(y - box.y);
        if (w > 0 && h > 0) overlap += w * h;
      }
      if (!overlap) return { x, y, width, height };
      if (overlap < least) {
        least = overlap;
        best = { x, y, width, height };
      }
    }
  }
  return best;
}

export function drawGraphText(
  ctx: CanvasRenderingContext2D,
  graph: ReturnType<typeof captureGraphText>,
  palette: ExportThemePalette,
  bb: { x1: number; y1: number },
  scale: number,
) {
  ctx.save();
  ctx.scale(scale, scale);
  ctx.translate(-bb.x1, -bb.y1);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  const occupied: Rect[] = [...graph.nodes];
  for (const edge of graph.edges) {
    ctx.font = font(11);
    const w = ctx.measureText(edge.text).width;
    ctx.font = font(9, false);
    const width = Math.min(180, Math.max(w, ctx.measureText(edge.date).width)) + 10;
    const both = edge.text && edge.date;
    const height = both ? 28 : 17;
    const box = placeEdgeLabel(edge, width, height, occupied);
    occupied.push(box);
    const { x, y } = box;
    ctx.fillStyle = palette.edgeLabelBgColor;
    ctx.beginPath();
    ctx.roundRect(x - width / 2, y - height / 2, width, height, 4);
    ctx.fill();
    ctx.fillStyle = palette.edgeLabelColor;
    ctx.font = font(11);
    ctx.fillText(edge.text, x, both ? y - 5 : y, width - 8);
    ctx.font = font(9, false);
    ctx.globalAlpha = 0.85;
    ctx.fillText(edge.date, x, both ? y + 6 : y, width - 8);
    ctx.globalAlpha = 1;
  }
  graph.nodes.forEach(node => drawNode(ctx, node));
  ctx.restore();
}
