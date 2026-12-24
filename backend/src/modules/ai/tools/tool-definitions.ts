import Anthropic from '@anthropic-ai/sdk';
import { SKILL_REGISTRY, SKILL_NAMES } from '../../../skills/skill-registry';

// ---------- Built-in ----------

export const WEB_SEARCH_TOOL = {
  type: 'web_search_20260209',
  name: 'web_search',
} as unknown as Anthropic.Tool;

// ---------- Case data ----------

export const GET_CASE_DATA_TOOL: Anthropic.Tool = {
  name: 'get_case_data',
  description:
    'Get a high-level overview of this case: investigations (names, trace counts), productions (names, types), and data room file manifest (names, types, sizes, folders). Does NOT return graph data — use get_investigation for that.',
  input_schema: {
    type: 'object' as const,
    properties: {},
    required: [],
  },
};

// ---------- Investigation data ----------

export const GET_INVESTIGATION_TOOL: Anthropic.Tool = {
  name: 'get_investigation',
  description:
    'Query investigation data. Without investigationId: returns summaries of all investigations (per-trace node/edge counts). With investigationId: returns full graph data (nodes, edges, groups, bundles — visual metadata stripped, edges denormalized with addresses). Optional address and token filters narrow the result. For very large datasets, prefer execute_script that fetches data via the local API and processes it without entering the conversation.',
  input_schema: {
    type: 'object' as const,
    properties: {
      investigationId: { type: 'string', description: 'Investigation ID. Omit for summaries.' },
      address: { type: 'string', description: 'Filter to nodes matching this address and their incident edges.' },
      token: { type: 'string', description: 'Filter to edges with this token symbol (e.g. "ETH", "USDT").' },
    },
    required: [],
  },
};

// ---------- Skills ----------

const skillList = SKILL_REGISTRY.map((s) => `${s.name} (${s.description})`).join(', ');

export const GET_SKILL_TOOL: Anthropic.Tool = {
  name: 'get_skill',
  description: `Load a skill document into context for specialized instructions. Available: ${skillList}.`,
  input_schema: {
    type: 'object' as const,
    properties: {
      name: {
        type: 'string',
        enum: SKILL_NAMES as unknown as string[],
        description: 'The skill to load',
      },
    },
    required: ['name'],
  },
};

// ---------- Script execution ----------

export const EXECUTE_SCRIPT_TOOL: Anthropic.Tool = {
  name: 'execute_script',
  description:
    'Write and execute a JavaScript script with fetch() for HTTP calls. Runs for the current case (no investigation required). Use for batch API calls, data aggregation, complex queries, and graph mutations (fetch blockchain data → POST to import endpoint). The script runs in a sandboxed V8 isolate with top-level await support. API keys for Etherscan and Tronscan are injected automatically — do NOT include apikey params or TRON-PRO-API-KEY headers, just call the URLs directly. Available env: process.env.API_URL (backend base URL). Use console.log() for output. No filesystem or npm access. 30s timeout, 100KB output limit.',
  input_schema: {
    type: 'object' as const,
    properties: {
      name: {
        type: 'string',
        description:
          'Short descriptive name for this script run (e.g. "fetch-eth-txns", "check-tron-balance")',
      },
      code: {
        type: 'string',
        description:
          'JavaScript code to execute. Top-level await is supported. Use fetch() for HTTP calls. Print results with console.log().',
      },
    },
    required: ['name', 'code'],
  },
};

export const LIST_SCRIPT_RUNS_TOOL: Anthropic.Tool = {
  name: 'list_script_runs',
  description:
    'List recent script runs for the current case. Returns the last 20 runs with name, status, duration, and truncated output. Check this before re-running a script to avoid duplicate work.',
  input_schema: {
    type: 'object' as const,
    properties: {},
    required: [],
  },
};

// ---------- Labeled entities ----------

