import test from 'node:test';
import assert from 'node:assert/strict';
import { reactive, computed } from 'vue';
import { createBackpackInteraction } from '@microwavedev/backpack-game-core/vue/composables';

const catalog = {
  bag: { family: 'bag', width: 4, height: 4 },
  strip: { family: 'bag', width: 2, height: 1 },
  blade: { family: 'weapon', width: 1, height: 2 },
  square: { family: 'armor', width: 2, height: 2 }
};
const bag = { id: 'bag-one', artifactId: 'bag', x: 0, y: 0, active: true };
const stored = { id: 'blade-one', artifactId: 'blade', x: -1, y: -1, width: 1, height: 2 };
const settle = () => new Promise((resolve) => setImmediate(resolve));

function surface() {
  const listeners = new Map();
  return {
    addEventListener(name, fn) { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name).add(fn); },
    removeEventListener(name, fn) { listeners.get(name)?.delete(fn); },
    emit(name, values = {}) {
      const event = { pointerId: 1, isPrimary: true, button: 0, clientX: 0, clientY: 0,
        prevented: false, stopped: false,
        preventDefault() { this.prevented = true; }, stopImmediatePropagation() { this.stopped = true; }, ...values };
      for (const fn of listeners.get(name) || []) fn(event);
      return event;
    },
    listenerCount() { return [...listeners.values()].reduce((sum, set) => sum + set.size, 0); }
  };
}

function fixture(t, { initialRows = [bag, stored], save, origin = 100, canInteract, ignoreEvent, onSell, reactiveState = false, isLockedBag, getShopRows, onPurchase } = {}) {
  let rows = structuredClone(initialRows);
  const calls = [];
  const committed = [];
  const root = surface();
  const doc = surface();
  const win = surface();
  const captures = [];
  const releases = [];
  root.setPointerCapture = (id) => captures.push(id);
  root.releasePointerCapture = (id) => releases.push(id);
  const board = { querySelector(selector) {
    const x = Number(selector.match(/data-cell-x="(\d+)"/)?.[1]);
    const y = Number(selector.match(/data-cell-y="(\d+)"/)?.[1]);
    return { getBoundingClientRect: () => ({ left: origin + x * 40, top: origin + y * 40, width: 36, height: 36 }) };
  } };
  root.querySelectorAll = () => [board];
  const interaction = createBackpackInteraction({
    ...(reactiveState ? { state: reactive({ selectedId: '', preview: null, dragVisual: null, dropTarget: null, messageCode: '', busy: false }) } : {}), getRows: () => rows,
    getArtifact: (id) => catalog[id], columns: 4, getHeight: () => 4,
    commitRows: async (next) => {
      calls.push(next);
      const result = save ? await save(next) : true;
      if (result !== false && result !== null) rows = next;
      return result;
    }, onCommitted: (event) => committed.push(event), canInteract, ignoreEvent, onSell, isLockedBag, getShopRows, onPurchase, getSellPrice: () => 1, document: doc, win });
  interaction.attach(root);
  t.after(() => interaction.detach());
  const target = (id, rect = { left: 20, top: 20, width: 40, height: 80 }) => {
    const element = { dataset: { backpackRowId: String(id) }, getBoundingClientRect: () => rect };
    element.closest = (selector) => selector === '[data-backpack-row-id]' ? element : null;
    return element;
  };
  return { interaction, root, doc, win, calls, committed, captures, releases, target, getRows: () => rows,
    point: (x, y) => ({ clientX: origin + x * 40 + 10, clientY: origin + y * 40 + 10 }) };
}

test('two-tap selection keeps placed rows and only saves the explicit target', async (t) => {
  const placed = { ...stored, x: 0, y: 0 };
  const f = fixture(t, { initialRows: [bag, placed] });
  const before = f.getRows();
  assert.equal(f.interaction.select(placed.id), true);
  assert.equal(f.calls.length, 0);
  assert.equal(f.getRows(), before);
  f.interaction.clickCell({ x: 2, y: 1 });
  await settle();
  assert.equal(f.calls.length, 1);
  assert.equal(f.getRows()[1].x, 2);
  assert.equal(f.getRows()[1].y, 1);
  assert.equal(f.interaction.state.selectedId, '');
});

test('dragging the lower cell retains its grab offset and suppresses synthetic click', async (t) => {
  const placed = { ...stored, x: 0, y: 0 };
  const f = fixture(t, { initialRows: [bag, placed] });
  f.root.emit('pointerdown', { target: f.target(placed.id), ...f.point(0, 1) });
  f.root.emit('pointermove', f.point(2, 2));
  assert.equal(f.interaction.state.preview.x, 2);
  assert.equal(f.interaction.state.preview.y, 1);
  assert.deepEqual(f.interaction.state.preview.cells, ['2:1', '2:2']);
  f.root.emit('pointerup', f.point(2, 2));
  await settle();
  assert.equal(f.calls.length, 1);
  assert.equal(f.getRows()[1].y, 1);
  assert.deepEqual(f.captures, [1]);
  assert.deepEqual(f.releases, [1]);
  const click = f.root.emit('click');
  assert.equal(click.prevented, true);
  assert.equal(click.stopped, true);
});

