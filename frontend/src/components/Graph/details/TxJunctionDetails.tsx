import type { Trace, UtxoContext, WalletNode } from '@/types/investigation';
import { CopyButton } from '@/components/Common/CopyButton';
import { confirmationLabel, truncateMiddle, warningLabel } from '@/utils/utxoDisplay';
import { ChangeBadge } from './UtxoBreakdown';

// Keep the ledger exact even when a total is over 1,000 BTC or includes a single satoshi.
function btc(values: string[]) {
  if (!values.length || values.some(v => !/^\d+$/.test(v))) return 'Unavailable';
  const sats = values.reduce((sum, value) => sum + BigInt(value), BigInt(0));
  const unit = BigInt(100000000);
  const fraction = (sats % unit).toString().padStart(8, '0').replace(/0+$/, '');
  return (sats / unit).toLocaleString('en-US') + (fraction ? '.' + fraction : '') + ' BTC';
}

type Row = {
  index: number;
  address: string | null;
  value: string;
  wallet?: WalletNode;
  coinbase?: boolean;
  opReturn?: boolean;
  change?: boolean;
  changeEvidence?: string[];
};

// A repeated address can have several outputs. Bind the label to the exact
// leg, and never infer a hidden endpoint from a similar amount or address.
function ledgerRows(node: WalletNode, utxo: UtxoContext, traces: Trace[]) {
  const wallets = new Map<string, WalletNode>();
  const inputs = new Map<number, string>();
  const outputs = new Map<number, string>();
  for (const trace of traces) {
    for (const wallet of trace.nodes) {
      if (wallet.chain === 'bitcoin' && wallet.kind !== 'txJunction') wallets.set(wallet.id, wallet);
    }
    for (const edge of trace.edges) {
      const leg = edge.utxo;
      if (!leg || edge.txHash !== node.address) continue;
      if (edge.to === node.id && leg.legType === 'input' && leg.legIndex != null) {
        inputs.set(leg.legIndex, edge.from);
      }
      if (edge.from === node.id && leg.legType === 'output' && leg.vout != null) {
        outputs.set(leg.vout, edge.to);
      }
    }
  }
  function match(id: string | undefined, address: string | null) {
    const wallet = id && wallets.get(id);
    return address && wallet && wallet.address === address ? wallet : undefined;
  }
  return {
    inputs: (utxo.inputs ?? []).map((row, index) => ({
      ...row, index, wallet: match(inputs.get(index), row.address),
    })),
    outputs: (utxo.outputs ?? []).map((row, i) => {
      const index = row.index ?? i;
      return { ...row, index, wallet: match(outputs.get(index), row.address) };
    }),
  };
}

function LedgerRow({ row, scoped }: { row: Row; scoped: boolean }) {
  const { wallet, address } = row;
  const name = wallet?.label && wallet.label !== address ? wallet.label : undefined;
  const endpoint = row.coinbase ? 'Coinbase' : row.opReturn ? 'OP_RETURN'
    : address ? truncateMiddle(address) : scoped ? 'Outside trace' : 'Address unavailable';
  return (
    <li className="flex items-center gap-2 px-2 py-1.5 text-xs tabular-nums">
      <span className="min-w-5 text-right text-[10px] text-canvas-muted">#{row.index}</span>
      <div className="min-w-0 flex-1" title={address ?? undefined}>
        {name && <div className="truncate font-medium" title={name}>{name}</div>}
        <span className={address ? 'font-mono text-[11px] text-canvas-muted' : 'text-canvas-muted'}>{endpoint}</span>
      </div>
      {row.change && <ChangeBadge evidence={row.changeEvidence} />}
      <span className="shrink-0 font-medium">{row.coinbase ? 'New coins' : btc([row.value])}</span>
    </li>
  );
}