export const QUERY_LABELED_ENTITIES_TOOL: Anthropic.Tool = {
  name: 'query_labeled_entities',
  description:
    'Search the Daubert labeled entity registry. Returns known entities (exchanges, mixers, bridges, protocols, individuals, etc.) matching the query. Use to identify who owns a wallet address or to find known entities by name or category.',
  input_schema: {
    type: 'object' as const,
    properties: {
      address: {
        type: 'string',
        description: 'Look up entities by wallet address. Case-insensitive.',
      },
      search: {
        type: 'string',
        description: 'Search entities by name (partial match).',
      },
      category: {
        type: 'string',
        enum: ['exchange', 'mixer', 'bridge', 'protocol', 'individual', 'contract', 'government', 'custodian', 'other'],
        description: 'Filter by entity category.',
      },
    },
    required: [],
  },
};

// ---------- Productions ----------

export const CREATE_INVESTIGATION_TOOL: Anthropic.Tool = {
  name: 'create_investigation',
  description:
    'Create a new investigation in the current case, with one empty trace. Use it when the case has no investigation to hold the graph you need to build (for example a fiat flow reconstructed from bank records), or when the user asks for a separate investigation. Returns the investigation id and its trace id; then add nodes and edges with execute_script POSTing to /traces/{traceId}/import-transactions (load the graph-mutations skill first).',
  input_schema: {
    type: 'object' as const,
    properties: {
      name: { type: 'string', description: 'Investigation name, e.g. "Trust account flow of funds"' },
      notes: { type: 'string', description: 'Optional notes on what the investigation covers' },
      initialTraceName: { type: 'string', description: 'Optional name for the first trace, e.g. "Bank wires"' },
    },
    required: ['name'],
  },
};

export const CREATE_PRODUCTION_TOOL: Anthropic.Tool = {
  name: 'create_production',
  description:
    'Create a production (report, table, chart, chronology, or declaration) for the current investigation. Reports store HTML content. Charts store Chart.js-compatible data. Chronologies store ordered entries with dates, descriptions, and source links. Declarations are court-ready expert declarations/affirmations — the server seeds the section skeleton and manages numbering; you build the content with `update_production` declaration ops (load the `declarations` skill for format guidance before drafting). For large chronologies (expected to exceed ~50 entries), do NOT pass all entries here — the whole `data` blob counts against the per-turn output cap and routinely hits max_tokens. Instead seed an empty chronology (`data: { title, entries: [] }`), then loop `update_production` with `chronology_append` ops, ~50 entries per call. Same applies if you cannot bound the entry count up front.',
  input_schema: {
    type: 'object' as const,
    properties: {
      name: {
        type: 'string',
        description: 'Name for the production (e.g. "Flow of Funds Summary", "Transaction Chronology")',
      },
      type: {
        type: 'string',
        enum: ['report', 'chart', 'chronology', 'table', 'declaration', 'redline'],
        description: 'Production type',
      },
      data: {
        type: 'object',
        description: 'Production data. For report: { content: "<html>" }. For table: { columns: string[], rows: (string | { label: string, url: string })[][], note?: string, emphasizeLastColumn?: boolean }. Use equal-length rows and formatted text values. For flow diagrams use { chartType: "sankey", title, unit, flows: [{ from, to, amount }] }. For other charts use { chartType, datasets[], labels[], options }. `options` accepts any Chart.js options object including `plugins.annotation.annotations` (chartjs-plugin-annotation is registered) for reference lines, thresholds, highlighted boxes, and labels — see the productions skill for the schema. For chronology: `{ entries: [{ source: { url, label? } | null, date, description, details?, highlight?, [customColumnKey]?: string }], columns?: [{ key, label, width: 5-80, kind: "text" | "link" }] }`. The chronology title comes from the top-level `name` field. `columns` is optional; defaults to source/date/description/details. **`kind: "link"` is reserved for the built-in `source` column (key: "source") only — all custom columns must be `kind: "text"`.** **Legacy entry shape** (`{ sourceUrl, sourceLabel, ... }` or `source` as a string) is silently normalized inbound. `highlight` is an optional row background color — `"yellow" | "gray" | "red" | "green" | "blue"`. **For declaration:** pass `{ formatId: "ca-declaration" | "ny-affirmation" | "federal-1746" | "tx-declaration" | "fl-declaration", caption?, declarantName?, declarantDateOfBirth?, declarantAddress? }`. `formatId` selects the jurisdiction format — the server renders the correct oath/perjury language, caption chrome, and numbering automatically: `ca-declaration` (California pleading-paper declaration), `ny-affirmation` (NY CPLR § 2106 affirmation), `federal-1746` (Federal 28 U.S.C. § 1746 declaration), `tx-declaration` (Texas unsworn declaration, Tex. CPRC § 132.001), `fl-declaration` (Florida § 92.525 declaration). **`tx-declaration` additionally requires `declarantDateOfBirth` and `declarantAddress`** — that jurisdiction\'s jurat recites the declarant\'s date of birth and address alongside their name. (`variant: "ca-declaration" | "ny-affirmation"` is accepted as a deprecated alias for `formatId` on the two original formats, but prefer `formatId`.) The server seeds a default section skeleton (qualifications, assignment, summary of opinions, background, findings, conclusions) and empty exhibit/execution blocks — do NOT pass sections/exhibits here. After creating, build all content with `update_production` declaration ops. See the `declarations` skill for the drafting workflow. **For redline:** pass { sourceFileId } — a data-room file id for the draft to review (.docx preferred, .pdf fallback). The server snapshots the document text; you then propose edits with update_production redline ops. Load the redlining skill first.',
      },
    },
    required: ['name', 'type', 'data'],
  },
};

