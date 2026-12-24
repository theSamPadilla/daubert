/** @jest-environment jsdom */
import { renderHook, act, waitFor } from '@testing-library/react';
import { useInvestigationLoader } from './useInvestigationLoader';
import { apiClient } from '@/lib/api-client';

jest.mock('@/lib/api-client', () => ({
  apiClient: {
    getInvestigation: jest.fn(),
    listScriptRuns: jest.fn().mockResolvedValue([]),
    updateTrace: jest.fn().mockResolvedValue({ updatedAt: '2026-05-26T00:00:01.000Z' }),
  },
}));

const mockSetOnGraphUpdated = jest.fn();
jest.mock('@/contexts/CaseContext', () => ({
  useCaseContext: () => ({ setOnGraphUpdated: mockSetOnGraphUpdated }),
}));

/** The most recent callback the hook registered for agent graph updates. */
function latestGraphUpdatedHandler(): () => void {
  const calls = mockSetOnGraphUpdated.mock.calls.filter(([fn]) => typeof fn === 'function');
  return calls[calls.length - 1][0];
}

jest.mock('@/utils/normalizeInvestigation', () => ({
  normalizeInvestigation: (x: any) => x,
}));

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

it('debounces auto-save: N investigation mutations within 1s = exactly one updateTrace per trace', async () => {
  const trace1 = { id: 't1', name: 'A', color: '#fff', visible: true, collapsed: false, criteria: {type:'custom'}, nodes:[], edges:[], groups:[], edgeBundles:[], position:{x:0,y:0} };
  const investigation = { id: 'i1', name: 'I', traces: [trace1] };

  // Resolve getInvestigation immediately so loading=false before we test debounce
  (apiClient.getInvestigation as jest.Mock).mockResolvedValue(investigation);

  let inv: any = investigation;
  const setInvestigation = (next: any) => { inv = next; };

  const { rerender, result } = renderHook(({ i }) =>
    useInvestigationLoader({
      activeInvestigationId: 'i1',
      investigation: i,
      setInvestigation,
    }),
    { initialProps: { i: investigation as any } }
  );

  // Wait for initial load to complete (loading → false)
  await waitFor(() => expect(result.current.loading).toBe(false));

  // Three rapid mutations
  rerender({ i: { ...inv, traces: [{ ...trace1, name: 'B' }] } });
  rerender({ i: { ...inv, traces: [{ ...trace1, name: 'C' }] } });
  rerender({ i: { ...inv, traces: [{ ...trace1, name: 'D' }] } });

  // Before debounce fires
  expect(apiClient.updateTrace).not.toHaveBeenCalled();

  // Advance past debounce
  await act(async () => { jest.advanceTimersByTime(1100); });
  await waitFor(() => expect(apiClient.updateTrace).toHaveBeenCalledTimes(1));
});

it('reloads when activeInvestigationId changes', async () => {
  (apiClient.getInvestigation as jest.Mock).mockResolvedValue({ id: 'i1', name: 'A', traces: [] });
  const setInvestigation = jest.fn();
  const { rerender } = renderHook(({ id }) =>
    useInvestigationLoader({ activeInvestigationId: id, investigation: null, setInvestigation }),
    { initialProps: { id: null as string | null } }
  );
  rerender({ id: 'i1' });
  await waitFor(() => expect(apiClient.getInvestigation).toHaveBeenCalledWith('i1'));
});

