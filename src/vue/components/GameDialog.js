// Mount once per modal journey. The owner decides whether Back replaces
// the contents or unmounts this dialog. Native modality makes siblings inert.
export const GameDialog = {
  name: 'GameDialog',
  props: {
    title: { type: String, required: true },
    closeLabel: { type: String, required: true }
  },
  emits: ['back'],
  mounted() {
    this.$refs.dialog.showModal();
    this.focusStart();
  },
  beforeUnmount() {
    this.$refs.dialog.close();
  },
  methods: {
    focusStart() {
      this.$refs.close.focus({ preventScroll: true });
    },
    cycle(event) {
      const dialog = this.$refs.dialog;
      const items = [...dialog.querySelectorAll(
        'button, a[href], input, textarea, select, [tabindex], [contenteditable="true"]'
      )].filter(node => node.tabIndex >= 0 && !node.matches(':disabled') &&
        !node.closest('[inert]') && node.getClientRects().length && getComputedStyle(node).visibility === 'visible');
      const index = items.indexOf(dialog.ownerDocument.activeElement);
      if (index < 0 || index === (event.shiftKey ? 0 : items.length - 1)) {
        event.preventDefault();
        items.at(event.shiftKey ? -1 : 0)?.focus();
      }
    }
  },
  template: `
    <dialog ref="dialog" :aria-label="title" @cancel.prevent="$emit('back')"
      @keydown.tab="cycle" @click.self="$emit('back')">
      <header>
        <h2>{{ title }}</h2>
        <button ref="close" type="button" :aria-label="closeLabel" @click="$emit('back')">
          <slot name="close">×</slot>
        </button>
      </header>
      <slot></slot>
      <footer v-if="$slots.actions"><slot name="actions"></slot></footer>
    </dialog>
  `
};
