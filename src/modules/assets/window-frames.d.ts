import type { ProfileAssetPurchaseSpendMutation } from './profile-state.js';

export type WindowFrameConfig = { assetId: string } & (
  | { access: 'default' | 'preview' | 'owned' }
  | { access: 'offer'; price: number; currencyCode: string }
);

type FrameTarget = { slot: 'window_frame'; targetType: 'profile'; targetId: 'self' };
type FrameEquipment = FrameTarget & { playerId: string; assetId: string; assetInstanceId: string | null };
export type WindowFrameItem = FrameTarget & WindowFrameConfig & {
  owned: boolean;
  canAcquire: boolean;
  canEquip: boolean;
  assetInstanceId: string | null;
  offerVersion?: string;
};

export interface WindowFrameSnapshot {
  /** null disables the catalog. Supply one explicit default otherwise. */
  catalog: readonly WindowFrameConfig[] | null;
  /** Include active grants even for delisted frames, with metadata and player ID. */
  instances: readonly Record<string, unknown>[];
  equipped: readonly Record<string, unknown>[];
}

export interface WindowFrameTransaction {
  snapshot: WindowFrameSnapshot;
  spend(input: ProfileAssetPurchaseSpendMutation): Promise<{
    id: string; playerId: string; sourceId: string; currencyCode: string; delta: number; idempotencyKey: string;
  }>;
  /** Insert one active instance. Reject on conflict to roll back the debit. */
  grant(input: {
    playerId: string; assetId: string; acquisitionSource: string; acquisitionSourceId: string | null;
    metadata: { frameIntent: string; offerVersion: string; price: number; currencyCode: string };
  }): Promise<void>;
  /** Upsert by player, slot, targetType and targetId. Reject on failure. */
  setEquipment(input: FrameEquipment): Promise<void>;
}

export function createWindowFrameService(adapter: {
  read(playerId: string): Promise<WindowFrameSnapshot>;
  /** Serialize per player with wallet writes, load current snapshot inside the
   * transaction, commit on success and roll back all writes on rejection. */
  atomic<T>(playerId: string, work: (tx: WindowFrameTransaction) => Promise<T>): Promise<T>;
}): {
  getState(playerId: string): Promise<{ items: WindowFrameItem[]; selectedId: string | null }>;
  acquire(playerId: string, assetId: string, request: {
    offerVersion: string; idempotencyKey: string;
  }): Promise<{ assetId: string; alreadyOwned: boolean }>;
  equip(playerId: string, assetId: string): Promise<FrameEquipment>;
};
