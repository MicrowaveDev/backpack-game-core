import {
  formatWalletBundlePrice as formatCoreWalletBundlePrice,
  summarizeWalletPurchaseSurface
} from '@microwavedev/backpack-game-core/client-view-model';

export const walletComputed = {
  walletBalance() {
    return this.walletPurchaseSurface.balance;
  },
  walletSurface() {
    return this.resolveWalletSurface?.() || 'web';
  },
  walletBundles() {
    return this.walletPurchaseSurface.bundles;
  },
  walletPurchaseStatusText() {
    return this.walletPurchaseSurface.statusText;
  },
  walletPurchaseSurface() {
    return summarizeWalletPurchaseSurface({
      wallet: this.state.bootstrap?.wallet,
      player: this.state.bootstrap?.player,
      bundles: this.state.walletBundles,
      bundleSurface: this.state.walletBundlesSurface,
      surface: this.walletSurface,
      status: this.state.walletPurchaseStatus,
      support: this.state.appConfig?.paymentSupport || {},
      labels: {
        support: this.t.walletSupport,
        terms: this.t.walletTerms,
        status: {
          opening: this.t.walletPayment_opening,
          opened: this.t.walletPayment_opened,
          pending: this.t.walletPayment_pending,
          confirmed: this.t.walletPayment_confirmed,
          expired: this.t.walletPayment_expired,
          failed: this.t.walletPayment_failed
        }
      }
    });
  },
};

// Content only. The host owns the heading, balance, dismissal and placement.
export const WalletPanel = {
  name: 'WalletPanel',
  props: ['state', 't', 'resolveWalletSurface', 'retryLabel'],
  emits: ['load-wallet-bundles', 'purchase-wallet'],
  computed: walletComputed,
  mounted() {
    if (!this.walletBundles.length || this.state.walletBundlesSurface !== this.walletSurface) this.load();
  },
  methods: {
    load() {
      if (!this.state.walletBundlesLoading) this.$emit('load-wallet-bundles', { surface: this.walletSurface });
    },
    handleWalletPurchase(bundle) {
      this.$emit('purchase-wallet', {
        bundleId: bundle.id,
        provider: bundle.provider,
        surface: this.walletSurface
      });
    },
    walletProviderLabel(provider) {
      return this.t[`walletProvider_${provider}`] || provider;
    },
    formatWalletBundlePrice(bundle) {
      return formatCoreWalletBundlePrice(bundle);
    },
    paymentSupportEntries() {
      return this.walletPurchaseSurface.supportEntries;
    },
  },
  template: `
    <p v-if="state.walletBundlesLoading" class="home-wallet-shop-note">{{ t.loading }}</p>
    <div v-else-if="walletBundles.length" class="home-wallet-bundles">
      <button
        v-for="bundle in walletBundles"
        :key="bundle.provider + ':' + bundle.id"
        class="home-wallet-bundle"
        @click="handleWalletPurchase(bundle)"
      >
        <strong>+{{ bundle.walletAmount }}</strong>
        <span>{{ walletProviderLabel(bundle.provider) }} · {{ formatWalletBundlePrice(bundle) }}</span>
      </button>
    </div>
    <template v-else>
      <p class="home-wallet-shop-note">{{ t.walletBundlesUnavailable }}</p>
      <button v-if="retryLabel" type="button" @click="load">{{ retryLabel }}</button>
    </template>
    <p class="home-wallet-shop-note">{{ t.walletPaymentNote }}</p>
    <p v-if="walletPurchaseStatusText" class="home-wallet-shop-status">{{ walletPurchaseStatusText }}</p>
    <div v-if="paymentSupportEntries().length" class="home-wallet-links">
      <a v-for="link in paymentSupportEntries()" :key="link.label" :href="link.url" target="_blank" rel="noopener noreferrer">{{ link.label }}</a>
    </div>
  `
};