test('storage drag computes grabbed cell from piece rectangle', async (t) => {
  const f = fixture(t);
  f.root.emit('pointerdown', { target: f.target(stored.id), clientX: 35, clientY: 85 });
  f.root.emit('pointermove', f.point(2, 2));
  assert.equal(f.interaction.state.preview.y, 1);
  f.root.emit('pointerup', f.point(2, 2));
  await settle();
  assert.equal(f.getRows()[1].y, 1);
});

test('storage drag retains grab offset when piece rectangle begins at zero', async (t) => {
  const f = fixture(t);
  f.root.emit('pointerdown', { target: f.target(stored.id, { left: 0, top: 0, width: 40, height: 80 }), clientX: 15, clientY: 65 });
  f.root.emit('pointermove', f.point(2, 2));
  assert.equal(f.interaction.state.preview.y, 1);
  f.root.emit('pointerup', f.point(2, 2));
  await settle();
  assert.equal(f.getRows()[1].y, 1);
});

test('numeric instance IDs remain selectable through DOM dataset strings', async (t) => {
  const item = { ...stored, id: 17 };
  const f = fixture(t, { initialRows: [bag, item] });
  f.root.emit('pointerdown', { target: f.target(item.id), clientX: 35, clientY: 30 });
  f.root.emit('pointermove', f.point(1, 1));
  assert.ok(f.interaction.state.preview);
  f.root.emit('pointerup', f.point(1, 1));
  await settle();
  assert.equal(f.getRows()[1].x, 1);
});

test('invalid placement exposes exact conflict cells without saving', async (t) => {
  const f = fixture(t);
  f.interaction.select(stored.id);
  const before = f.getRows();
  assert.equal(await f.interaction.placeAt({ x: 3, y: 3 }), false);
  assert.equal(f.calls.length, 0);
  assert.equal(f.getRows(), before);
  assert.equal(f.interaction.state.messageCode, 'out_of_bounds');
  assert.deepEqual(f.interaction.state.preview.conflictCells, ['3:4']);
  assert.equal(f.interaction.state.selectedId, stored.id);
});

test('busy save prevents repeat requests, selection changes, rotation and cancellation', async (t) => {
  let finish;
  const f = fixture(t, { save: () => new Promise((resolve) => { finish = resolve; }) });
  f.interaction.select(stored.id);
  const saving = f.interaction.placeAt({ x: 1, y: 1 });
  assert.equal(f.interaction.state.busy, true);
  assert.equal(await f.interaction.placeAt({ x: 2, y: 1 }), false);
  assert.equal(await f.interaction.rotate(), false);
  assert.equal(f.interaction.select(bag.id), false);
  f.interaction.cancel();
  assert.equal(f.interaction.state.selectedId, stored.id);
  assert.equal(f.calls.length, 1);
  finish(true);
  assert.equal(await saving, true);
  assert.equal(f.interaction.state.busy, false);
});

test('rotation persists actual dimensions and preserves unrelated duplicate artifact instance', async (t) => {
  const duplicate = { ...stored, id: 'blade-two' };
  const f = fixture(t, { initialRows: [bag, stored, duplicate] });
  f.interaction.select(duplicate.id);
  assert.equal(await f.interaction.rotate(), true);
  assert.equal(f.getRows()[1].width, 1);
  assert.equal(f.getRows()[1].height, 2);
  assert.equal(f.getRows()[2].width, 2);
  assert.equal(f.getRows()[2].height, 1);
  assert.equal(f.getRows()[2].rotated, 1);
  f.interaction.select(duplicate.id);
  assert.equal(await f.interaction.placeAt({ x: 1, y: 1 }), true);
  assert.equal(f.getRows()[1].x, -1);
  assert.equal(f.getRows()[2].x, 1);
});

test('API rejection and thrown failures retain confirmed layout and selection', async (t) => {
  for (const save of [() => false, () => { throw new Error('offline'); }]) {
    const f = fixture(t, { save });
    const before = f.getRows();
    f.interaction.select(stored.id);
    assert.equal(await f.interaction.placeAt({ x: 1, y: 1 }), false);
    assert.equal(f.getRows(), before);
    assert.equal(f.interaction.state.selectedId, stored.id);
    assert.equal(f.interaction.state.messageCode, 'save_failed');
    assert.equal(f.interaction.state.busy, false);
    assert.equal(f.committed.length, 0);
  }
});

test('pointer cancellation, capture loss, Escape and blur clear drag without saves', async (t) => {
  for (const cancellation of ['pointercancel', 'lostpointercapture', 'Escape', 'blur']) {
    const f = fixture(t);
    const before = f.getRows();
    f.root.emit('pointerdown', { target: f.target(stored.id), clientX: 35, clientY: 30 });
    f.root.emit('pointermove', f.point(1, 1));
    assert.ok(f.interaction.state.preview);
    if (cancellation === 'Escape') f.doc.emit('keydown', { key: 'Escape' });
    else if (cancellation === 'blur') f.win.emit('blur', { pointerId: undefined });
    else f.root.emit(cancellation);
    assert.equal(f.interaction.state.preview, null);
    assert.equal(f.interaction.state.selectedId, '');
    f.root.emit('pointerup', f.point(1, 1));
    await settle();
    assert.equal(f.calls.length, 0);
    assert.equal(f.getRows(), before);
    assert.equal(f.releases.length, 1);
  }
});