export const READ_PRODUCTION_TOOL: Anthropic.Tool = {
  name: 'read_production',
  description:
    'Read a production by ID, or list all productions for the current investigation.',
  input_schema: {
    type: 'object' as const,
    properties: {
      productionId: {
        type: 'string',
        description: 'Get a specific production by ID.',
      },
      type: {
        type: 'string',
        enum: ['report', 'chart', 'chronology', 'table', 'declaration', 'redline'],
        description: 'Filter by type when listing.',
      },
    },
    required: [],
  },
};

// ---------- Data room ----------

export const LIST_DATA_ROOM_FILES_TOOL: Anthropic.Tool = {
  name: 'list_data_room_files',
  description:
    "List all the case's data-room files (evidence locker): id, name, mimeType, size (bytes), and folder path. Use the id with read_data_room_file to read a file's contents. A summary manifest is already provided by get_case_data; use this tool to refresh it or see the full list when it was truncated.",
  input_schema: {
    type: 'object' as const,
    properties: {},
    required: [],
  },
};

export const READ_DATA_ROOM_FILE_TOOL: Anthropic.Tool = {
  name: 'read_data_room_file',
  description:
    "Read a data-room file's contents into the conversation. Pass a fileId from get_case_data's manifest or list_data_room_files. PDFs of any size up to 32 MB / 100 pages are read in full natively (only files beyond that need a manual excerpt); images are read natively; spreadsheets (xlsx) and Word docs (docx) are converted to text; CSV/TXT are read as text. Files beyond those limits and unsupported types (e.g. un-exported Google-Workspace files) cannot be read inline and return a note instead. The content stays in the conversation after you read it. After reading, record notes with record_file_notes before moving on to the next file.",
  input_schema: {
    type: 'object' as const,
    properties: {
      fileId: {
        type: 'string',
        description: 'The data-room file id to read.',
      },
    },
    required: ['fileId'],
  },
};

