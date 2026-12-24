'use client';

import { useEffect, useRef, useState } from 'react';
import { FaArrowRotateRight, FaDownload, FaMagnifyingGlassMinus, FaMagnifyingGlassPlus, FaSpinner, FaXmark } from 'react-icons/fa6';
import { apiClient, type DataRoomFile } from '@/lib/api-client';
import type { DocumentPreview, Sheet } from '@/lib/preview-document';

type Preview = DocumentPreview | { kind: 'pdf'; url: string } | { kind: 'image'; url: string };
type Workbook = Extract<Preview, { kind: 'workbook' }>;

const formats = {
  pdf: 'pdf', xlsx: 'xlsx', xlsm: 'xlsx', docx: 'docx', pptx: 'pptx',
  csv: 'csv', tsv: 'tsv', txt: 'text', md: 'text', log: 'text', json: 'text', xml: 'text',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
  webp: 'image/webp', bmp: 'image/bmp', avif: 'image/avif',
} as const;

function fileType(file: DataRoomFile) {
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  if (Object.hasOwn(formats, ext)) return formats[ext as keyof typeof formats];
  const mime = file.mimeType?.split(';')[0]?.toLowerCase();
  if (mime === 'application/pdf') return 'pdf';
  if (mime === 'text/csv') return 'csv';
  if (mime === 'text/tab-separated-values') return 'tsv';
  if (mime?.startsWith('text/')) return 'text';
  if (mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet') return 'xlsx';
  return Object.values(formats).find(v => v.startsWith('image/') && v === mime);
}

const button = 'rounded-lg p-2 text-ink-muted hover:text-brand-ink hover:bg-surface-raised disabled:opacity-40';

function columnName(index: number): string {
  return (index >= 26 ? columnName(Math.floor(index / 26) - 1) : '') + String.fromCharCode(65 + index % 26);
}

function SheetTable({ sheet, name }: { sheet: Sheet; name: string }) {
  const [page, setPage] = useState(0);
  const perPage = 200;
  const first = perPage * page;
  const end = Math.min(sheet.rows.length, first + perPage);
  const headers = Array.from({ length: sheet.columns }, (_, i) => columnName(i));
  const heading = 'border-b border-r border-line-strong bg-surface-raised text-ink-muted text-center text-xs font-medium px-3 py-2';
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 border-b border-line-strong px-4 py-2 text-xs text-ink-muted">
        <span>{sheet.rows.length ? `Rows ${first + 1}–${end} of ${sheet.rows.length} · ${sheet.columns} columns` : 'Empty worksheet'}</span>
        {sheet.limited && <strong className="text-amber-700">Partial preview. Download for all data.</strong>}
        {sheet.rows.length > perPage && (
          <div className="ml-auto flex items-center">
            <button className={button} disabled={!page} onClick={() => setPage(page - 1)}>Previous rows</button>
            <button className={button} disabled={end >= sheet.rows.length} onClick={() => setPage(page + 1)}>Next rows</button>
          </div>
        )}
      </div>
      <div key={page} className="flex-1 min-h-0 overflow-auto overscroll-contain bg-surface" tabIndex={0} aria-label={name}>
        {sheet.columns > 0 && (
          <table aria-label={name} className="min-w-full border-separate border-spacing-0 text-left text-sm tabular-nums">
            <thead className="sticky top-0 z-10">
              <tr>
                <th className={`sticky left-0 z-10 ${heading}`}>#</th>
                {headers.map(col => <th key={col} scope="col" className={heading}>{col}</th>)}
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: end - first }, (_, i) => (
                <tr key={i} className="align-top even:bg-surface-panel/50 hover:bg-brand/5">
                  <th scope="row" className={`sticky left-0 ${heading}`}>{first + i + 1}</th>
                  {headers.map((col, j) => (
                    <td key={col} className="min-w-24 max-w-sm whitespace-pre-wrap [overflow-wrap:anywhere] border-b border-r border-line px-3 py-2">
                      {sheet.rows[first + i]?.[j]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}

function WorkbookView({ book }: { book: Workbook }) {
  const [index, setIndex] = useState(0);
  function readSheet(i: number) {
    try { return book.sheet(i); } catch { return null; }
  }
  const [sheet, setSheet] = useState<Sheet | null>(() => readSheet(0));
  return (
    <>
      <nav aria-label="Worksheets" className="flex shrink-0 overflow-x-auto border-b border-line-strong bg-surface-panel px-2">
        {book.names.map((name, i) => (
          <button
            key={i}
            aria-pressed={index === i}
            className={`shrink-0 border-b-2 px-4 py-3 text-sm font-medium ${index === i ? 'border-brand-ink text-brand-ink bg-surface' : 'border-transparent text-ink-muted hover:bg-surface-raised'}`}
            onClick={() => {
              setIndex(i);
              setSheet(readSheet(i));
            }}
          >{name}</button>
        ))}
      </nav>
      {sheet ? <SheetTable key={index} sheet={sheet} name={book.names[index]} /> : (
        <p role="alert" className="m-auto p-6">This worksheet cannot be previewed. Download the original to view it.</p>
      )}
    </>
  );
}

function ImageView({ url, name }: { url: string; name: string }) {
  const [zoom, setZoom] = useState(1);
  const [failed, setFailed] = useState(false);
  if (failed) return <p role="alert" className="m-auto">This image could not be displayed.</p>;
  return (
    <>
      <div className="flex-1 min-h-0 overflow-auto bg-surface-raised">
        {/* Only raster images are assigned a local object URL. */}
        <img src={url} alt={name} onError={() => setFailed(true)} className="object-contain max-w-none"
          style={{ width: `${zoom * 100}%`, height: `${zoom * 100}%` }} />
      </div>
      <div className="flex justify-center gap-2 border-t border-line-strong p-1">
        <button className={button} aria-label="Zoom out" disabled={zoom <= 1} onClick={() => setZoom(zoom - 0.5)}><FaMagnifyingGlassMinus /></button>
        <button className={`${button} text-xs`} onClick={() => setZoom(1)}>Fit image</button>
        <button className={button} aria-label="Zoom in" disabled={zoom >= 4} onClick={() => setZoom(zoom + 0.5)}><FaMagnifyingGlassPlus /></button>
      </div>
    </>
  );
}

interface Props {
  file: DataRoomFile;
  caseId: string;
  size: string;
  onClose: () => void;
}

export function FilePreview({ file, caseId, size, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState('');
  const [downloadError, setDownloadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const type = fileType(file);
  const limit = type === 'pdf' || type?.startsWith('image/') ? 64 : type === 'xlsx' || type === 'docx' || type === 'pptx' ? 16 : 5;
  const available = type && Number(file.size) <= limit * 1024 * 1024;

  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);

  useEffect(() => {
    if (!available || !type) return;
    let url: string | undefined;
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      const blob = await apiClient.dataRoomPreview(caseId, file.id, limit * 1024 * 1024, signal);
      if (signal.aborted) return;
      if (!blob.size) throw new Error('Empty file');
      if (type === 'pdf' || type?.startsWith('image/')) {
        // Never navigate the browser to the uploaded MIME type (e.g. HTML or SVG).
        if (type === 'pdf' && await blob.slice(0, 5).text() !== '%PDF-') throw new Error('Invalid PDF');
        if (signal.aborted) return;
        url = URL.createObjectURL(blob.slice(0, blob.size, type === 'pdf' ? 'application/pdf' : type));
        setPreview({ kind: type === 'pdf' ? 'pdf' : 'image', url });
        return;
      }
      if (type === 'text') {
        const text = await blob.text();
        if (!signal.aborted) setPreview({ kind: 'text', text });
        return;
      }
      const { delimited, officePreview } = await import('@/lib/preview-document');
      const doc = type === 'csv' || type === 'tsv'
        ? delimited(await blob.text(), type === 'tsv')
        : officePreview(new Uint8Array(await blob.arrayBuffer()), type as 'xlsx' | 'docx' | 'pptx');
      if (signal.aborted) return;
      setPreview(doc);
    }
    load().catch(() => {
      if (!signal.aborted) setError('Preview unavailable. The file may be protected, too large, or unreadable.');
    });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [available, type, caseId, file.id, limit, attempt]);

  return (
    <dialog ref={dialog} aria-labelledby="file-preview-title" onCancel={onClose}
      onClick={e => { if (e.target === e.currentTarget) onClose(); }}
      className="m-auto h-[92dvh] w-[96vw] max-w-[1700px] overflow-hidden rounded-2xl border border-line-strong bg-surface p-0 text-ink shadow-2xl backdrop:bg-black/60">
      <div className="flex h-full min-h-0 flex-col">
        <header className="flex items-center gap-3 border-b border-line-strong px-4 py-3">
          <div className="min-w-0 flex-1">
            <h2 id="file-preview-title" className="truncate text-base font-semibold" title={file.name}>{file.name}</h2>
            <p className="text-xs text-ink-muted">{size} · Read-only {type === 'docx' || type === 'pptx' ? 'text' : type === 'xlsx' ? 'values' : ''} preview</p>
          </div>
          <button className={`${button} flex items-center gap-2 text-sm`} onClick={async () => {
            setDownloadError(false);
            try { await apiClient.dataRoomDownload(caseId, file.id, file.name); } catch { setDownloadError(true); }
          }}><FaDownload /> Download original</button>
          <button autoFocus className={button} onClick={onClose} aria-label="Close preview"><FaXmark /></button>
        </header>
        {downloadError && <p role="alert" className="px-4 py-2 text-sm text-redline">Download failed. Try again.</p>}
        {!available ? (
          <p className="m-auto p-6 text-center text-ink-muted">{type ? `Preview is limited to ${limit} MB for this file type.` : 'This file type has no preview.'} Download the original to view it.</p>
        ) : error ? (
          <div role="alert" className="m-auto p-6 text-center">
            <p>{error}</p>
            <button className={`${button} mx-auto mt-2 flex items-center gap-2 text-sm`} onClick={() => { setError(''); setAttempt(a => a + 1); }}>
              <FaArrowRotateRight /> Try again
            </button>
          </div>
        ) : !preview ? (
          <div role="status" className="m-auto flex items-center gap-2 text-sm text-ink-muted"><FaSpinner className="animate-spin" /> Opening preview…</div>
        ) : preview.kind === 'pdf' ? (
          <iframe className="w-full flex-1 border-0" title={file.name} src={preview.url} />
        ) : preview.kind === 'image' ? (
          <ImageView url={preview.url} name={file.name} />
        ) : preview.kind === 'workbook' ? (
          <WorkbookView book={preview} />
        ) : (
          <div className="flex-1 overflow-auto overscroll-contain bg-surface-raised p-4" tabIndex={0}>
            <article className="mx-auto min-h-full max-w-4xl whitespace-pre-wrap break-words rounded-lg border border-line bg-surface p-6 leading-relaxed sm:p-10">{preview.text}</article>
          </div>
        )}
      </div>
    </dialog>
  );
}