test('release outside board cancels drop and detach removes every listener', async (t) => {
  const f = fixture(t);
  f.root.emit('pointerdown', { target: f.target(stored.id), clientX: 35, clientY: 30 });
  f.root.emit('pointermove', f.point(1, 1));
  f.root.emit('pointerup', { clientX: 900, clientY: 900 });
  await settle();
  assert.equal(f.calls.length, 0);
  assert.equal(f.interaction.state.preview, null);
  f.interaction.detach();
  assert.equal(f.root.listenerCount(), 0);
  assert.equal(f.doc.listenerCount(), 0);
  assert.equal(f.win.listenerCount(), 0);
});

test('explicit bag selection cannot unplace contents through Storage', async (t) => {
  const placed = { ...stored, x: 0, y: 0 };
  const f = fixture(t, { initialRows: [bag, placed] });
  f.interaction.select(bag.id);
  assert.equal(f.interaction.state.selectedId, bag.id);
  assert.equal(await f.interaction.unplace(), false);
  assert.equal(f.interaction.state.messageCode, 'bag_contents');
  assert.equal(f.calls.length, 0);
});

test('blocked rotation becomes a draft without saving or displacing another item', async (t) => {
  const placed = { ...stored, x: 0, y: 0 };
  const other = { ...stored, id: 'blade-two', x: 1, y: 0 };
  const f = fixture(t, { initialRows: [bag, placed, other] });
  f.interaction.select(placed.id);
  assert.equal(await f.interaction.rotate(), true);
  assert.equal(f.interaction.state.messageCode, '');
  assert.equal(f.interaction.getSelectedItem().rotated, 1);
  assert.deepEqual(f.interaction.state.preview.conflictCells, ['1:0']);
  assert.equal(f.calls.length, 0);
  assert.equal(f.getRows()[1].height, 2);
});

test('blocked bag rotation keeps contents confirmed until a rotated move is placed', async (t) => {
  const smallBag = { ...bag, artifactId: 'strip' };
  const placed = { ...stored, width: 2, height: 1, rotated: 1, x: 0, y: 0 };
  const f = fixture(t, { initialRows: [smallBag, placed] });
  f.interaction.select(smallBag.id);
  assert.equal(await f.interaction.rotate(), true);
  assert.equal(f.interaction.state.preview.reason, 'bag_contents');
  assert.deepEqual(f.interaction.state.preview.conflictCells, ['1:0']);
  assert.equal(f.calls.length, 0);
  assert.equal(await f.interaction.placeAt({ x: 2, y: 1 }), true);
  assert.equal(f.getRows()[0].rotated, 1);
  assert.equal(f.getRows()[1].x, -1);
  assert.equal(f.interaction.state.rotationDraft, null);
});

test('auto-place reports no_space and retains selection when all covered cells are occupied', async (t) => {
  const pieces = [];
  for (let x = 0; x < 4; x += 2) {
    for (let y = 0; y < 4; y += 2) pieces.push({ id: `square-${x}-${y}`, artifactId: 'square', x, y });
  }
  const f = fixture(t, { initialRows: [bag, stored, ...pieces] });
  f.interaction.select(stored.id);
  assert.equal(await f.interaction.autoPlace(), false);
  assert.equal(f.interaction.state.messageCode, 'no_space');
  assert.equal(f.interaction.state.selectedId, stored.id);
  assert.equal(f.calls.length, 0);
});

test('detaching during pending save suppresses late feedback on disposed screen', async (t) => {
  let finish;
  const f = fixture(t, { save: () => new Promise((resolve) => { finish = resolve; }) });
  f.interaction.select(stored.id);
  const saving = f.interaction.placeAt({ x: 0, y: 0 });
  f.interaction.detach();
  finish(true);
  assert.equal(await saving, false);
  assert.equal(f.committed.length, 0);
  assert.equal(f.interaction.state.busy, false);
  assert.equal(f.interaction.state.preview, null);
});

test('product mutation guard blocks selection, placement, rotation, storage, sale and pointer drag', async (t) => {
  let allowed = true;
  const sales = [];
  const f = fixture(t, { canInteract: () => allowed, onSell: (item) => { sales.push(item); return true; } });
  f.interaction.select(stored.id);
  allowed = false;
  assert.equal(f.interaction.isBusy(), true);
  assert.equal(f.interaction.select(bag.id), false);
  assert.equal(await f.interaction.placeAt({ x: 0, y: 0 }), false);
  assert.equal(await f.interaction.rotate(), false);
  assert.equal(await f.interaction.unplace(), false);
  assert.equal(await f.interaction.autoPlace(), false);
  assert.equal(await f.interaction.sell(), false);
  f.interaction.clickCell({ x: 0, y: 0 });
  f.root.emit('pointerdown', { target: f.target(stored.id), clientX: 35, clientY: 30 });
  f.root.emit('pointermove', f.point(1, 1));
  f.root.emit('pointerup', f.point(1, 1));
  await settle();
  assert.equal(f.calls.length, 0);
  assert.equal(sales.length, 0);
  assert.equal(f.interaction.state.selectedId, stored.id);
});

