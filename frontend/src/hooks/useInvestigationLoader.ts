'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import { apiClient, type ScriptRun } from '@/lib/api-client';
import type { Investigation, Trace } from '@/types/investigation';
import { normalizeInvestigation } from '@/utils/normalizeInvestigation';
import { useCaseContext } from '@/contexts/CaseContext';

// Some reducer actions copy every trace even when they change just one node.
// Compare persisted fields after the debounce, never the whole investigation.
function traceData(t: Trace) {
  return {
    criteria: t.criteria,
    nodes: t.nodes,
    edges: t.edges,
    groups: t.groups || [],
    edgeBundles: t.edgeBundles || [],
    position: t.position,
    hideTitle: t.hideTitle ?? false,
    labels: t.labels || [],
  };
}

function tracePatch(trace: Trace, previous?: Trace) {
  const patch: Parameters<typeof apiClient.updateTrace>[1] = {};
  if (trace === previous) return patch;
  if (!previous || trace.name !== previous.name) patch.name = trace.name;
  if (!previous || trace.color !== previous.color) patch.color = trace.color || null;
  if (!previous || trace.visible !== previous.visible) patch.visible = trace.visible;
  if (!previous || trace.collapsed !== previous.collapsed) patch.collapsed = trace.collapsed;
  const data = traceData(trace);
  if (!previous || JSON.stringify(data) !== JSON.stringify(traceData(previous))) patch.data = data;
  return patch;
}

function startSession(inv: Investigation) {
  return {
    latest: inv,
    saved: new Map(inv.traces.map(trace => [trace.id, { trace, version: trace.updatedAt }])),
    queue: Promise.resolve(),
    pending: false,
    blocked: false,
    refreshRequested: false,
  };
}

interface UseInvestigationLoaderArgs {
  activeInvestigationId: string | null;
  investigation: Investigation | null;
  setInvestigation: (inv: Investigation | null) => void;
  /** Called before loading begins — used by the page to clear selectedItem / staged items. */
  onBeforeLoad?: () => void;
}

/**
 * Owns the network lifecycle of an investigation:
 *   - Load on activeInvestigationId change
 *   - Poll script runs every 10s
 *   - Debounced trace auto-save (1s after the last in-memory mutation)
 *   - Subscribe to `onGraphUpdated` from CaseContext so the agent's writes
 *     trigger a reload here
 */
