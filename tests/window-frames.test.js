import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createWindowFrameService, isWindowFrame, profileAssetIsOwned, validateProfileAssetEquipment
} from '@microwavedev/backpack-game-core/modules/assets';
import { createMushroomAssetServicePort } from '../src/server/ports/mushroom/economy/index.js';

const a = 'frame.one', b = 'frame.two', c = 'frame.base';
const base = { assetId: c, access: 'default' };
const offer = (assetId, price = 7, currencyCode = 'units') => ({ assetId, price, currencyCode, access: 'offer' });
const target = { slot: 'window_frame', targetType: 'profile', targetId: 'self' };
const portrait = { slot: 'portrait', targetType: 'character', targetId: 'hero', assetId: 'portrait.hero.default', price: 0 };
const request = (assetId, price = 7, idempotencyKey = 'k') =>
  ({ offerVersion: JSON.stringify([assetId, price, 'units']), idempotencyKey });

// Disposable adapter. Queue independent calls per account, then commit a
// private copy only after the whole callback succeeds.
function fixture(catalog = [offer(a), offer(b, 0), base]) {
  const account = playerId => ({
    balance: 10, ledger: [], instances: [], equipped: [{ ...portrait, playerId }], runCoins: 31
  });
  const db = { x: account('x'), y: account('y') };
  const queues = new Map();
  const options = { catalog };
  const service = createWindowFrameService({
    read: async id => ({ ...db[id], catalog: options.catalog }),
    atomic(id, work) {
      const pending = (queues.get(id) ?? Promise.resolve()).then(async () => {
        const draft = structuredClone(db[id]);
        const result = await work({
          snapshot: { ...draft, catalog: options.catalog },
          async spend(input) {
            if (draft.balance < input.amount) throw Error('insufficient');
            draft.balance -= input.amount;
            const receipt = { ...input, delta: -input.amount, id: 'receipt' };
            draft.ledger.push(receipt);
            return options.badReceipt ? null : receipt;
          },
          async grant(input) {
            draft.instances.push({ ...input, id: 'i-' + input.assetId, status: 'active' });
            if (options.rejectGrant) throw Error('grant failed');
          },
          async setEquipment(input) {
            draft.equipped = draft.equipped.filter(row => !isWindowFrame(row));
            draft.equipped.push(input);
            if (options.rejectEquip) throw Error('equip failed');
          }
        });
        db[id] = draft;
        if (options.timeout) throw Error('response lost');
        return result;
      });
      queues.set(id, pending.catch(() => {}));
      return pending;
    }
  });
  return { ...service, db, options };
}

test('[Req 14-I] AC1 exact equipment targets and isolated legacy portrait catalog', async () => {
  const valid = asset => validateProfileAssetEquipment({ asset }).ok;
  assert.ok(valid(portrait));
  assert.ok(valid({ ...base, ...target }));
  for (const override of [{ slot: 'portrait' }, { targetId: null }, { targetId: 'hero' },
    { targetType: 'character' }, { assetId: portrait.assetId }]) {
    assert.equal(valid({ ...target, ...base, ...override }), false);
  }
  assert.equal(valid({ ...portrait, assetId: a }), false);
  assert.equal(valid({ ...portrait, targetId: '' }), false);
  const writes = [];
  const port = createMushroomAssetServicePort({
    withWalletMutationLock: async (_id, work) => work(),
    withTransaction: async work => work({ query: async (sql, params) => {
      if (/UPDATE player_mushrooms/.test(sql)) writes.push(params);
      return { rowCount: 0, rows: [] };
    } }),
    createId: () => 'equipment', nowIso: () => '2026-01-01T00:00:00Z',
    PORTRAIT_VARIANTS: { hero: [{ id: 'default' }] }, portraitUrl: () => '/hero', env: {},
    query: async () => ({ rowCount: 1, rows: [{ asset_id: a, character_id: 'hero' }] })
  });
  assert.deepEqual((await port.getRuntimeAssetCatalog()).map(item => item.assetId), [portrait.assetId]);
  const pack = { ...port.getAssetPacks()[0], items: [{ assetId: a, rarity: 'common', dropWeight: 1 }] };
  assert.ok(port.validateAssetPack(pack).errors.some(error => error.code === 'item_asset_unknown'));
  await assert.rejects(port.equipAsset('x', a), { statusCode: 404 });
  await assert.rejects(port.purchaseAsset('x', a), { statusCode: 404 });
  assert.deepEqual(writes, []);
  assert.equal((await port.equipAsset('x', portrait.assetId)).portraitId, 'default');
  assert.deepEqual(writes, [['default', 'x', 'hero']]);
});

