---
name: graph-mutations
description: Manage trace layers, wallets and transfer groups over MCP, or edit graph data in the in-app script environment
---

# Editing investigation graphs

## Managing trace layers over MCP

An investigation contains independently visible trace layers. Editors can use these MCP tools directly. Send writes to the same trace one at a time and check the result with `get_investigation` using `caseId`, `investigationId` and `includeLayout: true`.

1. When creating an investigation, set `initialTraceName` in `create_investigation` to name the first layer. For an existing layer, find its ID with `get_investigation` and rename it with `update_trace`.
2. Call `create_trace` with `investigationId` and `name` to add a layer. The new layer starts empty, visible and expanded. Optional settings are `visible`, `collapsed` and `color` (#RRGGBB). Set `visible` to false to keep an unfinished layer out of the saved view and exports. Use the returned `traceId` for subsequent edits.
3. Call `update_trace` with `traceId` and any of `name`, `visible`, `collapsed` or `color`. Omitted fields and graph contents stay intact.
4. To show a wallet without any transfers, call `add_trace_wallet` with `traceId`, `chain` and `address`. You can supply `label`, `notes`, `color`, `position` ({x, y} in graph coordinates) and `size` (30–120). If the same wallet already exists in this trace, the tool returns its `nodeId` with `created: false`. Use `update_trace_nodes` for changes.
5. Import supported transactions with `import_transactions`. To show one expandable line for 2–500 transfers, call `create_trace_bundle` with `traceId`, distinct `edgeIds` and optional `label` and `color`. The edges must belong to that trace, share source, destination, chain and asset, and be outside other bundles. Each underlying transfer remains in the graph. Count it once.

The scripts below run only in Daubert’s in-app environment. MCP clients use the registered tools.

## Exporting the graph

Call `export_graph` with `caseId`, `investigationId`, `format` (`png` or `pdf`), and optionally `theme` (`dark` or `light`) and PDF `orientation` (`landscape` or `portrait`). The defaults are dark PNG and landscape for PDF. The renderer uses saved positions, visible traces, colors and labels. Graph dates use UTC. Save pending edits before exporting.

The first block describes the file. Save the PNG image data or the embedded PDF resource blob using the returned filename. The resource URI is an identifier. No public link is created. The connector accepts up to 5,000 visible nodes and edges combined, 16 million rendered pixels and a 5 MB result.

## Editing existing nodes over MCP

Use `get_investigation` with the case ID, investigation ID and `includeLayout: true`. Use `includeNodeColors: true` alone for a smaller response with just node colors added. Match each address to its node ID in the intended trace. Editors can send up to 100 distinct node IDs in one `update_trace_nodes` call.

```json
{
  "traceId": "00000000-0000-4000-8000-000000000001",
  "updates": [
    { "nodeId": "node-1", "label": "Deposit 1", "color": "#10b981", "size": 90, "position": { "x": 0, "y": 120 } },
    { "nodeId": "node-2", "notes": "Matched to the transfer receipt." }
  ]
}
```

Every item must change at least one field. Omit fields you want to preserve. To append a note, include the existing text in the new value. An empty notes string clears it. If any ID is missing from the trace, the entire batch fails. Check the saved values with another graph read.

## Reading Investigation Data from Scripts

Scripts can read investigation and trace data directly from the local API. Auth is handled automatically via an injected `X-Script-Token` — just call the endpoints.

### Read a trace (full data)

```js
const API_URL = process.env.API_URL;
const TRACE_ID = 'TRACE_ID_HERE';

const res = await fetch(`${API_URL}/traces/${TRACE_ID}`);
const trace = await res.json();
const nodes = trace.data.nodes || [];
const edges = trace.data.edges || [];

// Example: sum ETH transactions
const ethTotal = edges
  .filter(e => e.token === 'ETH')
  .reduce((sum, e) => sum + parseFloat(e.amount), 0);
console.log(`Total ETH flow: ${ethTotal}`);
```

### Read an investigation (with all traces)

```js
const res = await fetch(`${API_URL}/investigations/${INVESTIGATION_ID}`);
const inv = await res.json();
// inv.traces[] — IDs and names. Fetch /traces/:id for full data.
```

### When to use scripts vs get_investigation

| Scenario | Use |
|----------|-----|
| Quick look at an address's activity | `get_investigation` with `address` filter |
| Identify patterns or suspicious flows | `get_investigation` with filters |
| Sum amounts, compute balances | Script |
| Generate chart/report from data | Script to compute, then `create_production` |
| Process 100+ edges | Script — data stays server-side |

## Import Endpoint

```
POST {API_URL}/traces/{traceId}/import-transactions
Content-Type: application/json
```

### Request Body

```json
{
  "transactions": [
    {
      "from": "0xSenderAddress",
      "to": "0xReceiverAddress",
      "txHash": "0xTransactionHash",
      "chain": "ethereum",
      "timestamp": "1709500000",
      "amount": "1.5",
      "token": "ETH",
      "blockNumber": 19000000
    }
  ]
}
```

### Fields

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `from` | string | yes | Sender address |
| `to` | string | yes | Receiver address |
| `txHash` | string | yes | Transaction hash |
| `chain` | string | yes | Chain identifier (ethereum, polygon, arbitrum, base, tron, bitcoin, solana, or fiat for bank flows) |
| `timestamp` | string | yes | Unix timestamp (seconds for EVM, milliseconds for Tron) or ISO string (Bitcoin, Solana) |
| `amount` | string | yes | Human-readable amount (already divided by decimals) — **except** Bitcoin rows that carry `utxo` (satoshis) and Solana rows that carry `solana` (raw base units), and fiat rows (cents, with tokenMeta decimals 2; see "Fiat / off-chain flows"). See below. |
| `token` | string | yes | Token symbol (e.g. "ETH", "USDT", "TRX", "BTC", "SOL") |
| `blockNumber` | number | no | Block number |
| `fromLabel` | string | no | Human-readable label for the sender node (e.g. "Wintermute", "Justin Sun") |
| `toLabel` | string | no | Human-readable label for the receiver node |
| `utxo` | object | no | UTXO provenance for Bitcoin rows (inputs/outputs/fee/junction). See the `bitcoin-apis` skill for the full shape and script pattern. |
| `solana` | object | no | Per-transfer Solana provenance (transferIndex, feePayer, kind, mint, decimals, token accounts, spam evidence). See the `solana-apis` skill for the full shape and script pattern. |
| `tokenMeta` | object | no | `{ address, decimals }`; makes `amount` raw smallest units. Required for fiat: `{ "address": "", "decimals": 2 }` |

### Response

```json
{ "added": { "nodes": 3, "edges": 5 } }
```

The endpoint auto-creates wallet nodes for addresses not already in the graph. Deduplication is by `{txHash}-{from}-{to}`, so calling it multiple times with the same data is safe.

**Cross-trace edges are handled automatically.** If an address in the transaction already exists as a node in a *different* trace of the same investigation, the endpoint will link to that existing node instead of creating a duplicate, and mark the edge as `crossTrace: true`. This means you can create connections between nodes in different traces simply by importing the transaction into either trace — no special handling needed.

## Native Currency Tokens

| Chain | Token Symbol |
|-------|-------------|
| Ethereum | ETH |
| Polygon | MATIC |
| Arbitrum | ETH |
| Base | ETH |
| Tron | TRX |
| Bitcoin | BTC (8 decimals) |
| Solana | SOL (9 decimals) |

For ERC-20/TRC-20/SPL tokens, use the token symbol from the API response (e.g. "USDT", "USDC").

**Bitcoin and Solana are the exceptions to the "amount is human-readable" rule above.** Rows that carry a `utxo` block (Bitcoin — see `bitcoin-apis` skill) or a `solana` block (Solana — see `solana-apis` skill) use raw base units for `amount`: **satoshis** for Bitcoin (matching what Esplora returns natively), **lamports** for native SOL or **raw token units** (× 10^decimals) for SPL tokens. Only a **bare** Bitcoin or Solana row (no `utxo`/`solana` block) uses decimal BTC (÷ 10^8) or decimal SOL/SPL amounts, like every other chain's `amount`. Don't mix conventions within one import call.

### Bitcoin import example

```js
const transactions = [{
  from: 'bc1qSENDER...',
  to: 'bc1qRECEIVER...',
  txHash: 'abcd...',
  chain: 'bitcoin',
  timestamp: '2025-03-18T00:00:00Z',
  amount: '4998640',       // satoshis, not BTC
  token: 'BTC',
  utxo: {
    inputs: [{ address: 'bc1qSENDER...', value: '5000000', prevTxid: '...', prevVout: 0, scriptType: 'v0_p2wpkh' }],
    outputs: [{ address: 'bc1qRECEIVER...', value: '4998640', index: 0, scriptType: 'v0_p2wpkh' }],
    fee: '1360',
  },
}];
```

See the `bitcoin-apis` skill for fetching Esplora data, the full `utxo` schema, and when to set `utxo.junction: true` (high fan-in/out transactions that can't be drawn as a plain address→address edge).

### Solana import example

```js
const transactions = [{
  from: 'SoLSENDERaddress11111111111111111111111111',
  to: 'SoLRECEIVERaddress111111111111111111111111',
  txHash: '5abc...signature',
  chain: 'solana',
  timestamp: '2025-03-18T00:00:00Z',
  amount: '1500000',       // raw token units, not decimal (USDC has 6 decimals)
  token: 'USDC',
  solana: {
    transferIndex: 1,
    feePayer: 'SoLSENDERaddress11111111111111111111111111',
    kind: 'spl',
    mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
    decimals: 6,
    fromTokenAccount: 'ATASENDER11111111111111111111111111111111',
    toTokenAccount: 'ATARECEIVER1111111111111111111111111111111',
    type: 'TRANSFER',
    source: 'SYSTEM_PROGRAM',
    slot: 250000000,
  },
}];
```

See the `solana-apis` skill for fetching Helius data, the full `solana` schema, `transferIndex` as edge identity, and the spam-evidence semantics (flagged, never hidden).

## Script Pattern

```js
const API_URL = process.env.API_URL;
const TRACE_ID = 'TRACE_ID_HERE'; // from get_investigation

// 1. Fetch transactions from Etherscan — apikey is injected automatically by the bridge
const qs = new URLSearchParams({
  chainid: '1', module: 'account', action: 'txlist',
  address: '0xTARGET', page: '1', offset: '100', sort: 'desc',
});
const res = await fetch(`https://api.etherscan.io/v2/api?${qs}`);
const json = await res.json();
const txns = json.result;

// 2. Map to import format (fromLabel/toLabel are optional — set when you know the identity)
const transactions = txns.map(tx => ({
  from: tx.from,
  to: tx.to,
  txHash: tx.hash,
  chain: 'ethereum',
  timestamp: tx.timeStamp,
  amount: (Number(tx.value) / 1e18).toString(),
  token: 'ETH',
  blockNumber: Number(tx.blockNumber),
  // fromLabel: 'Wintermute',  // optional — labels the sender node on creation
  // toLabel: 'Justin Sun',    // optional — labels the receiver node on creation
}));

// 3. POST to import endpoint
const importRes = await fetch(`${API_URL}/traces/${TRACE_ID}/import-transactions`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ transactions }),
});
const result = await importRes.json();
console.log(`Imported: ${result.added.nodes} nodes, ${result.added.edges} edges`);
```

## Fiat / off-chain flows

Bank wires and other off-chain money movements are first-class graph edges on the `fiat` chain. Use this when building a graph from bank records (statements, wire confirmations) instead of blockchain data.

- If the case has no investigation yet, call the `create_investigation` tool first (it is a tool call, not a script). It returns `{ investigationId, name, traces: [{ traceId, name }] }`. Use the returned `traceId` as `TRACE_ID` in your script.
- Import wires through the same `POST {API_URL}/traces/{traceId}/import-transactions` endpoint, with these fields:
  * `chain`: `'fiat'`
  * `from` / `to`: account identifiers, exact case preserved (e.g. `'WESTLAND-TRUST-4417'`)
  * `txHash`: the wire reference. It must be unique per wire, because edges dedupe on `txHash` + `from` + `to`.
  * `timestamp`: ISO 8601 string
  * `amount`: string in cents (minor units), e.g. `'65000000'` for $650,000.00
  * `token`: `'USD'` (or another ISO currency code)
  * `tokenMeta`: `{ "address": "", "decimals": 2 }`
  * `fromLabel` / `toLabel`: always set, naming the account holder and bank

```json
{
  "transactions": [
    {
      "from": "WESTLAND-TRUST-4417",
      "to": "QUANTUM-EXCH-9921",
      "txHash": "FW2505020031",
      "chain": "fiat",
      "timestamp": "2025-05-02T00:00:00Z",
      "amount": "65000000",
      "token": "USD",
      "tokenMeta": { "address": "", "decimals": 2 },
      "fromLabel": "Westland Capital LLC Client Trust (First Meridian Bank)",
      "toLabel": "Quantum Exchange Ltd."
    }
  ]
}
```

Fiat nodes cannot be fetched from any provider or classified, and their identifiers are not shape-validated. Never call blockchain fetch tools or scripts (Etherscan, Tronscan, Esplora, Helius) for them.

## Create a Group

Groups visually cluster nodes within a trace. Use `get_investigation` to find node IDs first.

```
POST {API_URL}/traces/{traceId}/groups
Content-Type: application/json
```

```json
{
  "name": "Tron Foundation Wallets",
  "color": "#f59e0b",
  "collapsed": false,
  "nodeIds": ["existing-node-id-1", "existing-node-id-2"],
  "newNodes": [
    { "address": "0xABC123...", "chain": "ethereum", "label": "Justin Sun" },
    { "address": "TRX789...", "chain": "tron", "label": "Tron Reserve", "color": "#f59e0b" }
  ]
}
```

| Field | Required | Description |
|-------|----------|-------------|
| `name` | yes | Display name for the group |
| `nodeIds` | no | IDs of existing nodes to include in the group |
| `newNodes` | no | New wallet nodes to create and add to the group in one step |
| `color` | no | Hex color for the group border/background |
| `collapsed` | no | Start collapsed (default false) |

**`newNodes` fields:**

| Field | Required | Description |
|-------|----------|-------------|
| `address` | yes | Wallet address |
| `chain` | yes | Chain (ethereum, polygon, arbitrum, base, tron, bitcoin, solana, fiat) |
| `label` | no | Human-readable name (e.g. "Justin Sun") |
| `color` | no | Hex color |
| `shape` | no | `"ellipse"` (default), `"rectangle"`, `"roundrectangle"`, `"diamond"`, `"hexagon"`, `"triangle"` |
| `notes` | no | Notes |

If a `newNodes` address already exists in the trace, it's added to the group without creating a duplicate. You can use `nodeIds`, `newNodes`, or both together.

Returns the group object including its `id` and final `nodeIds` list.

## Update a Group

```
PATCH {API_URL}/traces/{traceId}/groups/{groupId}
Content-Type: application/json
```

All fields optional:

```json
{ "name": "New Name", "color": "#10b981", "collapsed": true }
```

## Delete a Group

```
DELETE {API_URL}/traces/{traceId}/groups/{groupId}
```

Returns `204 No Content`. Nodes that were in the group are preserved — only the grouping is removed.

## Edit a Node

```
PATCH {API_URL}/traces/{traceId}/nodes/{nodeId}
Content-Type: application/json
```

All fields optional — only send what you want to change:

```json
{
  "label": "Justin Sun",
  "color": "#f59e0b",
  "size": 60,
  "shape": "diamond",
  "notes": "Tron founder",
  "tags": ["person", "exchange"]
}
```

| Field | Description |
|-------|-------------|
| `label` | Display name |
| `color` | Hex color |
| `size` | Node size (default ~40) |
| `shape` | `"ellipse"` (default/circle), `"rectangle"`, `"roundrectangle"`, `"diamond"`, `"hexagon"`, `"triangle"` |
| `notes` | Free-text notes |
| `tags` | Array of tag strings |

Returns the updated node object. The `nodeId` comes from `get_investigation`.

## Edit an Edge

```
PATCH {API_URL}/traces/{traceId}/edges/{edgeId}
Content-Type: application/json
```

All fields optional — only send what you want to change:

```json
{
  "label": "Suspicious transfer",
  "color": "#ef4444",
  "lineStyle": "dashed",
  "notes": "Possible layering step — funds moved within 2 hours of receipt",
  "tags": ["suspicious", "layering"]
}
```

| Field | Description |
|-------|-------------|
| `label` | Display name shown on the edge (free text; overrides amount+token display) |
| `color` | Hex color for the edge line |
| `lineStyle` | `"solid"` (default), `"dashed"`, or `"dotted"` |
| `timestamp` | ISO 8601 string or unix seconds string e.g. `"1742317655"` or `"2025-03-18T00:00:00Z"` |
| `notes` | Free-text notes about this transaction |
| `tags` | Array of tag strings |

Returns the updated edge object. The `edgeId` comes from `get_investigation`.

## Delete an Edge

```
DELETE {API_URL}/traces/{traceId}/edges/{edgeId}
```

Returns `204 No Content`. Also removes the edge from any edge bundles that reference it (and deletes the bundle entirely if it becomes empty).

## Delete a Node

```
DELETE {API_URL}/traces/{traceId}/nodes/{nodeId}
```

Returns `204 No Content`. Also removes all edges connected to that node within the trace.

## List Edge Bundles

```
GET {API_URL}/traces/{traceId}/bundles
```

Returns an array of edge bundle objects for the trace. Each bundle has `id`, `traceId`, `fromNodeId`, `toNodeId`, `token`, `collapsed`, `edgeIds[]`, optional `color`, and optional `label`. Use this to discover bundle IDs before updating or deleting them.

## Create an Edge Bundle

```
POST {API_URL}/traces/{traceId}/bundles
```

Body:

```json
{
  "fromNodeId": "<node-id>",
  "toNodeId": "<node-id>",
  "token": "USDC",
  "edgeIds": ["<edge-id>", "<edge-id>", ...],
  "collapsed": false,
  "color": "#10b981",
  "label": "Aave deposits (May 2024)"
}
```

Returns the created bundle (with server-generated `id`). `fromNodeId`, `toNodeId`, `token`, and `edgeIds` are required; `collapsed` defaults to `false`; `color` and `label` are optional. When `label` is set it overrides the auto-generated `<total> <token> (<n>)` rendered on the graph — useful for naming a bundle after what it represents (e.g. "Aave deposits", "Refunds Q2").

Validation is **investigation-scoped**, not trace-scoped: `fromNodeId`, `toNodeId`, and every entry in `edgeIds` must exist somewhere in the parent investigation, but they don't have to live in the same trace as the bundle. This matches the UI, where bundles routinely span traces (e.g. an edge in trace A whose `to` node lives in trace B can be bundled with other A→B edges, with the bundle stored in either trace). Choose the bundle's `traceId` to match where the source edges live (use the trace of `edgeIds[0]`). The call returns `404` only if a node/edge ID isn't found anywhere in the investigation.

Use this to declutter a graph that has many edges between the same two nodes (e.g. 20 USDC transfers from Wallet A to Exchange B over time): bundle them into a single visual edge that the user can expand. Get the trace via `GET /traces/{traceId}` to find candidate `edgeIds`.

## Update an Edge Bundle

```
PATCH {API_URL}/traces/{traceId}/bundles/{bundleId}
```

Body: any subset of `{ fromNodeId, toNodeId, token, edgeIds, collapsed, color, label }`. Same validation as create when those fields are present. Returns the updated bundle. Common uses: toggle `collapsed`, change `color`, set/clear `label`, or extend `edgeIds` after importing more transactions. To clear a label, pass `"label": ""` (empty string clears it; omit the field to leave it unchanged).

## Delete an Edge Bundle

```
DELETE {API_URL}/traces/{traceId}/bundles/{bundleId}
```

Returns `204 No Content`. Removes only the bundle metadata — the underlying edges are preserved. Use this to clean up broken, duplicate, or unwanted bundles without losing transaction data.

## Tips

- Use `get_investigation` first to find the `traceId` for the target trace. If the case has no investigation (or the data is bank records, not blockchain), see "Fiat / off-chain flows" above.
- Deduplication is built in — safe to import overlapping data.
- For large datasets (hundreds of transactions), batch into chunks of ~100 per POST call.
- Load the `etherscan-apis`, `tronscan-apis`, `bitcoin-apis`, or `solana-apis` skill for exact endpoint formats on each chain family.
- For token transfers, use `account/tokentx` and map `tokenSymbol` to the `token` field.
- Convert wei/sun to human-readable amounts before importing (÷ 10^decimals).