export function useInvestigationLoader({
  activeInvestigationId,
  investigation,
  setInvestigation,
  onBeforeLoad,
}: UseInvestigationLoaderArgs) {
  const [loading, setLoading] = useState(false);
  const [scriptRuns, setScriptRuns] = useState<ScriptRun[]>([]);
  const { setOnGraphUpdated } = useCaseContext();

  // Mirror onBeforeLoad into a ref so we don't have to depend on it inside
  // loadInvestigation. If we did, every parent render that passes a fresh
  // arrow would change loadInvestigation's identity → re-fire the load effect
  // → infinite fetch loop. Same pattern as useCytoscape.ts:46-55.
  const onBeforeLoadRef = useRef(onBeforeLoad);
  onBeforeLoadRef.current = onBeforeLoad;

  const sessionRef = useRef<ReturnType<typeof startSession> | null>(null);
  const loadSequence = useRef(0);
  const [saveError, setSaveError] = useState<string | null>(null);

  // A refresh requested during a local edit must wait until the server has
  // acknowledged that edit. Never silently replace an unsaved draft.
  const loadInvestigation = useCallback(async (id: string, { background = false } = {}) => {
    const current = sessionRef.current;
    if (background && !current) return; // A foreground load is still in progress.
    const startingSnapshot = current?.latest;
    if (background && current?.pending) {
      current.refreshRequested = true;
      return;
    }
    const sequence = ++loadSequence.current;
    if (!background) {
      sessionRef.current = null;
      setLoading(true);
      onBeforeLoadRef.current?.();
    }
    try {
      const inv = normalizeInvestigation(await apiClient.getInvestigation(id));
      if (sequence !== loadSequence.current) return;
      if (background && current?.pending) {
        current.refreshRequested = true;
        return;
      }
      // An edit may already have finished while this older GET was in flight.
      if (background && current?.latest !== startingSnapshot) return;
      sessionRef.current = startSession(inv);
      setSaveError(null);
      setInvestigation(inv);
    } catch (err) {
      console.error('Failed to load investigation:', err);
    } finally {
      if (!background && sequence === loadSequence.current) setLoading(false);
    }
  }, [setInvestigation]);

  // Load on id change
  useEffect(() => {
    if (activeInvestigationId) {
      loadInvestigation(activeInvestigationId);
      apiClient.listScriptRuns(activeInvestigationId).then(setScriptRuns).catch(console.error);
    } else {
      sessionRef.current = null;
      setLoading(false);
      setSaveError(null);
      setInvestigation(null);
      setScriptRuns([]);
    }
    return () => {
      loadSequence.current++;
      sessionRef.current = null;
    };
  }, [activeInvestigationId, loadInvestigation, setInvestigation]);

  // Poll script runs every 10s
  useEffect(() => {
    if (!activeInvestigationId) return;
    const interval = setInterval(() => {
      apiClient.listScriptRuns(activeInvestigationId).then(setScriptRuns).catch(console.error);
    }, 10_000);
    return () => clearInterval(interval);
  }, [activeInvestigationId]);

  // Subscribe to graph-updated events from the agent
  useEffect(() => {
    setOnGraphUpdated(() => {
      if (activeInvestigationId) loadInvestigation(activeInvestigationId, { background: true });
    });
    return () => setOnGraphUpdated(undefined);
  }, [activeInvestigationId, loadInvestigation, setOnGraphUpdated]);

  // Serialize saves per loaded investigation. A later edit (including undo)
  // must use the version from the last acknowledged PATCH, never the version
  // embedded in an old history entry.
  useEffect(() => {
    const session = sessionRef.current;
    if (!session || session.blocked || !investigation || loading ||
        investigation.id !== activeInvestigationId || session.latest === investigation) return;
    session.latest = investigation;
    session.pending = true;
    const timer = setTimeout(() => {
      session.queue = session.queue.then(async () => {
        if (sessionRef.current !== session || session.blocked || session.latest !== investigation) return;
        for (const trace of investigation.traces) {
          if (sessionRef.current !== session) return;
          const saved = session.saved.get(trace.id);
          const patch = tracePatch(trace, saved?.trace);
          if (!Object.keys(patch).length) continue;
          try {
            const result = await apiClient.updateTrace(trace.id, {
              ...patch,
              expectedUpdatedAt: saved?.version ?? trace.updatedAt,
            });
            session.saved.set(trace.id, { trace, version: result.updatedAt });
          } catch (err) {
            if (sessionRef.current !== session) return;
            const status = (err as { status?: number })?.status;
            session.blocked = status === 409 || status === 404;
            setSaveError(session.blocked
              ? `“${trace.name}” changed elsewhere. Saving paused to protect the newer version.`
              : `Could not save “${trace.name}”. Your changes are still in this tab.`);
            return;
          }
        }
        if (sessionRef.current !== session || session.latest !== investigation) return;
        session.pending = false;
        setSaveError(null);
        if (session.refreshRequested) {
          void loadInvestigation(investigation.id, { background: true });
        }
      });
    }, 1000);
    return () => clearTimeout(timer);
  }, [activeInvestigationId, investigation, loading, loadInvestigation]);

  const discardAndReload = useCallback(() => {
    if (activeInvestigationId) void loadInvestigation(activeInvestigationId);
  }, [activeInvestigationId, loadInvestigation]);

  const reloadCurrent = useCallback(() => {
    if (activeInvestigationId) loadInvestigation(activeInvestigationId, { background: true });
  }, [activeInvestigationId, loadInvestigation]);

  const refreshScriptRuns = useCallback(async () => {
    if (!activeInvestigationId) return;
    const runs = await apiClient.listScriptRuns(activeInvestigationId);
    setScriptRuns(runs);
  }, [activeInvestigationId]);

  return { loading, scriptRuns, reloadCurrent, refreshScriptRuns, saveError, discardAndReload };
}
