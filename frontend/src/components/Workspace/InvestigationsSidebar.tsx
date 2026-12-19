'use client';

import { useState, useEffect, useCallback } from 'react';
import { Eye, EyeSlash } from '@phosphor-icons/react';
import {
  FaPen, FaChevronRight, FaChevronDown, FaArrowLeft,
  FaFileLines, FaChartLine, FaTable, FaTableList, FaFileSignature, FaGear, FaPlus, FaFolder, FaClockRotateLeft,
} from 'react-icons/fa6';

const PRODUCTION_TYPE_ORDER = ['report', 'table', 'chart', 'chronology', 'declaration'] as const;
const PRODUCTION_TYPE_LABEL: Record<string, string> = {
  report: 'Reports',
  table: 'Tables',
  chart: 'Charts',
  chronology: 'Chronologies',
  declaration: 'Declarations',
};
const PRODUCTION_TYPE_ICONS: Record<string, React.ReactNode> = {
  report: <FaFileLines className="w-3 h-3" />,
  chart: <FaChartLine className="w-3 h-3" />,
  table: <FaTable className="w-3 h-3" />,
  chronology: <FaTableList className="w-3 h-3" />,
  declaration: <FaFileSignature className="w-3 h-3" />,
};
import { useRouter, usePathname, useSearchParams } from 'next/navigation';
import { apiClient, type Investigation } from '@/lib/api-client';
import type { Trace } from '@/types/investigation';
import { Button, IconButton, Kicker } from '@/components/ui';
import { ScriptsPanel } from './ScriptsPanel';
import { ExhibitBuilder } from '../Productions/ExhibitBuilder';
import { useCaseContext } from '@/contexts/CaseContext';

interface InvestigationsSidebarProps {
  caseId: string;
}