test('[Req 14-I] AC2 explicit read-only default, preview and disabled guard', async () => {
  const { db, getState, equip, acquire, options } = fixture([{ assetId: a, access: 'preview' }, base]);
  const before = structuredClone(db);
  assert.equal((await getState('x')).selectedId, c);
  for (const id of [a, b, portrait.assetId]) {
    await assert.rejects(equip('x', id));
    await assert.rejects(acquire('x', id, request(id)));
  }
  options.catalog = null;
  assert.deepEqual(await getState('x'), { items: [], selectedId: null });
  await assert.rejects(equip('x', c));
  await assert.rejects(acquire('x', a, request(a)));
  await assert.rejects(getState(''), { code: 'player_required' });
  assert.deepEqual(db, before);
});

test('[Req 14-I] AC3 validate current ID, amount and currency under lock, ignore forged inputs', async () => {
  const { db, options, getState, acquire } = fixture();
  const before = structuredClone(db);
  const pending = acquire('x', a, request(a));
  options.catalog = [offer(a, 9, 'other'), base];
  for (const attempt of [pending, ...[undefined, request(b, 9).offerVersion, request(a, 9).offerVersion]
    .map(offerVersion => acquire('x', a, { offerVersion, idempotencyKey: 'k' }))]) {
    await assert.rejects(attempt, error => error.code === 'offer_changed' &&
      error.offer.offerVersion === JSON.stringify([a, 9, 'other']));
  }
  assert.deepEqual(db, before);
  const { offerVersion } = (await getState('x')).items[0];
  await acquire('x', a, { offerVersion, idempotencyKey: 'k', price: 0, playerId: 'y', url: '/forged', assetId: b });
  assert.equal(db.x.balance, 1);
  assert.equal(db.x.ledger[0].currencyCode, 'other');
  assert.equal(db.x.instances[0].assetId, a);
  assert.equal(JSON.stringify(db).includes('/forged'), false);
  assert.deepEqual(db.y, before.y);
  for (const catalog of [[base, base], [offer(a)], [base, offer(portrait.assetId)],
    ...[-1, 0.2, '0', NaN, 2 ** 53].map(price => [base, offer(a, price)])]) {
    options.catalog = catalog;
    await assert.rejects(getState('x'), { code: 'invalid_frame_catalog' });
  }
});

test('[Req 14-I] AC4 zero-price grant survives repricing and explicit reset', async () => {
  const { db, options, getState, equip, acquire } = fixture();
  assert.equal(profileAssetIsOwned((await getState('x')).items[1]), false);
  await assert.rejects(equip('x', b), { code: 'asset_not_owned' });
  await acquire('x', b, request(b, 0));
  assert.equal(db.x.instances[0].acquisitionSource, 'free');
  assert.equal((await getState('x')).selectedId, c);
  const result = await equip('x', b);
  assert.equal('portraitId' in result, false);
  options.catalog = [base, offer(b, 9)];
  assert.equal((await getState('x')).selectedId, b);
  assert.ok((await acquire('x', b, request(b, 9, 'new'))).alreadyOwned);
  await equip('x', c);
  assert.equal(db.x.equipped.at(-1).assetId, c);
  assert.equal(db.x.equipped.at(-1).assetInstanceId, null);
  options.catalog = [{ assetId: b, access: 'owned' }, base];
  await equip('x', b);
  assert.equal(db.x.instances.length, 1);
  assert.equal(db.x.ledger.length, 0);
  assert.equal(db.x.balance, 10);
});

