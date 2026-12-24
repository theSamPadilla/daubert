// Amounts are in a single unit. Sources count once, even on multi-stage paths.
export interface Flow {
  from: string;
  to: string;
  amount: number;
  note?: string;
}
export interface FlowStyle {
  name: string;
  color?: string;
  center?: number; // Preferred vertical position, 0–1
  detail?: string;
}
export interface SankeyData {
  chartType: 'sankey';
  title?: string;
  subtitle?: string;
  unit?: string;
  flows: Flow[];
  nodes?: FlowStyle[];
  notes?: { heading: string; text: string }[];
}
interface Vertex {
  name: string;
  incoming: number;
  outgoing: number;
  layer: number;
  x: number;
  y: number;
  height: number;
  color: string;
  detail: string;
  center?: number;
  rank: number;
}
export const width = 1800;
export const bar = 18;
const colors = ['#087f80', '#225ca0', '#008568', '#946633', '#7157a7', '#bb4563'];
const validText = (s: unknown, max: number) => typeof s === 'string' && s.length <= max;

export function layout(data: SankeyData) {
  if (!Array.isArray(data.flows) || !data.flows.length || data.flows.length > 250) {
    throw Error('Enter between 1 and 250 flows.');
  }
  if (
    !Array.isArray(data.nodes ?? []) ||
    !Array.isArray(data.notes ?? []) ||
    !validText(data.title ?? '', 100) ||
    !validText(data.subtitle ?? '', 155) ||
    !validText(data.unit ?? '', 12) ||
    (data.notes?.length ?? 0) > 4 ||
    data.notes?.some((n) => !validText(n?.heading, 45) || !validText(n?.text, 350))
  ) {
    throw Error('Check the chart title, unit and notes.');
  }
  const styles = new Map((data.nodes ?? []).map((n, i) => [n?.name, { ...n, rank: i }]));
  const nodes = new Map<string, Vertex>();
  function vertex(name: string) {
    if (!validText(name, 48) || !name.trim())
      throw Error('Each endpoint needs a name of 1–48 characters.');
    let node = nodes.get(name);
    if (!node) {
      const style = styles.get(name);
      node = {
        name,
        incoming: 0,
        outgoing: 0,
        layer: 0,
        x: 0,
        y: 0,
        height: 0,
        color:
          style?.color && /^#[0-9a-f]{6}$/i.test(style.color)
            ? style.color
            : colors[nodes.size % colors.length],
        center: Number.isFinite(style?.center) ? style?.center : undefined,
        detail: validText(style?.detail, 180) ? style!.detail! : '',
        rank: style?.rank ?? styles.size + nodes.size,
      };
      nodes.set(name, node);
    }
    return node;
  }
  const links = data.flows.map((f) => {
    if (!Number.isFinite(f?.amount) || f.amount <= 0 || !validText(f.note ?? '', 280)) {
      throw Error('Each flow needs a positive amount and an optional short note.');
    }
    const a = vertex(f.from),
      b = vertex(f.to);
    a.outgoing += f.amount;
    b.incoming += f.amount;
    return { a, b, amount: f.amount, note: f.note, start: 0, end: 0, size: 0 };
  });
  const list = [...nodes.values()].sort((a, b) => a.rank - b.rank);
  const sources = list.filter((n) => !n.incoming);
  const total = sources.reduce((s, n) => s + n.outgoing, 0);
  const queue = [...sources];
  const pending = new Map(list.map((n) => [n, links.filter((l) => l.b === n).length]));
  for (const n of queue) {
    for (const { b } of links.filter((l) => l.a === n)) {
      b.layer = Math.max(n.layer + 1, b.layer);
      pending.set(b, pending.get(b)! - 1);
      if (!pending.get(b)) queue.push(b);
    }
  }
  if (queue.length !== list.length)
    throw Error('A flow loops back. Give a return payment a distinct destination name.');
  if (!Number.isFinite(total)) throw Error('Total is too large.');
  const last = Math.max(...list.map((n) => n.layer));
  for (const n of list) {
    if (!n.outgoing) n.layer = last;
    if (
      n.incoming &&
      n.outgoing &&
      Math.abs(n.incoming - n.outgoing) > 1e-9 * Math.max(n.incoming, n.outgoing)
    ) {
      throw Error(
        n.name + ' has unequal incoming and outgoing amounts. Include any remaining balance or fees.',
      );
    }
  }
  const columns = Array.from({ length: last + 1 }, (_, i) => list.filter((n) => n.layer === i));
  const canvasWidth = Math.max(width, 660 + last * 330);
  const top = 158,
    span = Math.max(
      716,
      ...columns.map((col) =>
        col.reduce((height, n) => height + (n.incoming && n.outgoing ? 82 : 59), 126),
      ),
    );
  // Reserve space for labels separately from the true proportional thickness.
  const slot = (n: Vertex, k: number) =>
    Math.max(57, Math.max(n.incoming, n.outgoing) * k + (n.incoming && n.outgoing ? 80 : 13));
  let lo = 0,
    hi = span;
  for (let i = 0; i < 45; i++) {
    const mid = (lo + hi) / 2;
    if (columns.every((col) => col.reduce((sum, n) => sum + slot(n, mid / total), 0) <= span)) lo = mid;
    else hi = mid;
  }
  const scale = lo / total;
  if (!Number.isFinite(scale)) throw Error('Amounts are too small to display.');
  for (const col of columns) {
    const gap = (span - col.reduce((s, n) => s + slot(n, scale), 0)) / col.length;
    let floor = 0,
      auto = 0;
    for (const [i, n] of col.entries()) {
      const h = slot(n, scale);
      const cap = span - col.slice(i + 1).reduce((s, v) => s + slot(v, scale), 0) - h;
      const offset = n.center === undefined ? auto + gap / 2 : n.center * span - h / 2;
      const y = Math.max(floor, Math.min(cap, offset));
      n.height = Math.max(n.incoming, n.outgoing) * scale;
      n.x = 321 + ((canvasWidth - 642) * n.layer) / last;
      n.y = top + y + h / 2 + (n.incoming && n.outgoing ? 29 : 0);
      floor = y + h;
      auto += h + gap;
    }
  }
  for (const n of list) {
    let y = n.y - n.height / 2;
    for (const l of links.filter((l) => l.a === n).sort((a, b) => a.b.y - b.b.y)) {
      l.size = l.amount * scale;
      l.start = y + l.size / 2;
      y += l.size;
    }
    y = n.y - n.height / 2;
    for (const l of links.filter((l) => l.b === n).sort((a, b) => a.a.y - b.a.y)) {
      l.end = y + l.size / 2;
      y += l.size;
    }
  }
  return { list, links, total, top, bottom: top + span, canvasWidth };
}
