/** @jest-environment jsdom */
import cytoscape from 'cytoscape';
import { bindCytoscapeEvents, type SelectionSnapshot } from './cytoscapeEvents';

function graph() {
  const cy = cytoscape({ headless: true, layout: { name: 'preset' }, elements: [
    { data: { id: 'trace' } },
    { data: { id: 'a', parent: 'trace' }, position: { x: 20, y: 20 } },
    { data: { id: 'b', parent: 'trace' }, position: { x: 80, y: 20 } },
    { data: { id: 'g', parent: 'trace', isCollapsedGroup: true } },
    { data: { id: 'e', source: 'a', target: 'b' } },
  ] });
  cy.nodes().select();
  let selected: SelectionSnapshot = { nodeIds: [], edgeIds: [] };
  const onNodeDrag = jest.fn();
  const onGroupDrag = jest.fn();
  const onSelectionChange = jest.fn(next => { selected = next; });
  const stop = bindCytoscapeEvents(cy, {
    getCallbacks: () => ({ onSelectionChange, onNodeDrag, onGroupDrag }),
    getSelection: () => selected,
    getContainerRect: () => new DOMRect(),
  });
  return { cy, stop, onNodeDrag, onGroupDrag, onSelectionChange };
}

test('tapping a trace and siblings never builds an invisible native drag set', () => {
  const { cy, stop, onNodeDrag, onSelectionChange } = graph();
  for (const id of ['trace', 'a', 'b', 'a']) {
    cy.$id(id).emit('tap').select();
  }
  expect(cy.nodes(':selected').length).toBe(0);
  expect(onSelectionChange).toHaveBeenLastCalledWith(expect.objectContaining({
    nodeIds: [{ id: 'a', traceId: 'trace' }],
  }));
  cy.$id('a').emit('dragfreeon').emit('dragfree');
  expect(onNodeDrag).toHaveBeenCalledTimes(1);
  expect(onNodeDrag).toHaveBeenCalledWith('a', { x: 20, y: 20 });
  stop();
  cy.destroy();
});

test('a deliberate compound drag saves each leaf once including collapsed groups', () => {
  const { cy, stop, onNodeDrag, onGroupDrag } = graph();
  cy.$id('trace').emit('dragfreeon');
  cy.nodes().emit('dragfree');
  expect(onNodeDrag.mock.calls.map(call => call[0]).sort()).toEqual(['a', 'b']);
  expect(onGroupDrag).toHaveBeenCalledTimes(1);
  expect(onGroupDrag).toHaveBeenCalledWith('g', expect.anything());
  stop();
  cy.destroy();
});

test('box hits merge with click selections while native selection stays empty', () => {
  jest.useFakeTimers();
  const { cy, stop, onSelectionChange } = graph();
  cy.$id('a').emit('tap');
  cy.elements().emit('box');
  jest.advanceTimersByTime(20);
  expect(onSelectionChange).toHaveBeenLastCalledWith({
    nodeIds: ['a', 'b', 'g'].map(id => ({ id, traceId: 'trace' })),
    edgeIds: ['e'], focusItem: null,
  });
  expect(cy.$(':selected').length).toBe(0);
  cy.elements().emit('box');
  stop();
  jest.advanceTimersByTime(20);
  expect(onSelectionChange).toHaveBeenCalledTimes(2);
  cy.destroy();
  jest.useRealTimers();
});

it('drags only the grabbed node after earlier clicks, then moves the trace when grabbed directly', () => {
  const root = document.createElement('div');
  document.body.appendChild(root);
  root.style.cssText = 'width:600px;height:400px;padding:0;border:0';
  Object.defineProperties(root, { clientWidth: { value: 600 }, clientHeight: { value: 400 } });
  root.getBoundingClientRect = () => new DOMRect(0, 0, 600, 400);
  const cy = cytoscape({
    container: root, layout: { name: 'preset', fit: false },
    elements: [
      { data: { id: 'frame' } },
      { data: { id: 'left', parent: 'frame' }, position: { x: 100, y: 100 } },
      { data: { id: 'right', parent: 'frame' }, position: { x: 300, y: 100 } },
    ],
  });
  const stop = bindCytoscapeEvents(cy, {
    getSelection: () => ({ nodeIds: [], edgeIds: [] }),
    getCallbacks: () => ({}),
    getContainerRect: () => root.getBoundingClientRect(),
  });
  function mouse(type: string, x: number, y: number) {
    const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0 });
    Object.defineProperty(event, 'which', { value: 1 });
    root.querySelector('canvas')!.dispatchEvent(event);
  }
  try {
    for (const x of [200, 100, 300]) {
      mouse('mousedown', x, 100);
      mouse('mouseup', x, 100);
    }
    mouse('mousedown', 100, 100);
    mouse('mousemove', 130, 110);
    mouse('mouseup', 130, 110);
    expect(cy.$id('left').position()).toEqual({ x: 130, y: 110 });
    expect(cy.$id('right').position()).toEqual({ x: 300, y: 100 });

    mouse('mousedown', 200, 100);
    mouse('mousemove', 220, 120);
    mouse('mouseup', 220, 120);
    expect(cy.$id('left').position()).toEqual({ x: 150, y: 130 });
    expect(cy.$id('right').position()).toEqual({ x: 320, y: 120 });
  } finally {
    stop();
    cy.destroy();
    root.remove();
  }
});