export const RECORD_FILE_NOTES_TOOL: Anthropic.Tool = {
  name: 'record_file_notes',
  description:
    "Save your notes on a data-room file. Call this right after reading a file and before reading the next one. It replaces the file's current notes, so merge in anything from the existing notes that you want to keep. Notes are shared with everyone on the case and survive after this conversation ends. Set coverage to 'partial' and explain in coverageNote if you did not read the whole file.",
  input_schema: {
    type: 'object' as const,
    properties: {
      fileId: { type: 'string', description: 'The data-room file id the notes are about.' },
      notes: {
        type: 'object',
        properties: {
          summary: { type: 'string', description: 'What the file is and what it says, in a few sentences.' },
          keyFacts: { type: 'array', items: { type: 'string' }, description: 'Specific facts worth remembering.' },
          parties: { type: 'array', items: { type: 'string' }, description: 'People and organizations named in the file.' },
          dates: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                date: { type: 'string' },
                event: { type: 'string' },
              },
              required: ['date', 'event'],
            },
            description: 'Dated events from the file.',
          },
          quotes: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                text: { type: 'string' },
                page: { type: 'number' },
              },
              required: ['text'],
            },
            description: 'Verbatim quotes worth citing, with the page number when known.',
          },
          relevance: { type: 'string', description: 'Why this file matters to the case.' },
          coverage: { type: 'string', enum: ['full', 'partial'], description: "'full' if you read the whole file, otherwise 'partial'." },
          coverageNote: { type: 'string', description: 'What was not covered, when coverage is partial.' },
        },
        required: ['summary', 'keyFacts', 'parties', 'dates', 'quotes', 'relevance', 'coverage'],
      },
    },
    required: ['fileId', 'notes'],
  },
};

export const GET_FILE_NOTES_TOOL: Anthropic.Tool = {
  name: 'get_file_notes',
  description:
    'Get saved notes for files that have already been reviewed, without re-reading them. Re-read the file only when you need exact text.',
  input_schema: {
    type: 'object' as const,
    properties: {
      fileIds: {
        type: 'array',
        items: { type: 'string' },
        description: 'The data-room file ids to get notes for.',
      },
    },
    required: ['fileIds'],
  },
};