export function InvestigationsSidebar({ caseId }: InvestigationsSidebarProps) {
  const router = useRouter();
  const pathname = usePathname();
  const ctx = useCaseContext();

  const {
    activeInvestigationId,
    traces,
    selectedTraceId,
    onAddTrace,
    onSelectTrace,
    onToggleVisibility,
    onToggleCollapsed,
    scriptRuns,
    selectedScriptRunId,
    onSelectScriptRun,
    onEditInvestigation,
  } = ctx.sidebar;

  const { productions, investigationsVersion, viewerRole } = ctx;
  const canMutate = viewerRole === 'owner' || viewerRole === 'editor';
  const canManageCase = viewerRole === 'owner';
  const searchParams = useSearchParams();
  const onInvestigationsRoute = !!pathname?.startsWith(`/cases/${caseId}/investigations`);
  const onProductionsRoute = !!pathname?.startsWith(`/cases/${caseId}/productions`);
  const selectedProductionId = onProductionsRoute ? searchParams?.get('id') ?? null : null;

  const [caseName, setCaseName] = useState('');
  const [exhibitOpen, setExhibitOpen] = useState(false);
  const [investigations, setInvestigations] = useState<Investigation[]>([]);
  const [collapsedInvs, setCollapsedInvs] = useState<Set<string>>(new Set());

  const toggleInv = (invId: string) => {
    setCollapsedInvs((prev) => {
      const next = new Set(prev);
      if (next.has(invId)) next.delete(invId);
      else next.add(invId);
      return next;
    });
  };

  const loadInvestigations = useCallback(async () => {
    try {
      const c = await apiClient.getCase(caseId);
      setCaseName(c.name);
      setInvestigations(c.investigations || []);
    } catch (err) {
      console.error('Failed to load case:', err);
    }
  }, [caseId]);

  useEffect(() => {
    loadInvestigations();
  }, [loadInvestigations, investigationsVersion]);


  const handleSelectInvestigation = useCallback((inv: Investigation) => {
    router.push(`/cases/${caseId}/investigations?inv=${inv.id}`);
  }, [router, caseId]);

  return (
    <div className="w-full bg-surface-panel border-r border-line flex flex-col h-full overflow-hidden">
      {/* Case header with back button */}
      <div className="h-12 px-2 border-b border-line flex items-center gap-1.5 shrink-0">
        <IconButton
          onClick={() => router.push('/')}
          title="Back to cases"
          aria-label="Back to cases"
          className="h-8 w-8 shrink-0"
        >
          <FaArrowLeft size={12} />
        </IconButton>
        <p className="text-sm font-medium text-ink truncate min-w-0 flex-1">
          {caseName || 'Loading...'}
        </p>
      </div>

      {/* Investigation header */}
      <div className="px-3 py-2 flex items-center justify-between border-b border-line">
        <Kicker index={1}>Investigations</Kicker>
        {canMutate && (
          <button
            onClick={() => ctx.openNewPrimary('investigation')}
            className="text-ink-faint hover:text-ink text-sm transition-colors"
            title="New investigation"
          >
            +
          </button>
        )}
      </div>

      {/* Investigation list */}
      <div className="flex-1 overflow-y-auto">
        {investigations.map((inv) => {
          const isActive = activeInvestigationId === inv.id && onInvestigationsRoute;
          const isInvCollapsed = collapsedInvs.has(inv.id);
          return (
            <div key={inv.id}>
              <div
                onClick={() => {
                  handleSelectInvestigation(inv);
                  // Always expand when clicking the row
                  setCollapsedInvs((prev) => {
                    const next = new Set(prev);
                    next.delete(inv.id);
                    return next;
                  });
                }}
                className={`flex items-center group mx-2 px-2 py-1.5 rounded-lg cursor-pointer text-sm transition-colors ${
                  isActive
                    ? 'bg-surface border border-line-strong text-ink'
                    : 'text-ink-muted hover:bg-surface-raised'
                }`}
              >
                <button
                  onClick={(e) => { e.stopPropagation(); if (isActive && traces) toggleInv(inv.id); }}
                  className={`mr-1 shrink-0 transition-colors ${isActive && traces ? 'text-ink-faint hover:text-ink-muted' : 'text-ink-faint/60'}`}
                >
                  {isActive && traces && !isInvCollapsed
                    ? <FaChevronDown size={9} />
                    : <FaChevronRight size={9} />}
                </button>
                <span className="truncate flex-1 text-sm font-medium">{inv.name}</span>
                {canMutate && (
                  <button
                    onClick={(e) => { e.stopPropagation(); onEditInvestigation?.(inv); }}
                    className="px-0.5 text-ink-faint hover:text-ink opacity-0 group-hover:opacity-100 transition-opacity"
                    title="Edit investigation"
                  >
                    <FaPen size={10} />
                  </button>
                )}
              </div>

              {/* Traces under active investigation */}
              {isActive && !isInvCollapsed && traces && (
                <div className="ml-3 border-l border-line">
                  {traces.map((trace) => (
                    <div
                      key={trace.id}
                      onClick={() => onSelectTrace?.(trace)}
                      className={`flex items-center gap-1.5 pl-3 pr-2 py-1 cursor-pointer transition-colors ${
                        selectedTraceId === trace.id
                          ? 'bg-surface-raised text-ink'
                          : 'hover:bg-surface-raised text-ink-muted hover:text-ink'
                      }`}
                    >
                      <span
                        className="w-1.5 h-1.5 rounded-full flex-shrink-0"
                        style={{ backgroundColor: trace.color || '#3b82f6' }}
                      />
                      <span className="flex-1 truncate text-sm">{trace.name}</span>
                      <button
                        onClick={(e) => { e.stopPropagation(); onToggleVisibility?.(trace.id); }}
                        className={`flex items-center ${trace.visible ? 'text-ink-faint hover:text-ink' : 'text-ink-faint/40 hover:text-ink-faint'}`}
                        title={trace.visible ? 'Hide' : 'Show'}
                      >
                        {trace.visible ? <Eye size={12} /> : <EyeSlash size={12} />}
                      </button>
                    </div>
                  ))}
                  {canMutate && onAddTrace && (
                    <button
                      onClick={onAddTrace}
                      className="flex items-center gap-1.5 pl-3 pr-2 py-1 w-full text-left text-ink-faint/60 hover:text-ink-faint transition-colors"
                    >
                      <span className="text-sm">+</span>
                      <span className="text-sm">Add trace</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}

        {investigations.length === 0 && (
          <p className="text-ink-faint text-sm p-3">No investigations yet.</p>
        )}

        {/* Productions */}
        <div className="mt-2 border-t border-line">
          <div className="px-3 py-2 flex items-center justify-between border-b border-line">
            <Kicker index={2}>Productions</Kicker>
            {canMutate && (
              <button
                onClick={() => ctx.openNewPrimary('production')}
                className="text-ink-faint hover:text-ink text-sm transition-colors"
                title="New production"
              >
                +
              </button>
            )}
          </div>
          {(() => {
            const list = productions || [];
            if (list.length === 0) {
              return <p className="text-ink-faint text-sm px-3 py-1">No productions yet.</p>;
            }
            // Preserve creation order within each type; only render non-empty groups.
            const byType: Record<string, typeof list> = {};
            for (const p of list) {
              (byType[p.type] ||= []).push(p);
            }
            // Known types first (in canonical order), then any unknown types alphabetically.
            const knownTypes = PRODUCTION_TYPE_ORDER.filter((t) => byType[t]?.length);
            const otherTypes = Object.keys(byType).filter((t) => !PRODUCTION_TYPE_ORDER.includes(t as any)).sort();
            const orderedTypes = [...knownTypes, ...otherTypes];

            return orderedTypes.map((type) => (
              <div key={type}>
                <div className="px-3 pt-2 pb-1 flex items-center gap-1.5 text-ink-muted">
                  <span className="shrink-0 text-ink-faint">
                    {PRODUCTION_TYPE_ICONS[type] ?? <FaFileLines className="w-3 h-3" />}
                  </span>
                  <span className="text-[12px] font-medium tracking-tight">
                    {PRODUCTION_TYPE_LABEL[type] ?? type}
                  </span>
                </div>
                <div className="ml-3 border-l border-line">
                  {byType[type].map((prod) => {
                    const active = selectedProductionId === prod.id;
                    return (
                      <div
                        key={prod.id}
                        onClick={() => router.push(`/cases/${caseId}/productions?id=${prod.id}`)}
                        title={prod.name}
                        className={`flex items-center mx-2 px-2 py-1 rounded-lg cursor-pointer text-sm transition-colors ${
                          active
                            ? 'bg-surface border border-line-strong text-ink'
                            : 'text-ink-muted hover:bg-surface-raised hover:text-ink'
                        }`}
                      >
                        <span className="truncate flex-1 font-medium">{prod.name}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ));
          })()}
        </div>

        {/* Data Room — single nav destination (no section header) */}
        {(() => {
          const dataRoomHref = `/cases/${caseId}/data-room`;
          const dataRoomActive = pathname === dataRoomHref || pathname?.startsWith(dataRoomHref + '/');
          return (
            <div className="mt-2 pt-2 border-t border-line">
              <a
                href={dataRoomHref}
                onClick={(e) => {
                  e.preventDefault();
                  router.push(dataRoomHref);
                }}
                className={`flex items-center gap-2 mx-2 px-2 py-1.5 rounded-lg cursor-pointer text-sm transition-colors ${
                  dataRoomActive
                    ? 'bg-surface border border-line-strong text-ink'
                    : 'text-ink-muted hover:bg-surface-raised hover:text-ink'
                }`}
              >
                <FaFolder size={12} className="shrink-0 text-ink-faint" />
                <span className="font-medium">Data Room</span>
              </a>
            </div>
          );
        })()}
        {(() => {
          const activityHref = `/cases/${caseId}/activity`;
          const activityActive = pathname === activityHref || pathname?.startsWith(activityHref + '/');
          return (
            <div>
              <a
                href={activityHref}
                onClick={(e) => { e.preventDefault(); router.push(activityHref); }}
                className={`flex items-center gap-2 mx-2 px-2 py-1.5 rounded-lg cursor-pointer text-sm transition-colors ${
                  activityActive ? 'bg-surface border border-line-strong text-ink' : 'text-ink-muted hover:bg-surface-raised hover:text-ink'
                }`}
              >
                <FaClockRotateLeft size={12} className="shrink-0 text-ink-faint" />
                <span className="font-medium">Activity</span>
              </a>
            </div>
          );
        })()}
      </div>

      {/* Footer actions — Exhibit + Settings, pinned to the bottom (owners + editors) */}
      {canMutate && (
        <div className="border-t border-line px-3 py-2.5 shrink-0 space-y-2">
          <Button
            size="sm"
            onClick={() => setExhibitOpen(true)}
            className="w-full"
            title="Create exhibit from investigations and productions"
          >
            <FaPlus size={10} />
            <span>Exhibit</span>
          </Button>
          <button
            onClick={() => router.push(`/cases/${caseId}/settings`)}
            className="flex items-center gap-2 text-ink-faint hover:text-ink text-sm w-full transition-colors"
            title="Case settings"
          >
            <FaGear size={14} />
            <span>Settings</span>
          </button>
        </div>
      )}

      {activeInvestigationId && scriptRuns && onSelectScriptRun && (
        <ScriptsPanel
          scriptRuns={scriptRuns}
          selectedScriptRunId={selectedScriptRunId}
          onSelectScriptRun={onSelectScriptRun}
        />
      )}

      <ExhibitBuilder
        open={exhibitOpen}
        onClose={() => setExhibitOpen(false)}
        caseId={caseId}
        caseName={caseName}
      />
    </div>
  );
}
