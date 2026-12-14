import {
  evaluateBackpackPlacement,
  getBackpackItemCells,
  getBackpackItemDimensions
} from '../../modules/loadout/interaction-placement.js';

export function createBackpackInteractionState() {
  return { selectedId: '', contextMenuOpen: false, contextAnchor: null, selectedLocked: false, rotationDraft: null, preview: null, dragVisual: null, dropTarget: null, purchasePreview: null, messageCode: '', busy: false };
}

/** One input owner for both configured and adapter-based preparation screens. */
export function createBackpackInteraction({
  state = createBackpackInteractionState(), getRows, getArtifact,
  columns = 6, getHeight = () => 6, commitRows, onCommitted = () => {},
  isLockedBag = () => false, canInteract = () => true, onSell = null, canSellItem = () => true, getSellPrice = () => null, document: doc = globalThis.document,
  getShopRows = () => [], onPurchase = null, ignoreEvent = () => false,
  win = globalThis.window
}) {
  let root = null;
  let lastTap = null;
  let pointer = null;
  let messageTimer = null;
  let suppressClickUntil = 0;
  let scrollFrame = null;
  let disposed = false;
  let generation = 0;
  const rows = () => getRows() || [];
  const sameId = (a, b) => a != null && b != null && String(a) === String(b);
  const selected = () => {
    // Always track reactive selection and draft lifecycle, even when the row
    // comes from a non-reactive pointer record. Vue must invalidate on release.
    const selectedId = state.selectedId;
    const visual = state.dragVisual;
    const draft = state.rotationDraft;
    return visual && pointer?.moved ? pointer.item : draft && sameId(draft.id, selectedId) ? draft : rows().find((row) => sameId(row.id, selectedId)) || null;
  };
  const blocked = () => state.busy || !canInteract();
  const bag = (row) => getArtifact(row?.artifactId)?.family === 'bag';
  const active = (row) => row && Number(row.x) >= 0 && Number(row.y) >= 0;

  function message(code) {
    clearTimeout(messageTimer);
    state.messageCode = code;
    if (code) messageTimer = setTimeout(() => { state.messageCode = ''; }, 2400);
  }
  function scheduleAutoScroll() {
    if (scrollFrame != null || !pointer?.moved || !win?.requestAnimationFrame || !win?.scrollBy) return;
    const edge = 56;
    const y = pointer.clientY;
    const viewportHeight = win.innerHeight;
    const speed = y < edge ? -Math.min(18, (edge - y) / 3)
      : y > viewportHeight - edge ? Math.min(18, (y - viewportHeight + edge) / 3) : 0;
    if (!speed || y < 0 || y > viewportHeight) return;
    scrollFrame = win.requestAnimationFrame(() => {
      scrollFrame = null;
      if (!pointer?.moved || disposed) return;
      const currentY = pointer.clientY;
      const currentSpeed = currentY < edge ? -Math.min(18, (edge - currentY) / 3)
        : currentY > win.innerHeight - edge ? Math.min(18, (currentY - win.innerHeight + edge) / 3) : 0;
      if (!currentSpeed || currentY < 0 || currentY > win.innerHeight) return;
      const before = win.scrollY;
      win.scrollBy(0, currentSpeed);
      if (win.scrollY !== before) onPointerMove({ pointerId: pointer.id,
        clientX: pointer.clientX, clientY: pointer.clientY, preventDefault() {} });
    });
  }
  function clearPointer() {
    if (scrollFrame != null) win?.cancelAnimationFrame?.(scrollFrame);
    scrollFrame = null;
    const current = pointer;
    pointer = null;
    state.dragVisual = null;
    state.dropTarget = null;
    state.purchasePreview = null;
    if (current?.moved) suppressClickUntil = Date.now() + 400;
    try { current?.target?.releasePointerCapture?.(current.id); } catch { /* Already released. */ }
  }
  function cancel() {
    if (state.busy) return;
    clearPointer();
    state.selectedId = ''; state.rotationDraft = null;
    state.contextMenuOpen = false;
    state.selectedLocked = false;
    state.preview = null;
    message('');
  }
  function select(value) {
    if (blocked()) return false;
    const id = typeof value === 'object' ? value?.rowId ?? value?.id : value;
    const item = rows().find((row) => sameId(row.id, id));
    if (!item) return false;
    state.selectedId = String(item.id);
    state.rotationDraft = null;
    state.selectedLocked = Boolean(bag(item) && active(item) && isLockedBag(item));
    const source = [...root?.querySelectorAll?.('[data-backpack-row-id]') || []]
      .find((element) => sameId(element.dataset?.backpackRowId, item.id));
    const rect = source?.getBoundingClientRect?.();
    state.contextAnchor = lastTap && Date.now() - lastTap.time < 500 ? lastTap
      : rect ? { x: rect.right, y: rect.top } : null;
    if (state.contextAnchor) state.contextAnchor = { ...state.contextAnchor, scrollX: win?.scrollX || 0, scrollY: win?.scrollY || 0 };
    state.contextMenuOpen = true;
    state.preview = null;
    if (state.selectedLocked) { message('locked'); return false; }
    message('');
    return true;
  }
  function evaluate(item, x, y, nextRows = rows(), evacuateBagContents = true) {
    return evaluateBackpackPlacement({
      rows: nextRows, item, x, y, columns, height: getHeight(), getArtifact, isLockedBag, evacuateBagContents
    });
  }
  function previewAt({ x, y }, item = selected()) {
    if (!item) return null;
    const result = evaluate(item, x, y);
    const preview = { ...result, valid: result.ok, x, y };
    state.preview = preview;
    return preview;
  }
  async function commit(result, action, finishGesture = false) {
    const reject = (code) => {
      if (finishGesture) {
        state.selectedId = ''; state.rotationDraft = null;
        state.selectedLocked = false;
        state.contextMenuOpen = false;
        state.preview = null;
      } else state.contextMenuOpen = true;
      message(code);
      return false;
    };
    if (blocked() || disposed) return false;
    if (!result.ok) { state.preview = { ...result, valid: false }; return reject(result.reason); }
    if (result.noOp) { cancel(); return true; }
    const previousRows = rows();
    const commitGeneration = generation;
    state.busy = true;
    state.preview = null;
    state.contextMenuOpen = false;
    if (finishGesture) { state.selectedId = ''; state.rotationDraft = null; state.selectedLocked = false; }
    message('');
    let saved;
    try { saved = await commitRows(result.rows); }
    catch { saved = false; }
    finally { state.busy = false; }
    if (disposed || generation !== commitGeneration) return false;
    if (saved === false || saved === null) return reject('save_failed');
    state.preview = null;
    state.selectedId = ''; state.rotationDraft = null;
    state.contextMenuOpen = false;
    state.selectedLocked = false;
    try { await onCommitted({ action, item: result.item, rows: result.rows, previousRows }); }
    catch { /* Optional feedback must not undo an already confirmed save. */ }
    return true;
  }
  function placeAt({ x, y }) {
    const item = selected();
    if (!item || blocked()) return Promise.resolve(false);
    return commit(evaluate(item, x, y), 'place');
  }
  function rotate() {
    const item = selected();
    if (!item || blocked()) return Promise.resolve(false);
    if (bag(item) && isLockedBag(item)) { message('locked'); return Promise.resolve(false); }
    const dimensions = getBackpackItemDimensions(item, getArtifact(item.artifactId));
    const rotated = {
      ...item, width: dimensions.height, height: dimensions.width,
      rotated: ((Number(item.rotated) || 0) + 1) % 4
    };
    if (pointer?.moved) {
      const oldVisual = pointer.visual;
      pointer.item = rotated;
      pointer.visual = { ...oldVisual, width: oldVisual.height, height: oldVisual.width,
        grabX: oldVisual.height - oldVisual.grabY, grabY: oldVisual.grabX };
      const pitch = oldVisual.cellWidth + oldVisual.gap;
      pointer.offsetX = Math.max(0, Math.min(rotated.width - 1, Math.floor(pointer.visual.grabX / pitch)));
      pointer.offsetY = Math.max(0, Math.min(rotated.height - 1, Math.floor(pointer.visual.grabY / pitch)));
      const { clientX, clientY } = state.dragVisual;
      state.dragVisual = { ...pointer.visual, clientX, clientY };
      onPointerMove({ pointerId: pointer.id, clientX, clientY, preventDefault() {} });
      return Promise.resolve(true);
    }
    if (!active(item)) {
      return commit({ ok: true, item: rotated, rows: rows().map((row) => sameId(row.id, item.id) ? rotated : row) }, 'rotate');
    }
    const result = evaluate(rotated, item.x, item.y, rows(), false);
    if (result.ok) return commit(result, 'rotate');
    // Rotation does not need clearance at the source. Keep confirmed rows
    // intact and let the player choose a valid destination for this orientation.
    state.rotationDraft = rotated;
    state.preview = { ...result, valid: false, x: item.x, y: item.y };
    message('');
    return Promise.resolve(true);
  }
  function unplace(item = selected()) {
    if (!item || blocked()) return Promise.resolve(false);
    if (bag(item) && isLockedBag(item)) { message('locked'); return Promise.resolve(false); }
    const next = { ...item, x: -1, y: -1, active: false };
    const nextRows = rows().map((row) => sameId(row.id, item.id) ? next : row);
    if (bag(item)) {
      for (const other of nextRows) {
        if (!bag(other) && active(other)) {
          const check = evaluate(other, other.x, other.y, nextRows);
          if (!check.ok) {
            state.preview = { ...check, valid: false };
            message('bag_contents');
            return Promise.resolve(false);
          }
        }
      }
    }
    return commit({ ok: true, item: next, rows: nextRows }, 'unplace');
  }
  function autoPlace() {
    const item = selected();
    if (!item || blocked()) return Promise.resolve(false);
    for (let y = 0; y < getHeight(); y += 1) {
      for (let x = 0; x < columns; x += 1) {
        const result = evaluate(item, x, y);
        if (result.ok) return commit(result, 'place');
      }
    }
    message('no_space');
    return Promise.resolve(false);
  }
  async function sell() {
    const item = selected();
    if (!item || blocked() || typeof onSell !== 'function' || !canSellItem(item) || (bag(item) && isLockedBag(item))) return false;
    const commitGeneration = generation;
    state.busy = true;
    let saved;
    try { saved = await onSell(item); } catch { saved = false; }
    finally { state.busy = false; }
    if (disposed || generation !== commitGeneration) return false;
    if (saved === false || saved === null) { state.contextMenuOpen = true; message('save_failed'); return false; }
    state.selectedId = ''; state.rotationDraft = null;
    state.contextMenuOpen = false;
    state.selectedLocked = false;
    state.preview = null;
    message('');
    return true;
  }
  function boardGeometry(board) {
    const first = board?.querySelector('[data-cell-x="0"][data-cell-y="0"]');
    if (!first) return null;
    const rect = first.getBoundingClientRect();
    const nextX = board.querySelector('[data-cell-x="1"][data-cell-y="0"]')?.getBoundingClientRect();
    const nextY = board.querySelector('[data-cell-x="0"][data-cell-y="1"]')?.getBoundingClientRect();
    const pitchX = nextX ? nextX.left - rect.left : rect.width;
    const pitchY = nextY ? nextY.top - rect.top : rect.height;
    return pitchX > 0 && pitchY > 0 ? { rect, pitchX, pitchY, board } : null;
  }
  function boardAt(x, y) {
    for (const board of root?.querySelectorAll?.('[data-backpack-interaction-board]') || []) {
      const geometry = boardGeometry(board);
      if (!geometry) continue;
      const { rect, pitchX, pitchY } = geometry;
      const cellX = Math.floor((x - rect.left) / pitchX);
      const cellY = Math.floor((y - rect.top) / pitchY);
      if (cellX < 0 || cellY < 0 || cellX >= columns || cellY >= getHeight()) continue;
      return { x: cellX, y: cellY, ...geometry };
    }
    return null;
  }
  function bagAt(cell) {
    if (!cell) return null;
    return rows().find((row) => bag(row) && active(row)
      && getBackpackItemCells(row, getArtifact(row.artifactId)).includes(`${cell.x}:${cell.y}`));
  }
  function onPointerDown(event) {
    if (ignoreEvent(event)) return;
    suppressClickUntil = 0;
    if (blocked() || pointer || event.isPrimary === false || (event.button != null && event.button !== 0)) return;
    const pendingDraft = state.rotationDraft;
    if (state.contextMenuOpen && !event.target?.closest?.('.backpack-interaction-menu')) cancel();
    if (event.target?.closest?.('button.backpack-interaction-action, .backpack-interaction-menu, .artifact-piece-rotate, .active-bag-action, [data-backpack-context-action]')) return;
    const zone = boardAt(event.clientX, event.clientY);
    if (zone && (event.clientX - zone.rect.left - zone.x * zone.pitchX >= zone.rect.width
      || event.clientY - zone.rect.top - zone.y * zone.pitchY >= zone.rect.height)) return;
    const target = event.target?.closest?.('[data-backpack-row-id]');
    const shopTarget = event.target?.closest?.('[data-backpack-shop-id]');
    const offer = shopTarget && getShopRows().find((row) => String(row.artifactId) === shopTarget.dataset.backpackShopId);
    if (offer && (offer.unavailable || offer.canAfford === false || typeof onPurchase !== 'function')) return;
    // The usable cell under the pointer owns the hit test, never transparent
    // watermark pixels or rectangular piece gaps. Occupied cells prefer items.
    let item = zone ? rows().find((row) => !bag(row) && active(row)
      && getBackpackItemCells(row, getArtifact(row.artifactId)).includes(`${zone.x}:${zone.y}`)) || bagAt(zone)
      : rows().find((row) => sameId(row.id, target?.dataset?.backpackRowId));
    if (offer) {
      const artifact = getArtifact(offer.artifactId);
      if (!artifact) return;
      const natural = getBackpackItemDimensions({ rotated: 0 }, artifact);
      const orientation = offer.previewOrientation || natural;
      item = { id: `shop:${offer.artifactId}`, artifactId: offer.artifactId, x: -1, y: -1,
        width: orientation.width, height: orientation.height, rotated: orientation.width !== natural.width && orientation.width === natural.height ? 1 : 0, active: false };
    }
    if (!item) return;
    if (sameId(item.id, pendingDraft?.id)) { item = pendingDraft; state.rotationDraft = pendingDraft; }
    const dimensions = getBackpackItemDimensions(item, getArtifact(item.artifactId));
    const rect = (offer ? shopTarget?.querySelector?.('.artifact-grid-board, .artifact-preview, .shop-item-visual') || shopTarget : target)?.getBoundingClientRect?.();
    const offsetX = active(item) && zone ? zone.x - Number(item.x)
      : Math.floor(((event.clientX - (rect?.left ?? event.clientX)) / (rect?.width || 1)) * dimensions.width);
    const offsetY = active(item) && zone ? zone.y - Number(item.y)
      : Math.floor(((event.clientY - (rect?.top ?? event.clientY)) / (rect?.height || 1)) * dimensions.height);
    const geometry = zone || boardGeometry([...root?.querySelectorAll?.('[data-backpack-interaction-board]') || []][0]);
    const pitchX = geometry?.pitchX || 50;
    const pitchY = geometry?.pitchY || 50;
    const cellWidth = geometry?.rect.width || pitchX;
    const cellHeight = geometry?.rect.height || pitchY;
    const width = dimensions.width * pitchX - (pitchX - cellWidth);
    const height = dimensions.height * pitchY - (pitchY - cellHeight);
    // Placed rows retain the exact pixel grab point, including gaps. Storage
    // and chips use the same relative point scaled to the destination grid.
    const grabX = active(item) && zone
      ? event.clientX - (geometry.rect.left + Number(item.x) * pitchX)
      : ((event.clientX - (rect?.left ?? event.clientX)) / (rect?.width || 1)) * width;
    const grabY = active(item) && zone
      ? event.clientY - (geometry.rect.top + Number(item.y) * pitchY)
      : ((event.clientY - (rect?.top ?? event.clientY)) / (rect?.height || 1)) * height;
    pointer = {
      id: event.pointerId, startX: event.clientX, startY: event.clientY,
      item, offer, moved: false, target: root,
      visual: { width, height, cellWidth, gap: pitchX - cellWidth,
        grabX: Math.max(0, Math.min(width, grabX)), grabY: Math.max(0, Math.min(height, grabY)) },
      offsetX: Math.max(0, Math.min(dimensions.width - 1, offsetX)),
      offsetY: Math.max(0, Math.min(dimensions.height - 1, offsetY))
    };
  }
  function onPointerMove(event) {
    if (!pointer) {
      if (state.selectedId && !blocked() && !state.contextMenuOpen) {
        const cell = boardAt(event.clientX, event.clientY);
        if (cell) previewAt(cell);
      }
      return;
    }
    if (event.pointerId !== pointer.id) return;
    if (!pointer.moved && Math.hypot(event.clientX - pointer.startX, event.clientY - pointer.startY) < 8) return;
    if (!pointer.moved) {
      if (pointer.offer) { state.selectedId = String(pointer.item.id); state.preview = null; }
      else {
        const draft = state.rotationDraft;
        if (!select(pointer.item)) { pointer.moved = true; clearPointer(); return; }
        if (sameId(draft?.id, pointer.item.id)) state.rotationDraft = draft;
      }
      pointer.moved = true;
      try { root.setPointerCapture?.(event.pointerId); } catch { /* Synthetic/older WebView. */ }
    }
    event.preventDefault();
    pointer.clientX = event.clientX;
    pointer.clientY = event.clientY;
    scheduleAutoScroll();
    state.contextMenuOpen = false;
    state.dragVisual = { ...pointer.visual, clientX: event.clientX, clientY: event.clientY };
    const cell = boardAt(event.clientX, event.clientY);
    state.dropTarget = cell ? null : dropTargetAt(event.clientX, event.clientY);
    if (cell) {
      const preview = previewAt({ x: cell.x - pointer.offsetX, y: cell.y - pointer.offsetY });
      state.purchasePreview = pointer.offer ? { price: pointer.offer.price, valid: preview.valid,
        x: cell.rect.left + preview.x * cell.pitchX + cell.rect.width,
        y: cell.rect.top + preview.y * cell.pitchY + cell.rect.height } : null;
    } else { state.preview = null; state.purchasePreview = null; }
  }
  function dropTargetAt(x, y) {
    const target = doc?.elementFromPoint?.(x, y);
    const zone = target?.closest?.('[data-backpack-drop-zone]')?.dataset?.backpackDropZone;
    if (zone === 'storage') return zone;
    if (zone === 'sell') return selected() && canSellItem(selected()) && getSellPrice(selected()) != null ? zone : null;
    if (target?.closest?.('.sell-zone')) return selected() && canSellItem(selected()) && getSellPrice(selected()) != null ? 'sell' : null;
    if (target?.closest?.('.artifact-container-zone')) return 'storage';
    return null;
  }
  function onPointerUp(event) {
    if (!pointer || event.pointerId !== pointer.id) return;
    const current = pointer;
    const cell = boardAt(event.clientX, event.clientY);
    clearPointer();
    if (!current.moved) { lastTap = { x: event.clientX, y: event.clientY, time: Date.now() }; return; }
    event.preventDefault();
    if (current.offer) {
      if (!cell) { cancel(); return; }
      const result = evaluate(current.item, cell.x - current.offsetX, cell.y - current.offsetY);
      state.selectedId = ''; state.rotationDraft = null; state.preview = null; state.contextMenuOpen = false;
      if (!result.ok) { message(result.reason); return; }
      const purchaseGeneration = generation;
      state.busy = true;
      Promise.resolve().then(() => onPurchase(current.offer, { x: result.item.x, y: result.item.y, rotated: result.item.rotated || 0 }))
        .then((saved) => { if (!disposed && generation === purchaseGeneration) message(saved === false || saved === null ? 'save_failed' : ''); })
        .catch(() => { if (!disposed && generation === purchaseGeneration) message('save_failed'); })
        .finally(() => { state.busy = false; });
      return;
    }
    if (cell) void commit(evaluate(current.item, cell.x - current.offsetX, cell.y - current.offsetY), 'place', true);
    else {
      state.preview = null;
      const destination = dropTargetAt(event.clientX, event.clientY);
      if (destination === 'sell') void sell();
      else if (destination === 'storage') void unplace(current.item);
      else cancel();
    }
  }
  function onLostPointerCapture(event) {
    // Touch implicit capture on a child is released while capture transfers to root.
    if (event.target && event.target !== root) return;
    onPointerCancel(event);
  }
  function onGlobalPointerUp(event) { onPointerUp(event); }
  function onPointerCancel(event) {
    if (pointer && (event.pointerId == null || pointer.id === event.pointerId)) {
      cancel();
    }
  }
  function onClick(event) {
    if (ignoreEvent(event)) return;
    if (Date.now() < suppressClickUntil && !event.target?.closest?.('.backpack-interaction-action, [data-backpack-context-action]')) { event.preventDefault(); event.stopImmediatePropagation(); return; }
    if (state.selectedId && !event.target?.closest?.('[data-backpack-interaction-board], [data-backpack-row-id], [data-backpack-context-action], .backpack-interaction-controls, [data-backpack-drop-zone], .artifact-container-zone, .sell-zone')) cancel();
  }
  function onOutsidePointerDown(event) {
    if (ignoreEvent(event)) return;
    if (!pointer && state.selectedId && root?.contains && !root.contains(event.target)) cancel();
  }
  function onKey(event) {
    if (ignoreEvent(event)) return;
    if (event.key === 'Escape') cancel();
    if (event.key?.toLowerCase() === 'r' && state.selectedId
      && !event.target?.closest?.('input, textarea, select, [contenteditable=true]')) { event.preventDefault(); void rotate(); }
  }
  const listeners = [
    ['dragstart', (event) => { if (event.target?.closest?.('[data-backpack-row-id], [data-backpack-shop-id], [data-backpack-interaction-board]')) event.preventDefault(); }, true],
    ['pointerdown', onPointerDown, true], ['pointermove', onPointerMove, { passive: false }],
    ['pointerup', onPointerUp, { passive: false }], ['pointercancel', onPointerCancel, true],
    ['lostpointercapture', onLostPointerCapture, true], ['click', onClick, true]
  ];
  function detach() {
    generation += 1;
    for (const [name, listener, options] of listeners) root?.removeEventListener?.(name, listener, options);
    doc?.removeEventListener?.('keydown', onKey);
    doc?.removeEventListener?.('pointerdown', onOutsidePointerDown);
    doc?.removeEventListener?.('pointerup', onGlobalPointerUp);
    doc?.removeEventListener?.('pointercancel', onPointerCancel);
    win?.removeEventListener?.('blur', onPointerCancel);
    clearPointer();
    clearTimeout(messageTimer);
    state.preview = null;
    state.rotationDraft = null;
    root = null;
    disposed = true;
  }
  function attach(element) {
    if (root === element) return;
    detach();
    disposed = false;
    root = element;
    for (const [name, listener, options] of listeners) root?.addEventListener?.(name, listener, options);
    doc?.addEventListener?.('keydown', onKey);
    doc?.addEventListener?.('pointerdown', onOutsidePointerDown);
    doc?.addEventListener?.('pointerup', onGlobalPointerUp);
    doc?.addEventListener?.('pointercancel', onPointerCancel);
    win?.addEventListener?.('blur', onPointerCancel);
  }
  function clickCell(cell) {
    if (state.selectedId && !state.selectedLocked) void placeAt(cell);
    else { const item = bagAt(cell); if (item) select(item); }
  }
  return {
    state, select, previewAt, placeAt, rotate, unplace, autoPlace, cancel, sell,
    canSell: () => !pointer?.offer && typeof onSell === 'function' && !!selected() && canSellItem(selected()) && !(bag(selected()) && isLockedBag(selected())), isBusy: blocked,
    getSellPrice: () => { const item = selected(); return item ? getSellPrice(item) : null; },
    attach, detach, clickCell, getRows: rows, getSelectedItem: selected
  };
}
