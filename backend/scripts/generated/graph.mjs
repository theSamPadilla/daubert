// Generated from frontend/src/lib/renderSavedGraph.ts. Run npm run gen:graph in backend.

// src/lib/renderSavedGraph.ts
import cytoscape from "cytoscape";

// src/utils/formatAmount.ts
var INTEGER_AMOUNT = /^-?\d+$/;
function normalizeToken(token) {
  if (typeof token === "string") {
    return { symbol: token, decimals: 0, address: "" };
  }
  return token;
}
function tokenKey(token) {
  const t = normalizeToken(token);
  const addr = (t.address || "").toLowerCase();
  if (addr) return addr;
  return (t.symbol || "").toUpperCase();
}
function parseTimestamp(ts) {
  if (ts == null || ts === "") return /* @__PURE__ */ new Date(NaN);
  const n = Number(ts);
  if (!isNaN(n)) {
    return new Date(n < 1e12 ? n * 1e3 : n);
  }
  return new Date(ts);
}
function abbrev(value, divisor, suffix) {
  const v = value / divisor;
  return v.toFixed(2).replace(/\.?0+$/, "") + suffix;
}
function formatTokenAmount(rawAmount, decimals) {
  if (!rawAmount || rawAmount === "0") return "0";
  try {
    const raw = BigInt(rawAmount);
    const div = BigInt(10 ** decimals);
    const whole = raw / div;
    const remainder = raw % div;
    const fullValue = Number(raw) / Math.pow(10, decimals);
    if (fullValue >= 1e12) return abbrev(fullValue, 1e12, "T");
    if (fullValue >= 1e9) return abbrev(fullValue, 1e9, "B");
    if (fullValue >= 1e6) return abbrev(fullValue, 1e6, "M");
    if (fullValue >= 1e3) return abbrev(fullValue, 1e3, "K");
    let formatted = whole.toLocaleString("en-US");
    if (remainder > BigInt(0) && decimals > 0) {
      const fracStr = remainder.toString().padStart(decimals, "0");
      const trimmed = fracStr.replace(/0+$/, "");
      let display = trimmed.slice(0, 4);
      if (whole === BigInt(0) && /^0*$/.test(display)) {
        display = trimmed;
      }
      if (display) formatted += "." + display;
    }
    return formatted;
  } catch {
    const num = Number(rawAmount);
    if (isNaN(num)) return rawAmount;
    if (num >= 1e12) return abbrev(num, 1e12, "T");
    if (num >= 1e9) return abbrev(num, 1e9, "B");
    if (num >= 1e6) return abbrev(num, 1e6, "M");
    if (num >= 1e3) return abbrev(num, 1e3, "K");
    return num.toLocaleString("en-US", { maximumFractionDigits: 4 });
  }
}
function formatHumanAmount(h) {
  if (!isFinite(h) || h === 0) return "0";
  const abs = Math.abs(h);
  if (abs >= 1e12) return abbrev(h, 1e12, "T");
  if (abs >= 1e9) return abbrev(h, 1e9, "B");
  if (abs >= 1e6) return abbrev(h, 1e6, "M");
  if (abs >= 1e3) return abbrev(h, 1e3, "K");
  const whole = Math.trunc(abs);
  const frac = (abs - whole).toFixed(12).slice(2).replace(/0+$/, "");
  let display = frac.slice(0, 4);
  if (whole === 0 && /^0*$/.test(display)) display = frac;
  if (whole === 0 && !display) return h.toLocaleString("en-US", { maximumSignificantDigits: 4 });
  return (h < 0 ? "-" : "") + whole.toLocaleString("en-US") + (display ? "." + display : "");
}
function formatFiatAmount(rawAmount, decimals, currency) {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36 || !INTEGER_AMOUNT.test(rawAmount)) {
    return `${rawAmount} ${currency}`;
  }
  const raw = BigInt(rawAmount);
  const negative = raw < BigInt(0);
  const digits = (negative ? -raw : raw).toString().padStart(decimals + 1, "0");
  const whole = decimals > 0 ? digits.slice(0, -decimals) : digits;
  const frac = decimals > 0 ? digits.slice(-decimals) : "";
  const plain = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",") + (frac ? `.${frac}` : "");
  const sign = negative ? "-" : "";
  let parts;
  try {
    parts = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals
    }).formatToParts(0);
  } catch {
    return `${sign}${plain} ${currency}`;
  }
  const body = parts.map((p) => {
    if (p.type === "integer") return plain.split(".")[0];
    if (p.type === "fraction") return frac;
    return p.value;
  }).join("");
  return `${sign}${body}`;
}
function isExactFiat(e) {
  if (e.chain !== "fiat") return false;
  if (!INTEGER_AMOUNT.test(String(e.amount))) return false;
  const d = normalizeToken(e.token).decimals;
  return Number.isInteger(d) && d >= 0 && d <= 36;
}
function formatEdgeAmount(e) {
  const tok = normalizeToken(e.token);
  if (isExactFiat(e)) return formatFiatAmount(String(e.amount), tok.decimals, tok.symbol);
  return `${formatTokenAmount(String(e.amount), tok.decimals)} ${tok.symbol}`;
}
function sumExactFiat(edges) {
  if (edges.length === 0 || !edges.every(isExactFiat)) return null;
  const first = normalizeToken(edges[0].token);
  if (!edges.every((e) => {
    const t = normalizeToken(e.token);
    return t.symbol === first.symbol && t.decimals === first.decimals;
  })) return null;
  const total = edges.reduce((sum, e) => sum + BigInt(String(e.amount)), BigInt(0));
  return formatFiatAmount(total.toString(), first.decimals, first.symbol);
}