test('explicit sale sends the selected instance once and preserves selection on API failure', async (t) => {
  for (const outcome of [false, null, 'throw', true]) {
    const sales = [];
    const f = fixture(t, { onSell: (item) => { sales.push(item); if (outcome === 'throw') throw new Error('offline'); return outcome; } });
    f.interaction.select(stored.id);
    assert.equal(f.interaction.canSell(), true);
    assert.equal(await f.interaction.sell(), outcome === true);
    assert.deepEqual(sales.map((item) => item.id), [stored.id]);
    assert.equal(f.calls.length, 0, 'selling must not submit a second placement save');
    assert.equal(f.interaction.state.selectedId, outcome === true ? '' : stored.id);
    assert.equal(f.interaction.state.messageCode, outcome === true ? '' : 'save_failed');
  }
});

test('pointer sale destination invokes sale and no placement save', async (t) => {
  const sales = [];
  const f = fixture(t, { onSell: async (item) => { sales.push(item); return true; } });
  f.doc.elementFromPoint = () => ({ closest: (selector) => selector === '.sell-zone' ? {} : null });
  f.root.emit('pointerdown', { target: f.target(stored.id), clientX: 35, clientY: 30 });
  f.root.emit('pointermove', { clientX: 800, clientY: 800 });
  f.root.emit('pointerup', { clientX: 800, clientY: 800 });
  await settle();
  assert.deepEqual(sales.map((item) => item.id), [stored.id]);
  assert.equal(f.calls.length, 0);
  assert.equal(f.interaction.state.selectedId, '');
});

test('failed pointer sale keeps selection and rapid retries cannot double-submit', async (t) => {
  let finish;
  const sales = [];
  const f = fixture(t, { onSell: (item) => { sales.push(item); return new Promise((resolve) => { finish = resolve; }); } });
  f.doc.elementFromPoint = () => ({ closest: (selector) => selector === '.sell-zone' ? {} : null });
  f.root.emit('pointerdown', { target: f.target(stored.id), clientX: 35, clientY: 30 });
  f.root.emit('pointermove', { clientX: 800, clientY: 800 });
  f.root.emit('pointerup', { clientX: 800, clientY: 800 });
  assert.equal(f.interaction.state.busy, true);
  assert.equal(await f.interaction.sell(), false);
  assert.equal(sales.length, 1);
  finish(false);
  await settle();
  assert.equal(f.interaction.state.messageCode, 'save_failed');
  assert.equal(f.interaction.state.selectedId, stored.id);
  assert.equal(f.calls.length, 0);
});

test('pointer storage destination unplaces the dragged instance once', async (t) => {
  const placed = { ...stored, x: 0, y: 0 };
  const f = fixture(t, { initialRows: [bag, placed] });
  f.doc.elementFromPoint = () => ({ closest: (selector) => selector === '.artifact-container-zone' ? {} : null });
  f.root.emit('pointerdown', { target: f.target(placed.id), ...f.point(0, 0) });
  f.root.emit('pointermove', { clientX: 30, clientY: 30 });
  f.root.emit('pointerup', { clientX: 30, clientY: 30 });
  await settle();
  assert.equal(f.calls.length, 1);
  assert.equal(f.getRows()[1].x, -1);
  assert.equal(f.getRows()[1].y, -1);
  assert.equal(f.committed[0].action, 'unplace');
});

test('detach and reattach while save is pending ignores stale completion on new screen', async (t) => {
  let finish;
  const f = fixture(t, { save: () => new Promise((resolve) => { finish = resolve; }) });
  f.interaction.select(stored.id);
  const saving = f.interaction.placeAt({ x: 0, y: 0 });
  f.interaction.detach();
  f.interaction.attach(f.root);
  finish(true);
  assert.equal(await saving, false);
  assert.equal(f.committed.length, 0);
  assert.equal(f.interaction.state.selectedId, stored.id);
  assert.equal(f.interaction.state.busy, false);
});

test('new pointerdown immediately after drag permits the real following click', async (t) => {
  const f = fixture(t);
  f.root.emit('pointerdown', { target: f.target(stored.id), clientX: 35, clientY: 30 });
  assert.equal(f.captures.length, 0, 'simple clicks must not capture and reroute their target');
  f.root.emit('pointermove', f.point(1, 1));
  f.root.emit('pointerup', f.point(1, 1));
  await settle();
  const trailing = f.root.emit('click');
  assert.equal(trailing.stopped, true);
  f.root.emit('pointerdown', { target: f.target(stored.id), ...f.point(1, 1) });
  f.root.emit('pointerup', f.point(1, 1));
  const realClick = f.root.emit('click');
  assert.equal(realClick.stopped, false);
  assert.equal(realClick.prevented, false);
});