export const UPDATE_PRODUCTION_TOOL: Anthropic.Tool = {
  name: 'update_production',
  description: `Update a production. Three modes — pick the cheapest one that does the job:

1. **Rename only** — pass \`name\`, omit \`data\` and \`ops\`.
2. **Atomic ops** (preferred when modifying part of a large production) — pass \`ops\` as a list of operations applied in order. Each op carries only the slice that changes, so token cost is proportional to the change, not the whole production.
3. **Full replacement** (last resort) — pass \`data\`. Re-emits the entire data blob in the tool input. Token cost grows with production size and routinely hits max_tokens on long chronologies and reports. Only use when no \`ops\` covers your case.

\`data\` and \`ops\` are mutually exclusive. \`name\` may accompany either.

Supported operations (extend over time):

- \`{ op: "table_set_cell", row: 0, column: 1, value: "10" }\` — zero-based cell edit. Use table_append with rows for new rows. Only on explicit request to replace a report, use report_to_table as the sole op with a complete table in data.
- \`{ op: "chronology_append", entries: [...] }\` — append rows. Each entry: { source: { url, label? } | null, date, description, details?, [customKey]?: string }. Legacy { sourceUrl, sourceLabel } is normalized.
- \`{ op: "chronology_replace", index: <int>, entry: {...} }\` — replace the entry at zero-based index. Use the index from the most recent \`read_production\`. If you sequenced multiple ops in one call, the index applies to the chronology AFTER prior ops in the array have been applied. Entry normalized inbound.
- \`{ op: "chronology_delete", indexes: [<int>, ...] }\` — delete entries at the given zero-based indexes (applied in descending order so earlier indexes stay valid).
- \`{ op: "chronology_set_row_highlight", indexes: [<int>, ...], color: "yellow" | "gray" | "red" | "green" | "blue" | null }\` — color ∈ "yellow"|"gray"|"red"|"green"|"blue"|null. Set or clear the background highlight on one or more rows. Indexes are zero-based. Use this (not \`chronology_replace\`) when you only want to highlight rows.
- \`{ op: "chronology_set_column_widths", widths: { <columnKey>: 5–80, ... } }\` — set widths on any existing column key. Replaces the prior allowlist (source/date/description/details) — now accepts any key in data.columns. Each value is a number between 5 and 80 (percent of total table width). Partial updates are merged; missing columns keep their current width. The user normally sets these by dragging in the UI.
- \`{ op: "chronology_add_column", column: { key, label, width: 5–80, kind: "text" }, index? }\` — add a new TEXT column. Key is immutable, must not collide with existing or reserved keys (highlight, sourceTraceId, sourceEdgeId, source). Width is percent.
- \`{ op: "chronology_remove_column", key }\` — remove a column. Entry data under that key is preserved (orphan-tolerant) — re-adding the same key restores rendering. Cannot remove the last remaining column.
- \`{ op: "chronology_update_column", key, patch: { label?, width? } }\` — rename or resize a column. Key and kind are immutable.
- \`{ op: "chronology_reorder_columns", keys: [...] }\` — reorder columns. \`keys\` must be a permutation of existing column keys.
- \`{ op: "chart_set_height", height: <px> }\` — set the rendered height of a chart production. Pixels between 200 and 1200; default if unset is 384. The user normally sets this by dragging the handle below the chart, but you can adjust it when a chart needs more vertical room (e.g. many series, dense annotations, or wide axis labels causing crowding).

**Declaration ops** (for \`declaration\` productions — load the \`declarations\` skill first). Paragraph numbering (¶ 1, 2, 3…), section letters (A., B.…), and exhibit references all render automatically from structure — NEVER hand-write them into text.

- \`{ op: "declaration_set_caption", caption: {...} }\` — set caption fields (partial merge). Fields (all strings): \`attorneyBlock\`, \`court\`, \`county\`, \`plaintiff\`, \`defendant\`, \`caseNumber\`, \`documentTitle\`, \`hearingInfo\`.
- \`{ op: "declaration_set_execution", execution: {...} }\` — set the execution block (partial merge): \`place\`, \`date\`, \`signatureName\`.
- \`{ op: "declaration_add_section", kind, heading, afterSectionId? }\` — add a section. \`kind\` ∈ \`qualifications\` | \`assignment\` | \`summary_of_opinions\` | \`background\` | \`authentication\` | \`findings\` | \`conclusions\` | \`recommendations\` | \`custom\`. \`heading\` is the section title (letter prefix "A." is added at render — do NOT include it). Inserts after \`afterSectionId\` if given, else appends.
- \`{ op: "declaration_add_paragraph", sectionId, text, subItems?, exhibitIds?, footnotes?, afterParagraphId? }\` — append (or insert after \`afterParagraphId\`) a paragraph into a section. \`text\` is plain prose (inline \`<b>\`/\`<i>\`/\`<u>\` allowed); do NOT write paragraph numbers or "See Exhibit …" into it. \`subItems\`: \`[{ text }]\` (lettered a./b./c. at render). \`exhibitIds\`: \`string[]\` referencing EXISTING exhibit ids — renders as "See Exhibit <label>." automatically. \`footnotes\`: \`[{ text }]\` (superscripted, rendered as endnotes).
- \`{ op: "declaration_update_paragraph", paragraphId, text?, subItems?, exhibitIds?, footnotes? }\` — patch a paragraph. Only provided fields change. \`subItems\`/\`footnotes\` accept \`[{ id?, text }]\` — items with an \`id\` update in place, items without an \`id\` are added; omitting the field leaves it untouched, passing \`[]\` clears it. \`exhibitIds\` replaces the list.
- \`{ op: "declaration_remove_paragraph", paragraphId }\` — remove a paragraph.
- \`{ op: "declaration_add_exhibit", description, label?, source? }\` — register an exhibit. Omit \`label\` to auto-assign the next letter (A, B, C…). \`source\` is \`null\` or \`{ kind: "transaction" | "url" | "file" | "other", txHash?, chain?, url?, note? }\`. Add the exhibit, then reference its returned id from a paragraph's \`exhibitIds\`.
- \`{ op: "declaration_update_exhibit", exhibitId, label?, description?, source? }\` — patch an exhibit's label, description, or source.

**Redline ops** (for \`redline\` productions — load the \`redlining\` skill first). A redline reviews a draft document (snapshotted verbatim into an immutable \`baseText\` at creation) by proposing spans to change, each grounded in a cited basis.

- \`{ op: "redline_add_edit", kind: "replace" | "delete" | "insert_after", anchorText, newText?, basis, comment?, origin? }\` — propose an edit. \`anchorText\` MUST be quoted VERBATIM from the document, at least 8 characters, and lie within a single paragraph. \`newText\` is required for \`replace\`/\`insert_after\` and must be omitted or empty for \`delete\`. \`basis\` is required and must cite the specific on-chain fact (tx hash, figure, production name) justifying the change. On \`anchor_ambiguous\` or \`anchor_not_found\`, retry once with a longer exact quote.
- \`{ op: "redline_update_edit", editId, status?, newText?, basis?, comment? }\` — triage or modify an existing edit. \`status\` ∈ \`proposed\` | \`accepted\` | \`rejected\`. The anchor and \`kind\` are immutable.
- \`{ op: "redline_remove_edit", editId }\` — remove an edit.
- \`{ op: "redline_add_comment", title, text }\` — add a document-level reviewer note (risk flags, open items) that is NOT tied to a span.
- \`{ op: "redline_update_comment", commentId, title?, text? }\` — patch a document-level comment.
- \`{ op: "redline_remove_comment", commentId }\` — remove a document-level comment.

Use atomic ops aggressively — they are the difference between a 200-token call and a 10,000-token call on a long chronology.`,
  input_schema: {
    type: 'object' as const,
    properties: {
      productionId: {
        type: 'string',
        description: 'The production ID to update.',
      },
      name: {
        type: 'string',
        description: 'New name. Optional. Compatible with both `data` and `ops` modes, or alone for a rename-only update.',
      },
      data: {
        type: 'object',
        description: 'Full replacement of the production data. Mutually exclusive with `ops`. Avoid for chronologies and large reports — use `ops` instead.',
      },
      ops: {
        type: 'array',
        description: 'List of atomic operations applied in order. Each item is an object with an `op` discriminator field. See the tool description for the supported op shapes. Mutually exclusive with `data`.',
        items: { type: 'object' },
      },
    },
    required: ['productionId'],
  },
};

// ---------- Declaration library ----------

export const GET_DECLARATION_LIBRARY_TOOL: Anthropic.Tool = {
  name: 'get_declaration_library',
  description:
    "List the organization's reusable boilerplate declaration blocks (technical chain primers, authentication language) with their paragraph content. Use before drafting background/authentication sections. For a declarant's qualifications, use `get_declarants` instead.",
  input_schema: {
    type: 'object' as const,
    properties: {
      kind: {
        type: 'string',
        enum: ['boilerplate'],
        description: 'Optional filter. Omit to list all blocks.',
      },
    },
    required: [],
  },
};

// ---------- Declarants ----------

export const GET_DECLARANTS_TOOL: Anthropic.Tool = {
  name: 'get_declarants',
  description:
    "List the organization's saved declarants (expert witnesses / affiants) with their profile fields — display name, title, firm, qualifications paragraphs, prior testimony, CV exhibit, rate, and disclosures. Use before drafting a declaration to auto-fill the declarant's qualifications and background.",
  input_schema: {
    type: 'object' as const,
    properties: {},
    required: [],
  },
};

