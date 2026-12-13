import {
  createProfileAssetPurchaseSpendMutation,
  isWindowFrame,
  isWindowFrameId,
  normalizeProfileAssetEquipmentRow,
  normalizeProfileAssetInstanceRow,
  profileAssetAcquisitionSource,
  validateProfileAssetEquipment
} from './profile-state.js';

const target = { slot: 'window_frame', targetType: 'profile', targetId: 'self' };

function fail(code, offer = null) {
  throw Object.assign(new Error(code), { code, offer });
}

function catalogFor(config) {
  if (config == null) return [];
  const seen = new Set();
  const catalog = config.map(({ assetId, access, price, currencyCode }) => {
    if (!isWindowFrameId(assetId) ||
        seen.has(assetId) || !['default', 'preview', 'offer', 'owned'].includes(access)) {
      fail('invalid_frame_catalog');
    }
    seen.add(assetId);
    if (access !== 'offer') {
      if (price != null || currencyCode != null) fail('invalid_frame_catalog');
      return { ...target, assetId, access };
    }
    if (!Number.isSafeInteger(price) || price < 0 ||
        typeof currencyCode !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(currencyCode)) {
      fail('invalid_frame_catalog');
    }
    const offerVersion = JSON.stringify([assetId, price, currencyCode]);
    return { ...target, assetId, access, price, currencyCode, offerVersion };
  });
  if (catalog.filter(asset => asset.access === 'default').length !== 1) fail('invalid_frame_catalog');
  return catalog;
}

function resolve(playerId, { catalog, instances, equipped }) {
  const assets = catalogFor(catalog);
  const grants = instances.filter(row => row.status === 'active')
    .map(normalizeProfileAssetInstanceRow)
    .filter(row => row.playerId === playerId && row.id && isWindowFrameId(row.assetId));
  const saved = equipped.map(normalizeProfileAssetEquipmentRow)
    .find(row => isWindowFrame(row) && row.playerId === playerId);
  const items = assets.map(asset => {
    const instance = grants.find(row => row.assetId === asset.assetId);
    const validation = validateProfileAssetEquipment({ asset, instance, playerId });
    const owned = asset.access === 'default' || Boolean(instance);
    return { ...asset, owned, canEquip: validation.ok, canAcquire: asset.access === 'offer' && !owned,
      assetInstanceId: validation.assetInstanceId ?? null };
  });
  const selected = items.find(item => item.canEquip && item.assetId === saved?.assetId &&
    item.assetInstanceId === saved.assetInstanceId) ?? items.find(item => item.access === 'default');
  return { items, selectedId: selected?.assetId ?? null, grants };
}

function requirePlayer(playerId) {
  if (typeof playerId !== 'string' || !playerId.trim()) fail('player_required');
}

// The host authenticates playerId separately from the request. atomic must
// serialize with wallet writes and load a fresh snapshot under that lock.
export function createWindowFrameService({ read, atomic }) {
  return {
    async getState(playerId) {
      requirePlayer(playerId);
      const { items, selectedId } = resolve(playerId, await read(playerId));
      return { items, selectedId };
    },

    async acquire(playerId, assetId, { offerVersion, idempotencyKey } = {}) {
      requirePlayer(playerId);
      if (typeof idempotencyKey !== 'string' || !/^[a-zA-Z0-9_.:-]{1,128}$/.test(idempotencyKey)) {
        fail('invalid_intent');
      }
      return atomic(playerId, async tx => {
        const { items, grants } = resolve(playerId, tx.snapshot);
        const item = items.find(asset => asset.assetId === assetId);
        if (!item || (!item.canEquip && !item.canAcquire)) fail('frame_unavailable');
        const previous = grants.find(row => row.metadata.frameIntent === idempotencyKey);
        if (previous && previous.assetId !== assetId) fail('intent_conflict');
        if (item.owned) return { assetId, alreadyOwned: true };
        if (offerVersion !== item.offerVersion) fail('offer_changed', item);

        let acquisitionSourceId = null;
        if (item.price > 0) {
          const spend = createProfileAssetPurchaseSpendMutation(item, { playerId, idempotencyKey });
          const receipt = await tx.spend(spend);
          if (!receipt?.id || receipt.playerId !== playerId || receipt.sourceId !== assetId ||
              receipt.currencyCode !== item.currencyCode || receipt.delta !== -item.price ||
              receipt.idempotencyKey !== spend.idempotencyKey) fail('invalid_frame_debit');
          acquisitionSourceId = receipt.id;
        }
        await tx.grant({
          playerId, assetId, acquisitionSource: profileAssetAcquisitionSource(item), acquisitionSourceId,
          metadata: { frameIntent: idempotencyKey, offerVersion, price: item.price, currencyCode: item.currencyCode }
        });
        return { assetId, alreadyOwned: false };
      });
    },

    async equip(playerId, assetId) {
      requirePlayer(playerId);
      return atomic(playerId, async tx => {
        const { items } = resolve(playerId, tx.snapshot);
        const item = items.find(asset => asset.assetId === assetId);
        if (!item) fail('frame_unavailable');
        if (!item.canEquip) fail('asset_not_owned');
        const equipment = { ...target, playerId, assetId, assetInstanceId: item.assetInstanceId };
        await tx.setEquipment(equipment);
        return equipment;
      });
    }
  };
}