// src/hooks/cytoscapeStyle.ts
function contrastTextColor(hex) {
  const c = hex.replace("#", "");
  const r = parseInt(c.length === 3 ? c[0] + c[0] : c.slice(0, 2), 16) / 255;
  const g = parseInt(c.length === 3 ? c[1] + c[1] : c.slice(2, 4), 16) / 255;
  const b = parseInt(c.length === 3 ? c[2] + c[2] : c.slice(4, 6), 16) / 255;
  const lin = (v) => v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  const L = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  return L > 0.4 ? "#111827" : "#ffffff";
}
var SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function formatShortDate(ts) {
  const d = parseTimestamp(ts);
  if (isNaN(d.getTime())) return "";
  return `${SHORT_MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
}
var CYTOSCAPE_STYLE = [
  // ── Base node ──────────────────────────────────────────────────────────
  {
    selector: "node",
    style: {
      "background-color": "data(color)",
      "label": "data(displayLabel)",
      "text-valign": "center",
      "text-halign": "center",
      "color": "data(textColor)",
      "font-size": "11px",
      "font-weight": "600",
      "text-wrap": "wrap",
      "text-max-width": "80px",
      "border-width": 1.5,
      "border-color": "data(color)",
      "border-opacity": 0.35
    }
  },
  // Only map data(size) on nodes that actually carry it (leaf nodes, collapsed groups)
  {
    selector: "node[size]",
    style: {
      "width": "data(size)",
      "height": "data(size)"
    }
  },
  // ── Shape (explicit override > addressType fallback, both stored in nodeShape data) ──
  {
    selector: "node[nodeShape]",
    style: { "shape": "data(nodeShape)" }
  },
  // Keep border styling for address types (shape is now in data)
  {
    selector: 'node[addressType = "contract"]',
    style: {
      "border-style": "dashed",
      "border-opacity": 0.7,
      "border-width": 2
    }
  },
  {
    selector: "node[tokenStandard]",
    style: {
      "border-style": "solid",
      "border-opacity": 0.9,
      "border-width": 2
    }
  },
  // ── Tx junction (Bitcoin transaction rendered as its own node) ──────────
  {
    selector: 'node[kind = "txJunction"]',
    style: {
      "font-size": "9px",
      "background-color": "#64748b",
      "border-color": "#64748b",
      "color": "#ffffff"
    }
  },
  // ── Node states ────────────────────────────────────────────────────────
  // Yellow ring = selected (single click / shift+click multi-select)
  {
    selector: "node.cy-sel",
    style: {
      "border-width": 3,
      "border-color": "#facc15",
      "border-opacity": 1,
      "border-style": "solid"
    }
  },
  {
    selector: "node:active",
    style: {
      "overlay-color": "#ffffff",
      "overlay-opacity": 0.12,
      "overlay-padding": 6
    }
  },
  // ── Collapsed trace node ───────────────────────────────────────────────
  {
    selector: "node[?collapsed]",
    style: {
      "shape": "roundrectangle",
      "width": "100px",
      "height": "40px",
      "font-size": "11px",
      "background-opacity": 0.6
    }
  },
  // ── Compound (trace group) ─────────────────────────────────────────────
  {
    selector: ":parent",
    style: {
      "background-opacity": 0.07,
      "background-color": "data(color)",
      "border-color": "data(color)",
      "border-width": 1.5,
      "border-opacity": 0.45,
      "label": "data(label)",
      "text-valign": "top",
      "text-halign": "center",
      "font-size": "data(fontSize)",
      "font-weight": "bold",
      "color": "data(color)",
      "text-margin-y": -4,
      "text-wrap": "none",
      "text-max-width": "2000px",
      "padding": "50px"
    }
  },
  {
    selector: ":parent[?noColor]",
    style: {
      "background-opacity": 0,
      "border-width": 0
    }
  },
  // ── Subgroup compound (expanded) ───────────────────────────────────────
  {
    selector: "node[?isGroup]",
    style: {
      "background-opacity": 0.12,
      "border-style": "dashed",
      "border-width": 1.5,
      "border-opacity": 0.7,
      "font-size": "11px",
      "font-weight": "600",
      "text-margin-y": -3
    }
  },
  {
    selector: "node[?isGroup][?noColor]",
    style: {
      "background-opacity": 0,
      "border-width": 0
    }
  },
  // ── Subgroup collapsed (leaf node) ─────────────────────────────────────
  {
    selector: "node[?isCollapsedGroup]",
    style: {
      "shape": "roundrectangle",
      "border-style": "solid",
      "border-width": 3,
      "border-opacity": 1,
      "background-opacity": 0.8,
      "font-size": "10px",
      "text-wrap": "wrap",
      "text-max-width": "80px",
      "width": "data(size)",
      "height": "data(size)"
    }
  },
  // ── Base edge ──────────────────────────────────────────────────────────
  {
    selector: "edge",
    style: {
      "width": 2,
      "line-color": "data(color)",
      "line-style": "data(lineStyle)",
      "target-arrow-color": "data(color)",
      "target-arrow-shape": "triangle",
      "arrow-scale": 0.8,
      "curve-style": "bezier",
      "control-point-step-size": 40,
      "opacity": 0.65,
      "label": "data(label)",
      "font-size": "10px",
      "color": "#d1d5db",
      "text-wrap": "wrap",
      "text-max-width": "160px",
      "text-rotation": "autorotate",
      "text-margin-y": -10,
      "text-background-color": "#111827",
      "text-background-opacity": 0.85,
      "text-background-padding": "3px",
      "text-background-shape": "roundrectangle"
    }
  },
  // Manually arced edges switch to unbundled-bezier so control-point-distances is respected
  {
    selector: "edge[hasArc]",
    style: {
      "curve-style": "unbundled-bezier",
      "control-point-distances": "data(arcOffset)",
      "control-point-weights": 0.5
    }
  },
  // User-set thickness overrides the base width. Selector matches only when
  // `width` is present on the edge data, so unset edges keep the base of 2.
  {
    selector: "edge[width]",
    style: {
      "width": "data(width)"
    }
  },
  // Near-vertical edges: keep label horizontal so it stays readable
  {
    selector: "edge.near-vertical",
    style: {
      "text-rotation": 0,
      "text-margin-y": -8
    }
  },
  // ── Bundle edge ────────────────────────────────────────────────────────
  // Bundles are distinguishable by their label format ("X (N)") — no extra
  // typographic emphasis so all edges render identically.
  {
    selector: "edge[?isBundleEdge]",
    style: {
      "line-style": "solid"
    }
  },
  // ── Edge states ────────────────────────────────────────────────────────
  // Selected edges keep their own color but get a visible underlay glow
  {
    selector: "edge.cy-sel",
    style: {
      "opacity": 1,
      "underlay-color": "#facc15",
      "underlay-opacity": 0.35,
      "underlay-padding": 4
    }
  },
  {
    selector: "edge.hovered",
    style: { "opacity": 1 }
  }
];

// src/hooks/cytoscapeSync.ts
function syncCytoscape(cy, investigation, lookup, lookupEntityName) {
  const inv = investigation;
  if (!inv) {
    cy.elements().remove();
    return;
  }
  const targetNodes = /* @__PURE__ */ new Map();
  const targetEdges = /* @__PURE__ */ new Map();
  const globalEffectiveId = /* @__PURE__ */ new Map();
  inv.traces.forEach((trace) => {
    if (!trace.visible) return;
    if (trace.collapsed) {
      trace.nodes.forEach((n) => globalEffectiveId.set(n.id, trace.id));
    } else {
      const collapsedGroupIds = new Set((trace.groups || []).filter((g) => g.collapsed).map((g) => g.id));
      trace.nodes.forEach((n) => {
        globalEffectiveId.set(n.id, n.groupId && collapsedGroupIds.has(n.groupId) ? n.groupId : n.id);
      });
    }
  });
  const globalBundledEdgeIds = /* @__PURE__ */ new Set();
  inv.traces.forEach((t) => {
    (t.edgeBundles || []).forEach((b) => {
      if (b.collapsed) b.edgeIds.forEach((id) => globalBundledEdgeIds.add(id));
    });
  });
  inv.traces.forEach((trace) => {
    if (!trace.visible) return;
    const traceColor = trace.color || "";
    if (trace.collapsed) {
      targetNodes.set(trace.id, {
        data: {
          id: trace.id,
          label: trace.hideTitle ? "" : `${trace.name} (${trace.nodes.length})`,
          color: traceColor || "#3b82f6",
          textColor: contrastTextColor(traceColor || "#3b82f6"),
          noColor: !traceColor,
          collapsed: true
        },
        position: trace.position || { x: 0, y: 0 }
      });
    } else {
      const traceFontSize = Math.round(Math.min(Math.max(12 + Math.sqrt(trace.nodes.length) * 2.5, 12), 36));
      targetNodes.set(trace.id, {
        data: {
          id: trace.id,
          label: trace.hideTitle ? "" : trace.name,
          color: traceColor || "#3b82f6",
          noColor: !traceColor,
          collapsed: false,
          fontSize: traceFontSize
        },
        position: trace.position || { x: 0, y: 0 }
      });
      (trace.groups || []).forEach((group) => {
        const noColor = group.color === null;
        const groupColor = noColor ? "#6b7280" : group.color || traceColor || "#60a5fa";
        if (group.collapsed) {
          const gMembers = trace.nodes.filter((n) => n.groupId === group.id);
          const cx = gMembers.reduce((s, n) => s + n.position.x, 0) / (gMembers.length || 1);
          const cy2 = gMembers.reduce((s, n) => s + n.position.y, 0) / (gMembers.length || 1);
          targetNodes.set(group.id, {
            data: { id: group.id, parent: trace.id, traceId: trace.id, label: group.name, displayLabel: `${group.name} (${gMembers.length})`, color: groupColor, textColor: contrastTextColor(groupColor), size: group.size || 70, isCollapsedGroup: true, noColor: noColor || void 0 },
            position: { x: cx, y: cy2 }
          });
        } else {
          targetNodes.set(group.id, {
            data: { id: group.id, parent: trace.id, label: group.name, color: groupColor, isGroup: true, noColor: noColor || void 0 }
          });
        }
      });
      trace.nodes.forEach((node) => {
        if (globalEffectiveId.get(node.id) !== node.id) return;
        const groupExists = node.groupId && (trace.groups || []).some((g) => g.id === node.groupId && !g.collapsed);
        const parentId = groupExists ? node.groupId : trace.id;
        if (node.kind === "txJunction") {
          const nodeColor2 = node.color || "#64748b";
          targetNodes.set(node.id, {
            data: {
              id: node.id,
              parent: parentId,
              traceId: trace.id,
              label: node.label,
              displayLabel: node.label,
              hasCustomLabel: false,
              truncAddr: "",
              color: nodeColor2,
              textColor: contrastTextColor(nodeColor2),
              size: node.size || 28,
              addressType: node.addressType || "unknown",
              nodeShape: "rectangle",
              kind: "txJunction"
            },
            position: node.position
          });
          return;
        }
        const addr = node.address;
        if (node.chain === "fiat") {
          const maskedAddr = addr ? "•••• " + addr.slice(-4) : "";
          const isCustom = !!(node.label && node.label !== addr && node.label !== maskedAddr);
          const acctEntityName = void 0;
          const acctLabel = isCustom ? node.label : acctEntityName || maskedAddr || node.label;
          const acctColor = node.color || "#60a5fa";
          targetNodes.set(node.id, {
            data: { id: node.id, parent: parentId, traceId: trace.id, label: acctEntityName ?? node.label, displayLabel: acctLabel, hasCustomLabel: isCustom || !!acctEntityName, truncAddr: maskedAddr, color: acctColor, textColor: contrastTextColor(acctColor), size: node.size || 60, addressType: "unknown", nodeShape: node.shape || "barrel", kind: "account" },
            position: node.position
          });
          return;
        }
        const truncAddr = addr && addr.length > 10 ? `${addr.slice(0, 6)}…${addr.slice(-4)}` : addr || "";
        const hasCustomLabel = !!(node.label && node.label !== addr && node.label !== truncAddr);
        const entityName = !hasCustomLabel && addr ? lookupEntityName?.(node.chain, addr) : void 0;
        const displayLabel = hasCustomLabel ? node.label : entityName || truncAddr || node.label;
        const showsName = hasCustomLabel || !!entityName;
        const nodeColor = node.color || "#60a5fa";
        const classified = lookup?.(node.chain, node.address);
        const resolvedAddressType = classified?.addressType && classified.addressType !== "unknown" ? classified.addressType : node.addressType && node.addressType !== "unknown" ? node.addressType : "unknown";
        const resolvedTokenStandard = classified ? classified.tokenStandard : node.tokenStandard;
        const addrTypeShape = resolvedTokenStandard ? "hexagon" : resolvedAddressType === "contract" ? "roundrectangle" : "ellipse";
        const nodeShape = node.shape || addrTypeShape;
        targetNodes.set(node.id, {
          data: { id: node.id, parent: parentId, traceId: trace.id, label: entityName ?? node.label, displayLabel, hasCustomLabel: showsName, truncAddr, color: nodeColor, textColor: contrastTextColor(nodeColor), size: node.size || 60, addressType: resolvedAddressType, nodeShape, tokenStandard: resolvedTokenStandard },
          position: node.position
        });
      });
      const aggEdges = /* @__PURE__ */ new Map();
      trace.edges.forEach((edge) => {
        if (globalBundledEdgeIds.has(edge.id)) return;
        const effFrom = globalEffectiveId.get(edge.from) ?? edge.from;
        const effTo = globalEffectiveId.get(edge.to) ?? edge.to;
        if (effFrom === effTo) return;
        if (!globalEffectiveId.has(edge.from)) return;
        if (!globalEffectiveId.has(edge.to)) return;
        const tok = normalizeToken(edge.token);
        const raw = parseFloat(String(edge.amount)) || 0;
        const human = tok.decimals > 0 ? raw / Math.pow(10, tok.decimals) : raw;
        if (effFrom !== edge.from || effTo !== edge.to) {
          const key = `${effFrom}::${effTo}::${tokenKey(edge.token)}`;
          const edgeTs = parseTimestamp(edge.timestamp).getTime();
          const ex = aggEdges.get(key);
          if (ex) {
            ex.human += human;
            if (isExactFiat(edge) && tok.decimals === ex.decimals) ex.rawSum += BigInt(String(edge.amount));
            else ex.rawExact = false;
            ex.n++;
            ex.edgeIds.push(edge.id);
            if (!isNaN(edgeTs)) {
              if (isNaN(ex.oldestTs) || edgeTs < ex.oldestTs) ex.oldestTs = edgeTs;
              if (isNaN(ex.newestTs) || edgeTs > ex.newestTs) ex.newestTs = edgeTs;
            }
          } else {
            const exact = isExactFiat(edge);
            aggEdges.set(key, { src: effFrom, tgt: effTo, human, sym: tok.symbol, chain: edge.chain, decimals: tok.decimals, rawSum: exact ? BigInt(String(edge.amount)) : BigInt(0), rawExact: exact, color: edge.color || "#10b981", width: edge.width, edgeIds: [edge.id], oldestTs: edgeTs, newestTs: edgeTs, n: 1 });
          }
        } else {
          const amountLabel = formatEdgeAmount(edge);
          const label = edge.label || amountLabel;
          const date = formatShortDate(edge.timestamp);
          targetEdges.set(edge.id, { data: { id: edge.id, source: edge.from, target: edge.to, traceId: trace.id, label, date, txHash: edge.txHash, color: edge.color || "#10b981", lineStyle: edge.lineStyle || "solid", ...edge.width ? { width: edge.width } : {}, ...edge.hasArc ? { hasArc: true, arcOffset: edge.arcOffset ?? 0 } : {} } });
        }
      });
      aggEdges.forEach((a, key) => {
        const amountText = a.chain === "fiat" && a.rawExact ? formatFiatAmount(a.rawSum.toString(), a.decimals, a.sym) : `${formatHumanAmount(a.human)} ${a.sym}`;
        const label = `${amountText}${a.n > 1 ? ` (${a.n})` : ""}`;
        let dateRangeLabel = "";
        const oldestValid = !isNaN(a.oldestTs);
        const newestValid = !isNaN(a.newestTs);
        if (oldestValid && newestValid) {
          dateRangeLabel = a.oldestTs === a.newestTs ? formatShortDate(a.oldestTs / 1e3) : `${formatShortDate(a.oldestTs / 1e3)} – ${formatShortDate(a.newestTs / 1e3)}`;
        }
        targetEdges.set(key, { data: { id: key, source: a.src, target: a.tgt, traceId: trace.id, label, date: dateRangeLabel, color: a.color, lineStyle: "solid", edgeIds: a.edgeIds, isAggregatedEdge: true, ...a.width ? { width: a.width } : {} } });
      });
      (trace.edgeBundles || []).forEach((bundle) => {
        if (!bundle.collapsed) return;
        const bundleEdges = bundle.edgeIds.map((id) => trace.edges.find((e) => e.id === id)).filter(Boolean);
        if (bundleEdges.length === 0) return;
        let totalHuman = 0;
        let labelSym = bundle.token;
        bundleEdges.forEach((e, i) => {
          const tok = normalizeToken(e.token);
          if (i === 0) labelSym = tok.symbol;
          const raw = parseFloat(String(e.amount)) || 0;
          totalHuman += tok.decimals > 0 ? raw / Math.pow(10, tok.decimals) : raw;
        });
        const bundleAmountText = sumExactFiat(bundleEdges) ?? `${formatHumanAmount(totalHuman)} ${labelSym}`;
        const autoLabel = `${bundleAmountText} (${bundleEdges.length})`;
        const label = bundle.label || autoLabel;
        const color = bundle.color || bundleEdges[0].color || "#f59e0b";
        const bundleWidth = bundle.width ?? bundleEdges[0].width;
        const timestamps = bundleEdges.map((e) => parseTimestamp(e.timestamp)).filter((d) => !isNaN(d.getTime())).sort((a, b) => a.getTime() - b.getTime());
        let dateLabel = "";
        if (timestamps.length > 0) {
          const oldest = timestamps[0];
          const newest = timestamps[timestamps.length - 1];
          dateLabel = oldest.getTime() === newest.getTime() ? formatShortDate(oldest.getTime() / 1e3) : `${formatShortDate(oldest.getTime() / 1e3)} – ${formatShortDate(newest.getTime() / 1e3)}`;
        }
        targetEdges.set(bundle.id, { data: { id: bundle.id, source: bundle.fromNodeId, target: bundle.toNodeId, traceId: trace.id, label, date: dateLabel, color, isBundleEdge: true, ...bundleWidth ? { width: bundleWidth } : {}, ...bundle.hasArc ? { hasArc: true, arcOffset: bundle.arcOffset ?? 0 } : {} } });
      });
    }
  });
  cy.nodes().forEach((ele) => {
    if (!targetNodes.has(ele.data("id"))) {
      ele.remove();
    }
  });
  cy.edges().forEach((ele) => {
    if (!targetEdges.has(ele.data("id"))) {
      ele.remove();
    }
  });
  targetNodes.forEach((target, id) => {
    const existing = cy.getElementById(id);
    if (existing.length > 0) {
      const curData = existing.data();
      if ("parent" in target.data && curData.parent !== target.data.parent) {
        existing.move({ parent: target.data.parent ?? null });
        if (target.position) {
          existing.position(target.position);
        }
      }
      for (const [key, val] of Object.entries(target.data)) {
        if (key === "parent") continue;
        if (curData[key] !== val) {
          existing.data(key, val);
        }
      }
    } else {
      cy.add({ group: "nodes", ...target });
    }
  });
  targetEdges.forEach((target, id) => {
    const existing = cy.getElementById(id);
    if (existing.length > 0) {
      const curData = existing.data();
      for (const [key, val] of Object.entries(target.data)) {
        if (curData[key] !== val) {
          existing.data(key, val);
        }
      }
    } else {
      if (!cy.getElementById(target.data.source).length || !cy.getElementById(target.data.target).length) return;
      cy.add({ group: "edges", ...target });
    }
  });
}

// src/generated/shared/address.ts
var EVM_ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
var TRON_ADDRESS_RE = /^T[1-9A-HJ-NP-Za-km-z]{33}$/;
var BTC_BASE58_ADDRESS_RE = /^[13][1-9A-HJ-NP-Za-km-z]{24,33}$/;
var BTC_BECH32_ADDRESS_RE = /^bc1[02-9ac-hj-np-z]{11,87}$/;
function isBtcAddress(addr) {
  return BTC_BASE58_ADDRESS_RE.test(addr) || BTC_BECH32_ADDRESS_RE.test(addr);
}
var SOLANA_ADDRESS_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
function isSolanaAddress(addr) {
  return SOLANA_ADDRESS_RE.test(addr);
}

// src/generated/shared/chains.ts
var CHAINS = {
  ethereum: { id: "ethereum", name: "Ethereum", family: "evm", chainId: 1, nativeCurrency: { symbol: "ETH", decimals: 18 }, explorerUrl: "https://etherscan.io", addressPath: "/address/", txPath: "/tx/", caseSensitiveAddresses: false, onChain: true },
  polygon: { id: "polygon", name: "Polygon", family: "evm", chainId: 137, nativeCurrency: { symbol: "MATIC", decimals: 18 }, explorerUrl: "https://polygonscan.com", addressPath: "/address/", txPath: "/tx/", caseSensitiveAddresses: false, onChain: true },
  arbitrum: { id: "arbitrum", name: "Arbitrum", family: "evm", chainId: 42161, nativeCurrency: { symbol: "ETH", decimals: 18 }, explorerUrl: "https://arbiscan.io", addressPath: "/address/", txPath: "/tx/", caseSensitiveAddresses: false, onChain: true },
  base: { id: "base", name: "Base", family: "evm", chainId: 8453, nativeCurrency: { symbol: "ETH", decimals: 18 }, explorerUrl: "https://basescan.org", addressPath: "/address/", txPath: "/tx/", caseSensitiveAddresses: false, onChain: true },
  tron: { id: "tron", name: "Tron", family: "tron", chainId: 728126428, nativeCurrency: { symbol: "TRX", decimals: 6 }, explorerUrl: "https://tronscan.org", addressPath: "/#/address/", txPath: "/#/transaction/", caseSensitiveAddresses: true, onChain: true },
  bitcoin: { id: "bitcoin", name: "Bitcoin", family: "utxo", chainId: 0, nativeCurrency: { symbol: "BTC", decimals: 8 }, explorerUrl: "https://mempool.space", addressPath: "/address/", txPath: "/tx/", caseSensitiveAddresses: true, onChain: true },
  solana: { id: "solana", name: "Solana", family: "solana", chainId: 0, nativeCurrency: { symbol: "SOL", decimals: 9 }, explorerUrl: "https://solscan.io", addressPath: "/account/", txPath: "/tx/", caseSensitiveAddresses: true, onChain: true },
  fiat: { id: "fiat", name: "Bank / Fiat", family: "fiat", chainId: 0, nativeCurrency: { symbol: "USD", decimals: 2 }, explorerUrl: "", addressPath: "", txPath: "", caseSensitiveAddresses: true, onChain: false }
};
var CHAIN_IDS = Object.keys(CHAINS);
var ON_CHAIN_CHAIN_IDS = CHAIN_IDS.filter((id) => CHAINS[id].onChain);
function explorerAddressUrl(chain, addr) {
  const c = CHAINS[chain];
  return !c || !c.onChain || !c.explorerUrl ? "" : `${c.explorerUrl}${c.addressPath}${addr}`;
}

// src/utils/addressParser.ts
var EXPLORER_PATTERNS = [
  { host: "etherscan.io", chain: "ethereum" },
  { host: "polygonscan.com", chain: "polygon" },
  { host: "arbiscan.io", chain: "arbitrum" },
  { host: "basescan.org", chain: "base" },
  { host: "tronscan.org", chain: "tron" },
  { host: "tronscan.io", chain: "tron" },
  { host: "mempool.space", chain: "bitcoin" },
  { host: "blockstream.info", chain: "bitcoin" },
  { host: "solscan.io", chain: "solana" },
  { host: "explorer.solana.com", chain: "solana" }
];
function parseAddressInput(input) {
  const trimmed = input.trim();
  try {
    const url = new URL(trimmed);
    const match = EXPLORER_PATTERNS.find((p) => url.hostname === p.host || url.hostname === `www.${p.host}`);
    if (match) {
      const fullPath = url.pathname + url.hash;
      const addrMatch = fullPath.match(
        /\/(?:address|contract|account)\/(0x[0-9a-fA-F]{40}|T[1-9A-HJ-NP-Za-km-z]{33}|bc1[02-9ac-hj-np-z]{11,87}|[1-9A-HJ-NP-Za-km-z]{32,44}|[13][1-9A-HJ-NP-Za-km-z]{24,33})/
      );
      if (addrMatch) {
        const address = addrMatch[1];
        return {
          address,
          chain: match.chain,
          explorerUrl: trimmed
        };
      }
    }
  } catch {
  }
  if (TRON_ADDRESS_RE.test(trimmed)) {
    return {
      address: trimmed,
      chain: "tron",
      explorerUrl: buildExplorerUrl("tron", trimmed)
    };
  }
  if (EVM_ADDRESS_RE.test(trimmed)) {
    return {
      address: trimmed
      // chain left undefined — user picks, default ethereum
    };
  }
  if (isBtcAddress(trimmed)) {
    return {
      address: trimmed,
      chain: "bitcoin",
      explorerUrl: buildExplorerUrl("bitcoin", trimmed)
    };
  }
  if (isSolanaAddress(trimmed)) {
    return {
      address: trimmed,
      chain: "solana",
      explorerUrl: buildExplorerUrl("solana", trimmed)
    };
  }
  return { address: trimmed };
}
function buildExplorerUrl(chain, address) {
  return explorerAddressUrl(chain, address);
}

// src/utils/normalizeInvestigation.ts
function normalizeInvestigation(inv) {
  return {
    id: inv.id,
    name: inv.name,
    description: inv.notes || "",
    createdAt: inv.createdAt,
    traces: (inv.traces || []).map((t) => ({
      id: t.id,
      name: t.name,
      criteria: t.data?.criteria || { type: "custom" },
      visible: t.visible,
      collapsed: t.collapsed,
      color: t.color || void 0,
      nodes: (t.data?.nodes || []).map((n) => {
        if (n.chain === "fiat") {
          return {
            ...n,
            explorerUrl: "",
            addressType: n.addressType || "unknown",
            tokenStandard: n.tokenStandard
          };
        }
        const parsed = parseAddressInput(n.address);
        const address = parsed.chain ? parsed.address : n.address;
        const chain = parsed.chain || n.chain;
        return {
          ...n,
          address,
          chain,
          explorerUrl: n.explorerUrl || parsed.explorerUrl || buildExplorerUrl(chain, address),
          addressType: n.addressType || "unknown",
          tokenStandard: n.tokenStandard
        };
      }),
      edges: t.data?.edges || [],
      groups: t.data?.groups || [],
      edgeBundles: t.data?.edgeBundles || [],
      labels: t.data?.labels || [],
      position: t.data?.position || { x: 0, y: 0 },
      hideTitle: t.data?.hideTitle ?? false
    })),
    metadata: {}
  };
}

// src/lib/exportTheme.ts
var EXPORT_THEMES = {
  dark: {
    pngBackground: "#0B1220",
    edgeLabelColor: "#d1d5db",
    edgeLabelBgColor: "#111827",
    parentBackgroundOpacity: 0.07,
    parentBorderOpacity: 0.45
  },
  light: {
    pngBackground: "#ffffff",
    edgeLabelColor: "#374151",
    edgeLabelBgColor: "#f3f4f6",
    parentBackgroundOpacity: 0.15,
    parentBorderOpacity: 0.7
  }
};

// src/lib/renderGraphPng.ts
import html2canvas from "html2canvas";

// src/lib/exportLabelOverlay.tsx
import { createRoot as createRoot2 } from "react-dom/client";
import { flushSync } from "react-dom";

// src/lib/labelGeometry.ts
function resolveLabelRenderedPosition(anchor, ctx) {
  switch (anchor.type) {
    case "free": {
      const pan = ctx.pan ?? { x: 0, y: 0 };
      return { x: anchor.x * ctx.zoom + pan.x, y: anchor.y * ctx.zoom + pan.y };
    }
    case "node": {
      const n = ctx.getNode?.(anchor.anchorId);
      if (!n) return null;
      const p = n.renderedPosition();
      return { x: p.x + anchor.dx * ctx.zoom, y: p.y + anchor.dy * ctx.zoom };
    }
    case "edge":
    case "txEdge": {
      const e = anchor.type === "txEdge" ? ctx.getEdgeByTxHash?.(anchor.txHash) : ctx.getEdge?.(anchor.anchorId);
      if (!e) return null;
      const s = e.source().renderedPosition();
      const t = e.target().renderedPosition();
      const mx = s.x + (t.x - s.x) * anchor.t;
      const my = s.y + (t.y - s.y) * anchor.t;
      const len = Math.hypot(t.x - s.x, t.y - s.y) || 1;
      const px = (t.y - s.y) / len;
      const py = -(t.x - s.x) / len;
      const off = anchor.perpOffset * ctx.zoom;
      return { x: mx + px * off, y: my + py * off };
    }
  }
}
var EXPORT_PADDING = 50;
function exportContextFromCy(cy, bb, padding) {
  const offset = { x: -bb.x1 + padding, y: -bb.y1 + padding };
  return {
    zoom: 1,
    pan: offset,
    getNode: (id) => {
      const n = cy.getElementById(id);
      if (!n || n.length === 0 || !n.isNode()) return null;
      const p = n.position();
      return { renderedPosition: () => ({ x: p.x + offset.x, y: p.y + offset.y }) };
    },
    getEdge: (id) => {
      const e = cy.getElementById(id);
      if (!e || e.length === 0 || !e.isEdge()) return null;
      return {
        source: () => {
          const p = e.source().position();
          return { renderedPosition: () => ({ x: p.x + offset.x, y: p.y + offset.y }) };
        },
        target: () => {
          const p = e.target().position();
          return { renderedPosition: () => ({ x: p.x + offset.x, y: p.y + offset.y }) };
        }
      };
    },
    getEdgeByTxHash: (txHash) => {
      const match = cy.edges().filter((e2) => e2.data("txHash") === txHash);
      if (match.length === 0) return null;
      const e = match[0];
      return {
        source: () => {
          const p = e.source().position();
          return { renderedPosition: () => ({ x: p.x + offset.x, y: p.y + offset.y }) };
        },
        target: () => {
          const p = e.target().position();
          return { renderedPosition: () => ({ x: p.x + offset.x, y: p.y + offset.y }) };
        }
      };
    }
  };
}

// src/lib/labelStyling.ts
var FONT_SIZE_PX = { sm: "10px", md: "11px", lg: "14px" };
var SHAPE_BORDER_RADIUS = {
  rectangle: "0",
  rounded: "6px",
  pill: "999px",
  ellipse: "50%"
};
var DEFAULT_LABEL_BG = "rgba(17,24,39,0.92)";
var DEFAULT_LABEL_COLOR = "#f3f4f6";
var LABEL_WRAPPER_BASE_CSS = "position:absolute;transform:translate(-50%, -50%);pointer-events:auto;box-sizing:border-box;width:max-content;max-width:240px;background:" + DEFAULT_LABEL_BG + ";color:" + DEFAULT_LABEL_COLOR + ";border:1px solid #374151;border-radius:6px;padding:6px 8px;font-size:11px;line-height:1.35;cursor:move;user-select:none;text-align:center;box-shadow:0 2px 8px rgba(0,0,0,0.4);z-index:5;";
function applyLabelWrapperStyles(el, label) {
  el.style.color = label.color ?? DEFAULT_LABEL_COLOR;
  el.style.background = label.bgColor ?? DEFAULT_LABEL_BG;
  el.style.fontSize = FONT_SIZE_PX[label.fontSize ?? "md"] ?? "11px";
  el.style.borderRadius = SHAPE_BORDER_RADIUS[label.shape ?? "rounded"] ?? "6px";
}

// src/components/Graph/LabelOverlay.tsx
import ReactMarkdown from "react-markdown";
import rehypeSanitize from "rehype-sanitize";
import { createRoot } from "react-dom/client";
import { jsx } from "react/jsx-runtime";
function LabelOverlay({ text }) {
  return /* @__PURE__ */ jsx("div", { className: "label-markdown", children: /* @__PURE__ */ jsx(
    ReactMarkdown,
    {
      rehypePlugins: [rehypeSanitize],
      components: {
        a: ({ node, ...props }) => /* @__PURE__ */ jsx("a", { ...props, target: "_blank", rel: "noopener noreferrer" }),
        p: ({ node, ...props }) => /* @__PURE__ */ jsx("p", { ...props, style: { margin: 0 } })
      },
      children: text
    }
  ) });
}

// src/lib/exportLabelOverlay.tsx
import { jsx as jsx2 } from "react/jsx-runtime";
function renderExportLabelOverlay(cy, labels, bb, padding) {
  const width = bb.w + 2 * padding;
  const height = bb.h + 2 * padding;
  const overlayEl = document.createElement("div");
  overlayEl.style.cssText = `position:fixed;top:0;left:0;width:${width}px;height:${height}px;pointer-events:none;overflow:hidden;z-index:-1;opacity:0;`;
  document.body.appendChild(overlayEl);
  const ctx = exportContextFromCy(cy, bb, padding);
  const roots = [];
  let disposed = false;
  for (const { label } of labels) {
    const pos = resolveLabelRenderedPosition(label.anchor, ctx);
    if (!pos) continue;
    const wrapper = document.createElement("div");
    wrapper.className = "label-wrapper";
    wrapper.style.cssText = LABEL_WRAPPER_BASE_CSS;
    wrapper.style.left = `${pos.x}px`;
    wrapper.style.top = `${pos.y}px`;
    applyLabelWrapperStyles(wrapper, label);
    const markdownContainer = document.createElement("div");
    wrapper.appendChild(markdownContainer);
    overlayEl.appendChild(wrapper);
    const root = createRoot2(markdownContainer);
    flushSync(() => {
      root.render(/* @__PURE__ */ jsx2(LabelOverlay, { text: label.text }));
    });
    roots.push(root);
  }
  overlayEl.querySelectorAll(".label-wrapper").forEach((w) => {
    const rect = w.getBoundingClientRect();
    w.style.width = `${rect.width + 8}px`;
  });
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const root of roots) {
      root.unmount();
    }
    overlayEl.remove();
  };
  return { overlayEl, dispose };
}

// src/lib/graphExportText.ts
var font = (size, bold = true) => `${bold ? 700 : 400} ${size}px Arial, sans-serif`;
function captureGraphText(cy) {
  const nodes = [];
  const edges = [];
  cy.nodes().forEach((node) => {
    if (node.isParent() || !node.visible()) return;
    const color = node.data("color") || "";
    const channels = /^#[a-f0-9]{6}$/i.test(color) ? color.slice(1).match(/../g) : [];
    const [r, g, b] = channels.map((c) => {
      const v = parseInt(c, 16) / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    nodes.push({
      ...node.position(),
      width: node.width(),
      height: node.height(),
      text: node.data("displayLabel") ?? node.data("label") ?? "",
      shape: node.style("shape"),
      junction: node.data("kind") === "txJunction",
      color: channels.length ? 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.18 ? "#081322" : "#fff" : node.data("textColor") || "#fff"
    });
  });
  cy.edges().forEach((edge) => {
    if (!edge.visible()) return;
    const text = edge.data("label") || "";
    const date = edge.data("date") || "";
    if (!text && !date) return;
    edges.push({ text, date, mid: edge.midpoint(), start: edge.sourceEndpoint(), end: edge.targetEndpoint() });
  });
  return { nodes, edges };
}
function drawNode(ctx, node) {
  if (!node.text) return;
  const text = node.junction ? node.text.replace(/ in\s*\/\s*/, " in\n") : node.text;
  const width = node.width * (node.shape === "diamond" ? 0.64 : 0.85);
  const height = node.height * (node.shape === "diamond" ? 0.44 : 0.68);
  let lines = [];
  let size = Math.min(14, height);
  for (; size >= 6; size -= 0.5) {
    ctx.font = font(size);
    lines = [];
    for (const paragraph of text.split("\n")) {
      let line = "";
      for (const word of paragraph.split(/\s+/)) {
        const next = line ? line + " " + word : word;
        if (line && ctx.measureText(next).width > width) {
          lines.push(line);
          line = word;
        } else line = next;
      }
      lines.push(line);
    }
    if (lines.length * size * 1.08 <= height && lines.every((l) => ctx.measureText(l).width <= width)) break;
  }
  if (!lines.length) lines = [text];
  size = Math.min(Math.max(size, 6), height / (lines.length * 1.08));
  ctx.font = font(size);
  ctx.fillStyle = node.color;
  lines.forEach((line, i) => ctx.fillText(line, node.x, node.y + (i - (lines.length - 1) / 2) * size * 1.08, width));
}
function placeEdgeLabel(edge, width, height, occupied) {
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
function drawGraphText(ctx, graph, palette, bb, scale) {
  ctx.save();
  ctx.scale(scale, scale);
  ctx.translate(-bb.x1, -bb.y1);
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  const occupied = [...graph.nodes];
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
  graph.nodes.forEach((node) => drawNode(ctx, node));
  ctx.restore();
}

// src/lib/renderGraphPng.ts
function composeExport(baseCanvas, overlayCanvas, padding, scale) {
  const composite = document.createElement("canvas");
  composite.width = overlayCanvas.width;
  composite.height = overlayCanvas.height;
  const ctx = composite.getContext("2d");
  ctx.drawImage(baseCanvas, padding * scale, padding * scale);
  ctx.drawImage(overlayCanvas, 0, 0);
  return composite;
}
async function renderGraphPng(cy, investigation, theme, maxPixels) {
  const palette = EXPORT_THEMES[theme];
  const labels = cy.elements("edge, node:childless");
  const parents = cy.nodes(":parent").filter((p) => !p.data("noColor"));
  let dataUrl;
  let bb;
  let text;
  try {
    cy.batch(() => {
      labels.style("text-opacity", 0);
      parents.style({
        "background-opacity": palette.parentBackgroundOpacity,
        "border-opacity": palette.parentBorderOpacity
      });
    });
    bb = cy.elements().boundingBox();
    if (maxPixels) {
      const scale = 2 * (window.devicePixelRatio ?? 1);
      const w = (bb.w + 2 * EXPORT_PADDING) * scale;
      const h = (bb.h + 2 * EXPORT_PADDING) * scale;
      if (!(w > 0 && h > 0 && w <= 16384 && h <= 16384 && w * h <= maxPixels)) {
        throw new Error("Graph exceeds the export size limit");
      }
    }
    dataUrl = cy.png({ full: true, scale: 2, bg: palette.pngBackground });
    text = captureGraphText(cy);
  } finally {
    cy.batch(() => {
      labels.removeStyle("text-opacity");
      parents.removeStyle("background-opacity border-opacity");
    });
  }
  const labelsForExport = (investigation?.traces ?? []).filter((t) => t.visible).flatMap((t) => (t.labels ?? []).map((label) => ({ traceId: t.id, label })));
  const dpr = window.devicePixelRatio ?? 1;
  const effectiveScale = 2 * dpr;
  const baseImg = new Image();
  await new Promise((resolve, reject) => {
    baseImg.onload = () => resolve();
    baseImg.onerror = () => reject(new Error("Failed to load base PNG"));
    baseImg.src = dataUrl;
  });
  const baseCanvas = document.createElement("canvas");
  baseCanvas.width = baseImg.width;
  baseCanvas.height = baseImg.height;
  const ctx = baseCanvas.getContext("2d");
  ctx.drawImage(baseImg, 0, 0);
  drawGraphText(ctx, text, palette, bb, effectiveScale);
  let overlayCanvas;
  let overlayDisposer = null;
  if (labelsForExport.length > 0) {
    const overlay = renderExportLabelOverlay(cy, labelsForExport, bb, EXPORT_PADDING);
    overlayDisposer = overlay.dispose;
    overlay.overlayEl.style.opacity = "1";
    try {
      overlayCanvas = await html2canvas(overlay.overlayEl, {
        backgroundColor: null,
        scale: effectiveScale,
        logging: false,
        useCORS: true,
        foreignObjectRendering: true
      });
    } finally {
      overlay.overlayEl.style.opacity = "0";
    }
  } else {
    overlayCanvas = document.createElement("canvas");
    overlayCanvas.width = (bb.w + 2 * EXPORT_PADDING) * effectiveScale;
    overlayCanvas.height = (bb.h + 2 * EXPORT_PADDING) * effectiveScale;
  }
  try {
    const composite = composeExport(baseCanvas, overlayCanvas, EXPORT_PADDING, effectiveScale);
    dataUrl = composite.toDataURL("image/png");
  } finally {
    overlayDisposer?.();
  }
  return dataUrl;
}

// src/lib/renderSavedGraph.ts
async function render(saved, theme, addresses) {
  const inv = normalizeInvestigation(saved);
  const byAddress = new Map(addresses.map((a) => [a.chain + ":" + a.address, a]));
  const lookup = (chain, address) => byAddress.get(chain + ":" + address);
  const container = document.createElement("div");
  container.style.cssText = "width:1400px;height:900px";
  document.body.appendChild(container);
  const cy = cytoscape({ container, style: CYTOSCAPE_STYLE, layout: { name: "preset" } });
  try {
    syncCytoscape(cy, inv, (chain, address) => {
      const row = lookup(chain, address);
      return row?.addressType ? row : void 0;
    }, (chain, address) => lookup(chain, address)?.name);
    if (!cy.nodes().length) throw new Error("No visible nodes");
    await new Promise(requestAnimationFrame);
    return await renderGraphPng(cy, inv, theme, 16e6);
  } finally {
    cy.destroy();
    container.remove();
  }
}
export {
  render
};