test('drag art retains the exact pixel grab, follows outside the board and clears on drop', async (t) => {
  const placed = { ...stored, x: 0, y: 0 };
  const f = fixture(t, { initialRows: [bag, placed] });
  f.root.emit('pointerdown', { target: f.target(placed.id), ...f.point(0, 1) });
  assert.equal(f.interaction.state.dragVisual, null);
  f.root.emit('pointermove', f.point(2, 2));
  assert.deepEqual(f.interaction.state.dragVisual, {
    width: 36, height: 76, cellWidth: 36, gap: 4, grabX: 10, grabY: 50,
    clientX: 190, clientY: 190
  });
  f.root.emit('pointermove', { clientX: 800, clientY: 700 });
  assert.equal(f.interaction.state.dragVisual.clientX, 800);
  assert.equal(f.interaction.state.preview, null);
  f.root.emit('pointerup', { clientX: 800, clientY: 700 });
  assert.equal(f.interaction.state.dragVisual, null);
  assert.equal(f.calls.length, 0);
});

for (const cancelEvent of ['pointercancel', 'lostpointercapture', 'blur', 'Escape', 'detach']) {
  test(`drag art clears on ${cancelEvent}`, (t) => {
    const f = fixture(t);
    f.root.emit('pointerdown', { target: f.target(stored.id), clientX: 35, clientY: 30, pointerType: 'touch' });
    f.root.emit('pointermove', f.point(1, 1));
    assert.ok(f.interaction.state.dragVisual);
    if (cancelEvent === 'blur') f.win.emit('blur');
    else if (cancelEvent === 'Escape') f.doc.emit('keydown', { key: 'Escape' });
    else if (cancelEvent === 'detach') f.interaction.detach();
    else f.root.emit(cancelEvent);
    assert.equal(f.interaction.state.dragVisual, null);
    assert.equal(f.calls.length, 0);
  });
}

test('free usable cell grabs bag after threshold, occupied cell prefers item, tap opens bag context without mutation', async (t) => {
  const small = { ...bag, artifactId: 'strip' };
  const item = { ...stored, x: 0, y: 0, width: 1, height: 1 };
  const f = fixture(t, { initialRows: [small, item] });
  f.root.emit('pointerdown', f.point(1, 0));
  f.root.emit('pointerup', f.point(1, 0));
  f.interaction.clickCell({ x: 1, y: 0 });
  assert.equal(f.interaction.state.selectedId, small.id);
  assert.equal(f.interaction.state.contextMenuOpen, true);
  assert.equal(f.calls.length, 0);
  f.root.emit('pointerdown', f.point(1, 0));
  f.root.emit('pointermove', f.point(3, 1));
  assert.equal(f.interaction.getSelectedItem().id, small.id);
  assert.deepEqual(f.interaction.state.preview.affectedIds, [item.id]);
  assert.equal(f.getRows()[1].x, 0, 'preview cannot evacuate');
  f.root.emit('pointerup', f.point(3, 1));
  await settle();
  assert.equal(f.calls.length, 1);
  assert.equal(f.getRows()[0].x, 2);
  assert.equal(f.getRows()[1].x, -1);
});

test('mask holes cannot grab a bag through its bounding box', (t) => {
  catalog.hook = { family: 'bag', width: 2, height: 2, shape: [[1, 1], [1, 0]] };
  const f = fixture(t, { initialRows: [{ ...bag, artifactId: 'hook' }] });
  f.root.emit('pointerdown', f.point(1, 1));
  f.root.emit('pointermove', f.point(2, 2));
  assert.equal(f.interaction.state.dragVisual, null);
  assert.equal(f.calls.length, 0);
});

test('R during drag rotates draft and grab point without saving until valid drop', async (t) => {
  const f = fixture(t);
  f.root.emit('pointerdown', { target: f.target(stored.id), clientX: 30, clientY: 30 });
  f.root.emit('pointermove', f.point(1, 1));
  f.doc.emit('keydown', { key: 'r' });
  assert.equal(f.calls.length, 0);
  assert.equal(f.interaction.getSelectedItem().rotated, 1);
  assert.equal(f.interaction.state.dragVisual.width, 76);
  const preview = f.interaction.state.preview;
  f.root.emit('pointerup', f.point(1, 1));
  await settle();
  assert.equal(f.calls.length, 1);
  assert.equal(f.getRows()[1].rotated, 1);
  assert.equal(f.getRows()[1].x, preview.x);
});

test('bag noop returns without save or evacuating contents', async (t) => {
  const item = { ...stored, x: 0, y: 0 };
  const f = fixture(t, { initialRows: [bag, item] });
  f.interaction.select(bag.id);
  assert.equal(await f.interaction.placeAt({ x: 0, y: 0 }), true);
  assert.equal(f.calls.length, 0);
  assert.equal(f.getRows()[1].x, 0);
});

