/** CSP meta tag — injected into every template <head> to lock down HTML exports opened in browsers. */
export const CSP_META = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">`;

export const BASE_STYLES = `
  thead { display: table-header-group; }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { font-family: 'Helvetica Neue', Arial, sans-serif; color: #1a1a1a; line-height: 1.6; font-size: 11pt; }
  h1 { font-size: 20pt; margin-bottom: 12pt; color: #111; }
  h2 { font-size: 15pt; margin-top: 18pt; margin-bottom: 8pt; color: #222; }
  h3 { font-size: 12pt; margin-top: 14pt; margin-bottom: 6pt; color: #333; }
  p { margin-bottom: 8pt; }
  ul, ol { margin-left: 20pt; margin-bottom: 8pt; }
  a { color: #2563eb; text-decoration: underline; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 16pt; font-size: 10pt; }
  th { background: #f3f4f6; font-weight: 600; text-align: left; padding: 8px 12px; border: 1px solid #d1d5db; }
  td { padding: 8px 12px; border: 1px solid #d1d5db; vertical-align: top; }
  .citation { color: #2563eb; font-size: 8pt; vertical-align: super; cursor: default; }
  .works-cited { margin-top: 24pt; border-top: 2px solid #d1d5db; padding-top: 16pt; }
  .works-cited h2 { font-size: 14pt; }
  .works-cited li { margin-bottom: 4pt; font-size: 10pt; word-break: break-all; }
  @page { margin: 20mm 15mm; }
  @media print { .no-print { display: none; } }
`;

/** Per-type styles for the chronology template. Must be included when rendering chronology body. */
export const CHRONOLOGY_STYLES = `
  .chronology-title {
    font-size: 1.54em; line-height: 1.18; letter-spacing: -0.015em;
    text-wrap: balance; overflow-wrap: anywhere; break-after: avoid;
    color: #15283b; margin-bottom: 14pt;
  }
  .chronology {
    table-layout: fixed; border-collapse: separate; border-spacing: 0;
    font-size: 0.97em; line-height: 1.37; margin: 0; color: #182c3e;
  }
  .chronology thead { display: table-header-group; }
  .chronology tr { break-inside: avoid; page-break-inside: avoid; }
  .chronology th, .chronology td {
    padding: 7.5pt 5.5pt; border: 0; vertical-align: top;
    overflow-wrap: anywhere; white-space: normal;
  }
  .chronology th {
    vertical-align: middle; background: #20394f; color: white;
    font-size: 0.94em; line-height: 1.2; font-weight: 600;
  }
  .chronology td { border-bottom: 0.6pt solid #cbd5df; }
  .chronology td + td { border-left: 0.5pt solid #dbe3ec; }
  .chronology .chronology-date { font-variant-numeric: tabular-nums; font-size: 0.95em; }
  .chronology .chronology-link { font-size: 0.92em; }
  .chronology a { color: #144e81; text-underline-offset: 1.5pt; overflow-wrap: anywhere; }
  .chronology .chronology-details { font-size: 0.96em; }
  .chronology .chronology-event { font-weight: 600; }
`;

/** Per-type styles for the chart template. Must be included when rendering chart body. */
export const CHART_STYLES = `
  img.chart-img { max-width: 100%; height: auto; }
`;

/** Per-type styles for the report template. Supplements BASE_STYLES. */
export const REPORT_STYLES = ``;
