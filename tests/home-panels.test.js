import test from 'node:test';
import assert from 'node:assert/strict';
import { ArtifactCatalogBrowser, WalletPanel, ActivityFeed, HomeSocialSidebar } from '@microwavedev/backpack-game-core/vue/components';
import { CharactersScreen, HomeScreen } from '@microwavedev/backpack-game-core/vue/pages';

test('Home embeds the public panels without another close action or dialog', () => {
  assert.equal(HomeScreen.components.WalletPanel, WalletPanel);
  assert.equal(HomeSocialSidebar.components.ActivityFeed, ActivityFeed);
  for (const panel of [WalletPanel, ActivityFeed]) assert.doesNotMatch(panel.template, /dialog|close/);
  assert.match(ActivityFeed.template, /group.items/);
  assert.match(ActivityFeed.template, /noNotificationsYet/);
});

test('Wallet uses the host surface, reuses its bundles and forwards the purchase identity', () => {
  const events = [];
  const vm = { ...WalletPanel.methods, state: { walletBundlesSurface: 'web' }, walletSurface: 'web',
    walletBundles: [{ id: 'a', provider: 'test' }], $emit: (...event) => events.push(event) };
  WalletPanel.mounted.call(vm);
  vm.walletSurface = 'app';
  WalletPanel.mounted.call(vm);
  vm.state.walletBundlesLoading = true;
  vm.load();
  vm.handleWalletPurchase(vm.walletBundles[0]);
  assert.deepEqual(events, [
    ['load-wallet-bundles', { surface: 'app' }],
    ['purchase-wallet', { bundleId: 'a', provider: 'test', surface: 'app' }]
  ]);
});

test('Native character buttons leave keyboard activation to the browser', () => {
  const calls = [];
  for (const nativeButtons of [true, false]) {
    CharactersScreen.methods.onEnter.call({ nativeButtons, $emit: (...event) => calls.push(event) },
      { preventDefault: () => calls.push('prevent') }, 'hero');
  }
  assert.deepEqual(calls, ['prevent', ['select-character', 'hero']]);
});

test('Catalog recipe buttons accept accessible labels from the host', () => {
  assert.equal(ArtifactCatalogBrowser.props.artifactLabel, Function);
  assert.doesNotMatch(ArtifactCatalogBrowser.template, /recipeFlowClass" aria-hidden/);
  assert.match(ArtifactCatalogBrowser.template, /artifactLabel\?\.\(ingredient\)/);
  assert.match(ArtifactCatalogBrowser.template, /artifactLabel\?\.\(recipeResult\)/);
});