test('a deliberate context action after pointer cancellation is never suppressed', (t) => {
  const f = fixture(t);
  f.root.emit('pointerdown', { target: f.target(stored.id), clientX: 35, clientY: 30 });
  f.root.emit('pointermove', f.point(1, 1));
  f.root.emit('pointercancel');
  const click = f.root.emit('click', { target: { closest: (selector) => selector.includes('.backpack-interaction-action') ? {} : null } });
  assert.equal(click.stopped, false);
});

test('spacing between bag cells does not start a bag drag', (t) => {
  const f = fixture(t);
  f.root.emit('pointerdown', { clientX: 138, clientY: 110 });
  f.root.emit('pointermove', f.point(2, 2));
  assert.equal(f.interaction.state.dragVisual, null);
  assert.equal(f.calls.length, 0);
});

test('Vue selection invalidates after drag cancellation and successful save', async (t) => {
  for (const action of ['cancel', 'save']) {
    const f = fixture(t, { reactiveState: true });
    const selected = computed(() => f.interaction.getSelectedItem());
    f.root.emit('pointerdown', { target: f.target(stored.id), clientX: 35, clientY: 30 });
    f.root.emit('pointermove', f.point(1, 1));
    assert.equal(selected.value.id, stored.id);
    if (action === 'cancel') f.interaction.cancel();
    else { f.root.emit('pointerup', f.point(1, 1)); await settle(); }
    assert.equal(f.interaction.state.selectedId, '');
    assert.equal(selected.value, null);
  }
});

test('fixed bag drag explains policy after threshold and suppresses trailing placement', (t) => {
  const f = fixture(t, { isLockedBag: () => true });
  f.root.emit('pointerdown', f.point(2, 2));
  assert.equal(f.interaction.state.messageCode, '');
  f.root.emit('pointermove', f.point(3, 3));
  assert.equal(f.interaction.state.messageCode, 'locked');
  assert.equal(f.interaction.state.dragVisual, null);
  assert.equal(f.root.emit('click').stopped, true);
  assert.equal(f.calls.length, 0);
});


test('locked bag context clears earlier rejection and exposes no mutation path', async (t) => {
  let sales = 0;
  const f = fixture(t, { isLockedBag: () => true, onSell: () => { sales += 1; return true; } });
  f.interaction.select(stored.id);
  f.interaction.previewAt({ x: 5, y: 5 });
  assert.ok(f.interaction.state.preview);
  assert.equal(f.interaction.select(bag.id), false);
  assert.equal(f.interaction.state.contextMenuOpen, true);
  assert.equal(f.interaction.state.preview, null);
  assert.equal(f.interaction.state.selectedLocked, true);
  assert.equal(f.interaction.canSell(), false);
  assert.equal(await f.interaction.rotate(), false);
  assert.equal(await f.interaction.sell(), false);
  assert.equal(sales, 0);
  assert.equal(f.calls.length, 0);
});


test('context menu hover and heading cannot preview or drag the board underneath', (t) => {
  const f = fixture(t);
  f.interaction.select(stored.id);
  f.root.emit('pointermove', f.point(1, 1));
  assert.equal(f.interaction.state.preview, null);
  const menuHeading = { closest: (selector) => selector.includes('.backpack-interaction-menu') ? {} : null };
  f.root.emit('pointerdown', { ...f.point(1, 1), target: menuHeading });
  f.root.emit('pointermove', f.point(2, 2));
  assert.equal(f.interaction.state.dragVisual, null);
  assert.equal(f.calls.length, 0);
  f.interaction.state.contextMenuOpen = false;
  f.root.emit('pointermove', f.point(1, 1));
  assert.ok(f.interaction.state.preview, 'Move enables the placement preview');
});


test('outside pointerdown dismisses the menu without placing its selected item', async (t) => {
  const f = fixture(t);
  f.interaction.select(stored);
  f.root.emit('pointerdown', { clientX: 10, clientY: 10, target: { closest() { return null; } } });
  assert.equal(f.interaction.state.contextMenuOpen, false);
  assert.equal(f.interaction.state.selectedId, '');
  assert.equal(f.calls.length, 0);
});

for (const scenario of ['valid', 'unchanged', 'invalid', 'save-failed']) {
  test(`bag drop ${scenario} ends placement and ignores trailing label click`, async (t) => {
    const small = { ...bag, artifactId: 'strip' };
    const item = { ...stored, x: 0, y: 0, width: 1, height: 1 };
    const f = fixture(t, { initialRows: [small, item], save: () => scenario !== 'save-failed' });
    const before = structuredClone(f.getRows());
    f.root.emit('pointerdown', f.point(1, 0));
    f.root.emit('pointermove', f.point(2, 1));
    const destination = scenario === 'unchanged' ? [1, 0] : scenario === 'invalid' ? [0, 1] : [3, 1];
    f.root.emit('pointerup', f.point(...destination));
    await settle();
    assert.equal(f.interaction.state.selectedId, '');
    assert.equal(f.interaction.state.contextMenuOpen, false);
    assert.equal(f.interaction.state.preview, null);
    assert.equal(f.interaction.state.dragVisual, null);
    const label = { closest: (selector) => selector.includes('.backpack-bag-context-label') ? {} : null };
    assert.equal(f.root.emit('click', { target: label }).stopped, true);
    f.root.emit('pointermove', f.point(3, 3));
    assert.equal(f.interaction.state.preview, null, 'hover after drop cannot keep placing the bag');
    if (scenario !== 'valid') assert.deepEqual(f.getRows(), before);
    if (scenario === 'invalid') assert.ok(f.interaction.state.messageCode);
    if (scenario === 'save-failed') assert.equal(f.interaction.state.messageCode, 'save_failed');
    if (scenario === 'valid') assert.equal(f.getRows()[1].x, -1);
    f.root.emit('pointerdown', { target: label, ...f.point(1, 0) });
    f.root.emit('pointerup', f.point(1, 0));
    assert.equal(f.root.emit('click', { target: label }).stopped, false);
  });
}

