import test from 'node:test';
import assert from 'node:assert/strict';
import { GameDialog } from '@microwavedev/backpack-game-core/vue/components';

test('GameDialog owns one native modal lifetime and wraps keyboard focus', () => {
  const calls = [];
  const button = name => ({
    tabIndex: 0, matches: () => false, closest: () => null, getClientRects: () => [1],
    focus: () => calls.push(name)
  });
  const close = button('close');
  const action = button('action');
  const dialog = {
    showModal: () => calls.push('open'), close: () => calls.push('unmount'),
    ownerDocument: { activeElement: close },
    querySelectorAll: () => [close, action, { ...button('hidden'), getClientRects: () => [] }]
  };
  const vm = { $refs: { dialog, close }, ...GameDialog.methods };
  const style = globalThis.getComputedStyle;
  try {
    globalThis.getComputedStyle = () => ({ visibility: 'visible' });
    GameDialog.mounted.call(vm);
    const event = { preventDefault: () => calls.push('wrap') };
    vm.cycle(event);
    vm.cycle({ ...event, shiftKey: true });
    dialog.ownerDocument.activeElement = action;
    vm.cycle(event);
    GameDialog.beforeUnmount.call(vm);
    assert.deepEqual(calls, ['open', 'close', 'wrap', 'action', 'wrap', 'close', 'unmount']);
  } finally {
    if (style) globalThis.getComputedStyle = style;
    else delete globalThis.getComputedStyle;
  }
});