test('[Req 14-I] AC5 reconcile a lost response, reject key reuse and roll back failures', async () => {
  const { db, options, getState, acquire, equip } = fixture();
  const before = structuredClone(db);
  await assert.rejects(acquire('x', a, {}), { code: 'invalid_intent' });
  options.catalog = [base, offer(a, 11)];
  await assert.rejects(acquire('x', a, request(a, 11)), /insufficient/);
  options.catalog = [base, offer(a), offer(b, 0)];
  options.badReceipt = true;
  await assert.rejects(acquire('x', a, request(a)), /invalid_frame_debit/);
  options.badReceipt = false;
  options.rejectGrant = true;
  await assert.rejects(acquire('x', a, request(a)), /grant failed/);
  assert.deepEqual(db, before);
  options.rejectGrant = false;
  options.timeout = true;
  await assert.rejects(acquire('x', a, request(a)), /response lost/);
  options.timeout = false;
  assert.equal(db.x.balance, 3);
  assert.ok((await getState('x')).items.find(item => item.assetId === a).owned);
  assert.ok((await acquire('x', a, request(a))).alreadyOwned);
  await assert.rejects(acquire('x', b, request(b, 0)), /intent_conflict/);
  options.rejectEquip = true;
  await assert.rejects(equip('x', a), /equip failed/);
  assert.equal((await getState('x')).selectedId, c);
  assert.equal(db.x.ledger.length, 1);
  assert.equal(db.x.instances.length, 1);
});

test('[Req 14-I] AC6 concurrent tabs, independent accounts and one persistent choice', async () => {
  const { db, acquire, equip, getState } = fixture();
  const results = await Promise.all(['k', 'k', 'second'].map(key => acquire('x', a, request(a, 7, key))));
  assert.equal(results.filter(result => !result.alreadyOwned).length, 1);
  assert.equal(db.x.ledger.length, 1);
  assert.equal(db.x.instances.length, 1);
  await assert.rejects(equip('y', a));
  await Promise.all([acquire('x', b, request(b, 0, 'free')), acquire('y', a, request(a))]);
  await Promise.all([equip('x', a), equip('x', c), equip('y', a), equip('x', b)]);
  for (const [id, choice] of [['x', b], ['y', a]]) {
    assert.equal((await getState(id)).selectedId, choice);
    assert.equal(db[id].balance, 3);
    assert.equal(db[id].runCoins, 31);
    assert.equal(db[id].equipped.filter(isWindowFrame).length, 1);
    assert.deepEqual(db[id].equipped[0], { ...portrait, playerId: id });
  }
  for (const override of [{ playerId: 'y' }, { status: 'burned' }, { status: undefined }]) {
    db.x.instances[1] = { ...db.x.instances[1], playerId: 'x', status: 'active', ...override };
    const before = structuredClone(db);
    assert.equal((await getState('x')).selectedId, c);
    await assert.rejects(equip('x', b));
    assert.deepEqual(db, before);
  }
});

test('[Req 14-I] AC1 a malformed pack never exposes frame ownership or odds', async () => {
  const id = 'season_1_portraits';
  const items = [a, portrait.assetId].map(assetId => ({ assetId, rarity: 'common', dropWeight: 1 }));
  for (const database of [false, true]) {
    const port = createMushroomAssetServicePort({
      PORTRAIT_VARIANTS: { hero: [{ id: 'default' }] }, portraitUrl: () => '/hero',
      env: {
        ASSET_GACHA_ENABLED: 'true',
        ASSET_GACHA_DB_PACKS_ENABLED: String(database),
        ASSET_GACHA_PACK_OVERRIDES_JSON: JSON.stringify(database ? {} : { [id]: { items } })
      },
      query: async sql => {
        let rows = [];
        if (sql.includes('FROM asset_gacha_packs p')) rows = [{ id, roll_price_amount: 1 }];
        if (sql.includes('FROM asset_gacha_pack_items') && sql.includes('WHERE pack_id IN')) {
          rows = items.map(item => ({
            pack_id: id, asset_id: item.assetId, rarity: item.rarity, drop_weight: item.dropWeight
          }));
        }
        if (sql.includes('FROM player_asset_instances')) {
          rows = [{ id: 'instance', player_id: 'x', asset_id: a, status: 'active' }];
        }
        return { rows, rowCount: rows.length };
      }
    });
    const pack = await port.getRuntimeAssetPack(id);
    assert.equal(pack.source === 'database', database);
    assert.ok(port.validateAssetPack(pack).errors.some(error => error.code === 'item_asset_unknown'));
    assert.deepEqual(await port.getAssetPacksForPlayer('x'), []);
    if (!database) assert.throws(() => port.getPackOdds(id), { statusCode: 404 });
    await assert.rejects(port.getPackOddsForRuntime(id), { statusCode: 404 });
    await assert.rejects(port.rollAssetPack('x', id), /item_asset_unknown/);
    await assert.rejects(port.burnAssetPackDuplicates('x', id), /item_asset_unknown/);
  }
});
