/** @jest-environment jsdom */
import cytoscape from 'cytoscape';
import { alignNode, bindGraphGuides, matchSize } from './graphGuides';
import { bindCytoscapeEvents } from './cytoscapeEvents';

const peers = [{ x: 100, y: 200, size: 60 }, { x: 300, y: 50, size: 70 }];

it('aligns rows and columns independently within five rendered pixels', () => {
  const raw = { x: 103, y: 55 };
  const targets = { peers, segments: [] };
  const result = alignNode(raw, targets, 1);
  expect(result.point).toEqual({ x: 100, y: 50 });
  expect(result.guides).toHaveLength(2);
  expect(alignNode(raw, targets, 2).point).toEqual(raw);
  expect(alignNode({ x: 113, y: 63 }, targets, 0.1).guides).toHaveLength(0);
});

it('projects the next transaction onto a right angle or straight continuation at a shared node', () => {
  const pivot = { x: 0, y: 0 };
  const other = { x: 100, y: 100 };
  const project = (x: number, y: number) =>
    alignNode({ x, y }, { peers: [], segments: [[pivot, other], [pivot, pivot]] }, 1);
  expect(project(-99, 101).point).toEqual({ x: -100, y: 100 });
  expect(project(-101, -99).point).toEqual({ x: -100, y: -100 });
  expect(project(-95, 105).guides).toHaveLength(0);
  expect(project(1, 2).guides).toHaveLength(0);
});

it('matches the nearest size while respecting the zoom and resize limits', () => {
  const center = { x: 100, y: 160 };
  expect(matchSize(64, peers, center, 1)).toBe(peers[0]);
  expect(matchSize(64, peers, center, 2)).toBeUndefined();
  expect(matchSize(20, [{ ...center, size: 18 }], center, 1)).toBeUndefined();
});

it('follows an off-center grab, releases cleanly, bypasses with Alt and ignores frame drags', () => {
  const root = document.createElement('div');
  const overlay = document.createElement('div');
  document.body.appendChild(root);
  root.style.cssText = 'width:600px;height:400px;padding:0;border:0';
  Object.defineProperties(root, { clientWidth: { value: 600 }, clientHeight: { value: 400 } });
  root.getBoundingClientRect = () => new DOMRect(0, 0, 600, 400);
  const cy = cytoscape({
    container: root, layout: { name: 'preset', fit: false },
    elements: [
      { data: { id: 'frame' } },
      { data: { id: 'left', parent: 'frame' }, position: { x: 100, y: 100 } },
      { data: { id: 'right', parent: 'frame' }, position: { x: 300, y: 180 } },
      { data: { id: 'outside' }, position: { x: 700, y: 177 } },
    ],
  });
  const onNodeDrag = jest.fn();
  const stop = bindCytoscapeEvents(cy, {
    getSelection: () => ({ nodeIds: [], edgeIds: [] }),
    getCallbacks: () => ({ onNodeDrag }),
    getContainerRect: () => root.getBoundingClientRect(),
  });
  const guides = bindGraphGuides(cy, overlay);
  const lines = () => overlay.querySelectorAll('line').length;
  const left = cy.$id('left');
  function mouse(type: string, x: number, y: number, altKey = false) {
    const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0, altKey });
    Object.defineProperty(event, 'which', { value: 1 });
    root.querySelector('canvas')!.dispatchEvent(event);
  }
  try {
    mouse('mousedown', 104, 102);
    mouse('mousemove', 134, 179);
    expect(left.position()).toEqual({ x: 130, y: 180 });
    expect(lines()).toBe(1);
    mouse('mousemove', 134, 185, true);
    expect(left.position().y).toBe(183);
    expect(lines()).toBe(0);
    mouse('mousemove', 134, 181);
    mouse('mousemove', 134, 189);
    expect(left.position().y).toBe(187);
    expect(lines()).toBe(0);
    mouse('mousemove', 134, 184);
    mouse('mouseup', 134, 184);
    expect(onNodeDrag).toHaveBeenCalledWith('left', { x: 130, y: 180 });
    expect(lines()).toBe(0);

    mouse('mousedown', 200, 180);
    mouse('mousemove', 220, 191);
    expect(lines()).toBe(0);
    mouse('mouseup', 220, 191);
    expect(left.position()).toEqual({ x: 150, y: 191 });
    expect(cy.$id('right').position()).toEqual({ x: 320, y: 191 });

    const resize = guides.startResize(left[0]);
    expect(resize(33, false)).toBe(30);
    expect(lines()).toBe(4);
    expect(resize(33, true)).toBe(33);
    expect(lines()).toBe(0);
    // A branch rotated 45 degrees still has a perpendicular guide.
    cy.add([
      { data: { id: 'pivot' }, position: { x: 300, y: 130 } },
      { data: { id: 'other' }, position: { x: 400, y: 230 } },
      { data: { source: 'pivot', target: 'other' } },
      { data: { source: 'left', target: 'pivot' } },
    ]);
    mouse('mousedown', 150, 191);
    mouse('mousemove', 181, 251);
    expect(left.position()).toEqual({ x: 180, y: 250 });
    expect(lines()).toBe(2);
    mouse('mouseup', 181, 251);
    expect(lines()).toBe(0);
    resize(33, false);
    window.dispatchEvent(new Event('blur'));
    expect(lines()).toBe(0);
  } finally {
    guides.dispose();
    stop();
    cy.destroy();
    root.remove();
  }
  expect(overlay.childElementCount).toBe(0);
});