test('child capture transfer does not cancel the first drag; root capture loss does', (t) => {
  const f = fixture(t);
  f.root.emit('pointerdown', { target: f.target(stored.id), clientX: 35, clientY: 30 });
  f.root.emit('pointermove', f.point(1, 1));
  f.root.emit('lostpointercapture', { target: f.target(stored.id) });
  assert.ok(f.interaction.state.dragVisual);
  f.root.emit('pointermove', f.point(2, 1));
  assert.ok(f.interaction.state.dragVisual);
  f.root.emit('lostpointercapture', { target: f.root });
  assert.equal(f.interaction.state.dragVisual, null);
});
test('outside release before threshold cannot swallow the next drag', async (t) => {
  const f = fixture(t);
  f.root.emit('pointerdown', { target: f.target(stored.id), clientX: 35, clientY: 30 });
  f.doc.emit('pointerup', { clientX: 800, clientY: 700 });
  f.root.emit('pointerdown', { target: f.target(stored.id), clientX: 35, clientY: 30 });
  f.root.emit('pointermove', f.point(1, 1));
  assert.ok(f.interaction.state.dragVisual);
  f.doc.emit('pointerup', f.point(1, 1));
  await settle();
  assert.equal(f.calls.length, 1);
});
for (const outcome of ['valid', 'invalid', 'cancel', 'failure']) {
  test(`shop drag ${outcome} previews cost and purchases only on valid drop`, async (t) => {
    const purchases = [];
    const f = fixture(t, { getShopRows: () => [{ artifactId: 'blade', price: 2, canAfford: true }],
      onPurchase: (offer, placement) => { purchases.push({ offer, placement }); return outcome !== 'failure'; } });
    const source = { dataset: { backpackShopId: 'blade' }, getBoundingClientRect: () => ({ left: 0, top: 0, width: 40, height: 80 }) };
    source.closest = selector => selector === '[data-backpack-shop-id]' ? source : null;
    f.root.emit('pointerdown', { target: source, clientX: 10, clientY: 10 });
    const destination = outcome === 'invalid' ? [3, 3] : [1, 1];
    f.root.emit('pointermove', f.point(...destination));
    assert.ok(f.interaction.state.dragVisual);
    assert.equal(f.interaction.state.purchasePreview.price, 2);
    assert.equal(f.interaction.canSell(), false);
    if (outcome === 'cancel') f.doc.emit('keydown', { key: 'Escape' });
    else f.root.emit('pointerup', f.point(...destination));
    await settle();
    assert.equal(purchases.length, ['valid', 'failure'].includes(outcome) ? 1 : 0);
    assert.equal(f.calls.length, 0, 'purchase is a single injected operation, never a placement save');
    assert.equal(f.interaction.state.purchasePreview, null);
    assert.equal(f.interaction.state.selectedId, '');
    assert.equal(f.root.emit('click', { target: source }).stopped, true);
  });
}

test('shop drag rotation immediately updates purchase cost validity and anchor', async (t) => {
  const f = fixture(t, { getShopRows: () => [{ artifactId: 'blade', price: 2, canAfford: true }], onPurchase: () => true });
  const source = { dataset: { backpackShopId: 'blade' }, getBoundingClientRect: () => ({ left: 20, top: 20, width: 40, height: 80 }) };
  source.closest = selector => selector === '[data-backpack-shop-id]' ? source : null;
  f.root.emit('pointerdown', { target: source, clientX: 35, clientY: 85 });
  f.root.emit('pointermove', f.point(3, 3));
  assert.equal(f.interaction.state.purchasePreview.valid, true);
  const previousY = f.interaction.state.purchasePreview.y;
  await f.interaction.rotate();
  assert.equal(f.interaction.state.preview.valid, false);
  assert.equal(f.interaction.state.purchasePreview.valid, false);
  assert.equal(f.interaction.state.purchasePreview.y, previousY + 40);
  assert.equal(f.calls.length, 0);
});

