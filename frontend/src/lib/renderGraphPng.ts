import type { Core } from 'cytoscape';
import type { Investigation } from '@/types/investigation';
import { EXPORT_THEMES, type ExportTheme } from '@/lib/exportTheme';
import html2canvas from 'html2canvas';
import { renderExportLabelOverlay } from '@/lib/exportLabelOverlay';
import { captureGraphText, drawGraphText } from '@/lib/graphExportText';
import { EXPORT_PADDING } from '@/lib/labelGeometry';

/**
 * Compose the export image: a transparent canvas the size of the overlay,
 * with the base PNG drawn at `(padding * scale, padding * scale)` and the
 * overlay drawn at (0, 0) on top.
 *
 * Exported for unit testing — jsdom can't run cy.png or html2canvas, but it
 * CAN run 2D canvas ops, so this isolates the math we actually care about.
 */
export function composeExport(
  baseCanvas: HTMLCanvasElement,
  overlayCanvas: HTMLCanvasElement,
  padding: number,
  scale: number,
): HTMLCanvasElement {
  const composite = document.createElement('canvas');
  composite.width = overlayCanvas.width;
  composite.height = overlayCanvas.height;
  const ctx = composite.getContext('2d')!;
  ctx.drawImage(baseCanvas, padding * scale, padding * scale);
  ctx.drawImage(overlayCanvas, 0, 0);
  return composite;
}

// The editor and the offline MCP renderer share this entire render pass.
export async function renderGraphPng(
  cy: Core,
  investigation: Investigation | null,
  theme: ExportTheme,
  maxPixels?: number,
): Promise<string> {
  const palette = EXPORT_THEMES[theme];

  // Draw compact labels in a separate pass. Keep parent headings and the
  // user's graph geometry intact, and never write temporary labels to data.
  const labels = cy.elements('edge, node:childless');
  const parents = cy.nodes(':parent').filter(p => !p.data('noColor'));
  let dataUrl: string;
  let bb: ReturnType<typeof labels.boundingBox>;
  let text: ReturnType<typeof captureGraphText>;
  try {
    cy.batch(() => {
      labels.style('text-opacity', 0);
      parents.style({
        'background-opacity': palette.parentBackgroundOpacity,
        'border-opacity': palette.parentBorderOpacity,
      });
    });
    bb = cy.elements().boundingBox();
    if (maxPixels) {
      const scale = 2 * (window.devicePixelRatio ?? 1);
      const w = (bb.w + 2 * EXPORT_PADDING) * scale;
      const h = (bb.h + 2 * EXPORT_PADDING) * scale;
      if (!(w > 0 && h > 0 && w <= 16384 && h <= 16384 && w * h <= maxPixels)) {
        throw new Error('Graph exceeds the export size limit');
      }
    }
    dataUrl = cy.png({ full: true, scale: 2, bg: palette.pngBackground });
    text = captureGraphText(cy);
  } finally {
    cy.batch(() => {
      labels.removeStyle('text-opacity');
      parents.removeStyle('background-opacity border-opacity');
    });
  }

  // ── Export label overlay: rasterize annotation labels at full-extent coords ──
  // The live DOM overlay is viewport-bound and zoom-dependent — compositing it
  // onto the full-extent PNG required brittle math that drifted at any zoom !=
  // fit-zoom. Instead, build a dedicated off-screen overlay sized to the same
  // bbox as the PNG, render each label via a synthetic GeometryContext at
  // zoom=1, then composite with no zoom math.
  //
  // Always wrap the base PNG in a padded composite — consistent output aspect
  // ratio regardless of whether the user added annotation labels.
  const labelsForExport = (investigation?.traces ?? [])
    .filter((t) => t.visible)
    .flatMap((t) => (t.labels ?? []).map((label) => ({ traceId: t.id, label })));

  const dpr = window.devicePixelRatio ?? 1;
  const effectiveScale = 2 * dpr;

  // Load the base PNG into a canvas so composeExport can drawImage it.
  const baseImg = new Image();
  await new Promise<void>((resolve, reject) => {
    baseImg.onload = () => resolve();
    baseImg.onerror = () => reject(new Error('Failed to load base PNG'));
    baseImg.src = dataUrl;
  });
  const baseCanvas = document.createElement('canvas');
  baseCanvas.width = baseImg.width;
  baseCanvas.height = baseImg.height;
  const ctx = baseCanvas.getContext('2d')!;
  ctx.drawImage(baseImg, 0, 0);
  drawGraphText(ctx, text, palette, bb, effectiveScale);

  // Build an overlay-sized canvas. If there are no labels, the overlay is just
  // a transparent canvas sized to bb + 2 * padding — composeExport draws the
  // base into it with the padding offset, giving us a consistently padded image.
  let overlayCanvas: HTMLCanvasElement;
  let overlayDisposer: (() => void) | null = null;

  if (labelsForExport.length > 0) {
    const overlay = renderExportLabelOverlay(cy, labelsForExport, bb, EXPORT_PADDING);
    overlayDisposer = overlay.dispose;
    // Flip opacity to 1 only for the capture; the overlay sits at z-index:-1
    // behind everything, so users barely perceive the briefly-visible state.
    // foreignObjectRendering captures content faithfully but honors opacity,
    // so opacity:0 would produce a transparent capture.
    overlay.overlayEl.style.opacity = '1';
    try {
      // Match cy.png's effective scale: cy multiplies by getPixelRatio() when
      // maxWidth/maxHeight is unset (cytoscape.cjs.js:34744-34748). Pass the
      // same effective scale to html2canvas so both layers are at the same
      // resolution.
      //
      // foreignObjectRendering: true sidesteps html2canvas's text-layout
      // reimplementation by serializing the DOM into an SVG <foreignObject>
      // and letting the browser rasterize it. This is the only way to get
      // pixel-accurate text positioning to match the live view.
      overlayCanvas = await html2canvas(overlay.overlayEl, {
        backgroundColor: null,
        scale: effectiveScale,
        logging: false,
        useCORS: true,
        foreignObjectRendering: true,
      });
    } finally {
      overlay.overlayEl.style.opacity = '0';
    }
  } else {
    // Empty overlay: a transparent canvas sized to bb + 2 * padding * scale.
    overlayCanvas = document.createElement('canvas');
    overlayCanvas.width = (bb.w + 2 * EXPORT_PADDING) * effectiveScale;
    overlayCanvas.height = (bb.h + 2 * EXPORT_PADDING) * effectiveScale;
  }

  try {
    const composite = composeExport(baseCanvas, overlayCanvas, EXPORT_PADDING, effectiveScale);
    dataUrl = composite.toDataURL('image/png');
  } finally {
    overlayDisposer?.();
  }

  return dataUrl;
}