function LedgerSection({ title, rows, scoped }: { title: string; rows: Row[]; scoped: boolean }) {
  if (!rows.length) return null;
  const linked = rows.filter(row => row.wallet);
  const first = linked.length ? linked : rows;
  const visible = first.slice(0, 5);
  const rest = linked.length ? [...first.slice(5), ...rows.filter(row => !row.wallet)] : rows.slice(5);
  const partial = linked.length > 0 && linked.length < rows.length;
  const total = first.some(row => row.coinbase) ? null : btc(first.map(row => row.value));
  const renderRow = (row: Row) => <LedgerRow key={row.index} row={row} scoped={scoped} />;
  return (
    <section className="space-y-1">
      <h4 className="flex flex-wrap items-baseline justify-between gap-x-2 text-xs font-semibold">
        <span>{title} {partial ? `on graph · ${linked.length} of ${rows.length}` : `· ${rows.length}`}</span>
        <span className="tabular-nums">{total}</span>
      </h4>
      <div className="rounded-lg bg-canvas-fill">
        <ul className="divide-y divide-canvas-line">{visible.map(renderRow)}</ul>
        {rest.length > 0 && (
          <details className="border-t border-canvas-line">
            <summary className="cursor-pointer px-3 py-2 text-xs text-accent">
              {rest.length} more {rest.length === 1 ? title.toLowerCase().slice(0, -1) : title.toLowerCase()}
              {!rest.some(row => row.coinbase) && ` · ${btc(rest.map(row => row.value))}`}
            </summary>
            <ul className="divide-y divide-canvas-line">{rest.map(renderRow)}</ul>
          </details>
        )}
      </div>
    </section>
  );
}

export function TxJunctionDetails({ node, traces }: { node: WalletNode; traces: Trace[] }) {
  const utxo = node.utxoTx;
  const ledger = utxo && ledgerRows(node, utxo, traces);
  const warnings = utxo?.warnings ?? [];
  const scoped = warnings.some(w => w.startsWith('Scoped view ·'));
  const otherWarnings = warnings.filter(w => w !== 'multi-input' && !w.startsWith('Scoped view ·'));
  const status = utxo && confirmationLabel(utxo.confirmed, utxo.blockHeight);
  const txid = truncateMiddle(node.address, 10, 8);
  return (
    <div className="space-y-3">
      {utxo && ledger ? (
        <>
          <div>
            <div className="flex flex-wrap items-baseline justify-between gap-x-2">
              <span className="text-xl font-semibold tabular-nums">{btc(ledger.outputs.map(row => row.value))}</span>
              <span className="text-xs text-canvas-muted">{node.label}</span>
            </div>
            <div className="flex flex-wrap justify-between gap-x-2 text-xs text-canvas-muted">
              {status && <span>{status}</span>}
              {utxo.fee && <span>Fee {btc([utxo.fee])}</span>}
            </div>
          </div>
          {otherWarnings.map((warning, i) => (
            <p key={i} className="rounded-md bg-amber-500/10 px-2 py-1 text-xs text-amber-300 break-words">
              {warningLabel(warning)}
            </p>
          ))}
          <LedgerSection title="Inputs" rows={ledger.inputs} scoped={scoped} />
          <LedgerSection title="Outputs" rows={ledger.outputs} scoped={scoped} />
          {(ledger.inputs.length > 1 || scoped) && (
            <p className="text-xs leading-relaxed text-canvas-muted">
              {ledger.inputs.length > 1 && 'Inputs are pooled. Bitcoin does not link each input to a specific output. '}
              {scoped && 'Addresses outside this trace are omitted. Totals include all amounts.'}
            </p>
          )}
        </>
      ) : <p className="text-sm font-semibold">{node.label}</p>}
      <div className="flex flex-wrap items-center gap-2 border-t border-canvas-line pt-2 text-xs">
        <span className="mr-auto text-canvas-muted">Transaction ID</span>
        {node.explorerUrl ? (
          <a href={node.explorerUrl} target="_blank" rel="noopener noreferrer"
            title={node.address} className="font-mono text-accent underline underline-offset-2">{txid}</a>
        ) : <span title={node.address} className="font-mono">{txid}</span>}
        <CopyButton text={node.address} title="Copy full transaction ID" className="p-1 text-canvas-muted hover:text-canvas-ink" />
      </div>
    </div>
  );
}