test('edge autoscroll follows a held drag and stops immediately on release', (t) => {
  const f = fixture(t);
  let frame = null;
  let canceled = false;
  f.win.innerHeight = 600; f.win.scrollY = 100;
  f.win.requestAnimationFrame = callback => { frame = callback; return 1; };
  f.win.cancelAnimationFrame = () => { frame = null; canceled = true; };
  f.win.scrollBy = (_x, y) => { f.win.scrollY += y; };
  f.root.emit('pointerdown', { target: f.target(stored.id), clientX: 35, clientY: 30 });
  f.root.emit('pointermove', { clientX: 120, clientY: 25 });
  assert.ok(frame);
  frame();
  assert.ok(f.win.scrollY < 100);
  f.doc.emit('pointerup', { clientX: 120, clientY: 25 });
  assert.equal(frame, null);
  assert.equal(canceled, true);
  assert.equal(f.interaction.state.dragVisual, null);
});

test('shop bag art and draft follow its shape rather than legacy catalog dimensions', (t) => {
  catalog.shapeBag = { family: 'bag', width: 1, height: 2, shape: [[1, 1]] };
  const f = fixture(t, { getShopRows: () => [{ artifactId: 'shapeBag', price: 2, canAfford: true, previewOrientation: { width: 2, height: 1 } }], onPurchase: () => true });
  const source = { dataset: { backpackShopId: 'shapeBag' }, getBoundingClientRect: () => ({ left: 0, top: 0, width: 80, height: 40 }) };
  source.closest = selector => selector === '[data-backpack-shop-id]' ? source : null;
  f.root.emit('pointerdown', { target: source, clientX: 10, clientY: 10 });
  f.root.emit('pointermove', f.point(2, 2));
  assert.equal(f.interaction.getSelectedItem().rotated, 0);
  assert.equal(f.interaction.state.dragVisual.width, 76);
  assert.equal(f.interaction.state.dragVisual.height, 36);
  assert.deepEqual(f.interaction.state.preview.cells, ['2:2', '3:2']);
});

for (const end of ['place', 'cancel', 'detach', 'reselect', 'failure', 'drag']) {
  test(`rotation blocked at board edge supports ${end} without an intermediate save`, async (t) => {
    const strip = { id: 'edge-bag', artifactId: 'strip', x: 2, y: 3, active: true };
    const f = fixture(t, { initialRows: [strip], reactiveState: true,
      save: end === 'failure' ? () => false : undefined });
    const selected = computed(() => f.interaction.getSelectedItem());
    f.interaction.select(strip.id);
    assert.equal(await f.interaction.rotate(), true);
    assert.equal(selected.value.rotated, 1);
    assert.equal(f.calls.length, 0);
    assert.equal(f.getRows()[0].rotated, undefined);
    if (end === 'cancel') f.interaction.cancel();
    else if (end === 'detach') f.interaction.detach();
    else if (end === 'reselect') f.interaction.select(strip.id);
    else if (end === 'drag') {
      f.root.emit('pointerdown', { target: f.target(strip.id), ...f.point(2, 3) });
      f.root.emit('pointermove', f.point(0, 0));
      assert.equal(selected.value.rotated, 1);
      f.root.emit('pointerup', f.point(0, 0));
      await settle();
    } else {
      assert.equal(await f.interaction.placeAt({ x: 0, y: 0 }), end !== 'failure');
    }
    if (end === 'place' || end === 'drag') {
      assert.equal(f.calls.length, 1);
      assert.equal(f.getRows()[0].rotated, 1);
      assert.equal(f.interaction.state.rotationDraft, null);
    } else {
      assert.equal(f.getRows()[0].rotated, undefined);
      if (end === 'failure') assert.equal(selected.value.rotated, 1);
      else assert.equal(f.interaction.state.rotationDraft, null);
    }
  });
}

test('repeated rotation advances from the draft orientation and commits when it fits', async (t) => {
  const strip = { id: 'edge-bag', artifactId: 'strip', x: 2, y: 3, active: true };
  const f = fixture(t, { initialRows: [strip] });
  f.interaction.select(strip.id);
  // Odd turns extend beyond the board; even turns fit and can commit.
  await f.interaction.rotate();
  await f.interaction.rotate();
  assert.equal(f.getRows()[0].rotated, 2);
  f.interaction.select(strip.id);
  await f.interaction.rotate();
  await f.interaction.rotate();
  assert.equal(f.getRows()[0].rotated, 0);
});

test('overlay events preserve a selection even over occupied cells and leave normal dismissal intact', t => {
  const f = fixture(t, { ignoreEvent: e => e.overlay });
  f.interaction.select(stored.id);
  f.interaction.state.contextMenuOpen = true;
  f.root.emit('pointerdown', { ...f.point(0, 0), overlay: true });
  f.root.emit('pointerup', f.point(1, 1));
  f.root.emit('click', { overlay: true });
  f.doc.emit('keydown', { key: 'Escape', overlay: true });
  assert.equal(f.interaction.state.selectedId, stored.id);
  assert.equal(f.interaction.state.contextMenuOpen, true);
  assert.deepEqual(f.calls, []);
  f.doc.emit('keydown', { key: 'Escape' });
  assert.equal(f.interaction.state.selectedId, '');
  f.interaction.select(stored.id);
  f.root.emit('click');
  assert.equal(f.interaction.state.selectedId, '');
});