it('refreshes in the background on an agent graph update: no loading state, selection kept', async () => {
  jest.useRealTimers();
  (apiClient.getInvestigation as jest.Mock).mockResolvedValue({ id: 'i1', traces: [] });
  const onBeforeLoad = jest.fn();
  const setInvestigation = jest.fn();
  const { result } = renderHook(() =>
    useInvestigationLoader({ activeInvestigationId: 'i1', investigation: null, setInvestigation, onBeforeLoad }),
  );
  await waitFor(() => expect(apiClient.getInvestigation).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(onBeforeLoad).toHaveBeenCalledTimes(1);

  const loadingStates: boolean[] = [];
  await act(async () => {
    latestGraphUpdatedHandler()();
    loadingStates.push(result.current.loading);
  });

  expect(apiClient.getInvestigation).toHaveBeenCalledTimes(2);
  expect(loadingStates).toEqual([false]);
  expect(result.current.loading).toBe(false);
  expect(onBeforeLoad).toHaveBeenCalledTimes(1);
});

it('never auto-saves a snapshot that just came from the server', async () => {
  const trace1 = { id: 't1', name: 'A', criteria: {}, nodes: [], edges: [], position: { x: 0, y: 0 } };
  const fromServer = { id: 'i1', name: 'I', traces: [trace1] };
  (apiClient.getInvestigation as jest.Mock).mockResolvedValue(fromServer);
  jest.useRealTimers();
  const setInvestigation = jest.fn();

  const { rerender, result } = renderHook(({ i }) =>
    useInvestigationLoader({ activeInvestigationId: 'i1', investigation: i, setInvestigation }),
    { initialProps: { i: null as any } },
  );
  await waitFor(() => expect(apiClient.getInvestigation).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(result.current.loading).toBe(false));

  jest.useFakeTimers();
  rerender({ i: fromServer });
  await act(async () => { jest.advanceTimersByTime(1100); });
  expect(apiClient.updateTrace).not.toHaveBeenCalled();

  rerender({ i: { ...fromServer, traces: [{ ...trace1, name: 'Edited' }] } });
  await act(async () => { jest.advanceTimersByTime(1100); });
  expect(apiClient.updateTrace).toHaveBeenCalledTimes(1);
});

it('does NOT re-fire load when onBeforeLoad identity changes (ref pattern)', async () => {
  (apiClient.getInvestigation as jest.Mock).mockResolvedValue({ id: 'i1', traces: [] });
  const setInvestigation = jest.fn();
  const { rerender } = renderHook(({ cb }) =>
    useInvestigationLoader({
      activeInvestigationId: 'i1',
      investigation: null,
      setInvestigation,
      onBeforeLoad: cb,
    }),
    { initialProps: { cb: () => {} } }
  );
  // Force five re-renders with fresh callback identities
  for (let i = 0; i < 5; i++) rerender({ cb: () => {} });
  await waitFor(() => expect(apiClient.getInvestigation).toHaveBeenCalledTimes(1));
});

describe('concurrent trace edits', () => {
  const version = '2026-05-26T00:00:00.000Z';
  const next = '2026-05-26T00:00:01.000Z';
  const a = { id: 'a', name: 'Wallets', updatedAt: version, nodes: [{ id: 'w', label: 'Wallet' }], edges: [] };
  const b = { id: 'b', name: 'Transfers', updatedAt: version, nodes: [], edges: [] };
  const initial = { id: 'i', traces: [a, b] };
  const advance = () => act(async () => { jest.advanceTimersByTime(1100); });

  async function setup() {
    const setInvestigation = jest.fn();
    (apiClient.getInvestigation as jest.Mock).mockResolvedValue(initial);
    const hook = renderHook(({ inv }) => useInvestigationLoader({
      activeInvestigationId: 'i', investigation: inv, setInvestigation,
    }), { initialProps: { inv: null as any } });
    await waitFor(() => expect(setInvestigation).toHaveBeenCalledWith(initial));
    hook.rerender({ inv: initial });
    return { ...hook, setInvestigation };
  }

  it('preserves an external import into an untouched layer when the editor saves another', async () => {
    const { rerender } = await setup();
    // The editor still sees empty B after another writer imports nine payments.
    // The reducer also clones some unchanged layers during a drag.
    const moved = { ...a, nodes: [{ ...a.nodes[0], position: { x: 10, y: 15 } }] };
    rerender({ inv: { ...initial, traces: [moved, { ...b, nodes: [], edges: [] }] } });
    await advance();
    expect(apiClient.updateTrace).toHaveBeenCalledTimes(1);
    expect(apiClient.updateTrace).toHaveBeenCalledWith('a', {
      expectedUpdatedAt: version, data: expect.objectContaining({ nodes: moved.nodes }),
    });

    // Changing visibility must not write an empty graph, even on B itself.
    rerender({ inv: { ...initial, traces: [moved, { ...b, visible: false }] } });
    await advance();
    expect(apiClient.updateTrace).toHaveBeenLastCalledWith('b', { expectedUpdatedAt: version, visible: false });
    expect(apiClient.updateTrace).toHaveBeenCalledTimes(2);
  });

  it('serializes saves and uses the acknowledged version when undo restores the original object', async () => {
    const { rerender } = await setup();
    let finish!: (arg: { updatedAt: string }) => void;
    (apiClient.updateTrace as jest.Mock).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    rerender({ inv: { ...initial, traces: [{ ...a, name: 'Edit' }, b] } });
    await advance();
    rerender({ inv: initial });
    await advance();
    expect(apiClient.updateTrace).toHaveBeenCalledTimes(1);
    await act(async () => { finish({ updatedAt: next }); });
    expect(apiClient.updateTrace).toHaveBeenCalledTimes(2);
    expect(apiClient.updateTrace).toHaveBeenLastCalledWith('a', { name: a.name, expectedUpdatedAt: next });
  });

  it('retains a conflicting draft until the user explicitly reloads', async () => {
    const { rerender, result, setInvestigation } = await setup();
    (apiClient.updateTrace as jest.Mock).mockRejectedValueOnce({ status: 409 });
    rerender({ inv: { ...initial, traces: [{ ...a, name: 'Local' }, b] } });
    await advance();
    expect(result.current.saveError).toMatch(/Wallets|Local/);
    rerender({ inv: { ...initial, traces: [{ ...a, name: 'Later edit' }, b] } });
    await advance();
    await act(async () => { latestGraphUpdatedHandler()(); });
    expect(apiClient.updateTrace).toHaveBeenCalledTimes(1);
    expect(setInvestigation).toHaveBeenCalledTimes(1);

    const fresh = { ...initial, traces: [{ ...a, updatedAt: next, name: 'Remote' }, b] };
    (apiClient.getInvestigation as jest.Mock).mockResolvedValue(fresh);
    await act(async () => { result.current.discardAndReload(); });
    expect(setInvestigation).toHaveBeenLastCalledWith(fresh);
    expect(result.current.saveError).toBeNull();
    rerender({ inv: fresh });
    await advance();
    expect(apiClient.updateTrace).toHaveBeenCalledTimes(1);
  });

  it('ignores a delayed refresh that started before an acknowledged edit', async () => {
    const { rerender, setInvestigation } = await setup();
    let finish!: (arg: typeof initial) => void;
    (apiClient.getInvestigation as jest.Mock).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    await act(async () => { latestGraphUpdatedHandler()(); });
    rerender({ inv: { ...initial, traces: [{ ...a, name: 'Just saved' }, b] } });
    await advance();
    expect(apiClient.updateTrace).toHaveBeenCalledTimes(1);
    await act(async () => { finish(initial); });
    expect(setInvestigation).toHaveBeenCalledTimes(1);
  });

  it('defers agent refreshes until the current draft has saved', async () => {
    const { rerender, setInvestigation } = await setup();
    const changed = { ...a, name: 'Local' };
    rerender({ inv: { ...initial, traces: [changed, b] } });
    const synced = { ...initial, traces: [{ ...changed, updatedAt: next }, { ...b, name: 'Remote' }] };
    (apiClient.getInvestigation as jest.Mock).mockResolvedValueOnce(synced);
    await act(async () => { latestGraphUpdatedHandler()(); });
    expect(apiClient.getInvestigation).toHaveBeenCalledTimes(1);
    await advance();
    expect(apiClient.updateTrace).toHaveBeenCalledTimes(1);
    expect(setInvestigation).toHaveBeenLastCalledWith(synced);
  });

  it('sends the version from trace creation for a newly extracted layer', async () => {
    const { rerender } = await setup();
    rerender({ inv: { ...initial, traces: [a, b, { ...a, id: 'c', updatedAt: next }] } });
    await advance();
    expect(apiClient.updateTrace).toHaveBeenCalledWith('c', expect.objectContaining({ expectedUpdatedAt: next }));
    expect(apiClient.updateTrace).toHaveBeenCalledTimes(1);
  });
});
