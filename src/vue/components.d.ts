export interface VueComponentOption {
  name?: string;
  props?: Record<string, unknown>;
  computed?: Record<string, unknown>;
  methods?: Record<string, unknown>;
  template?: string;
  [key: string]: unknown;
}

export declare const AssetRollResultPanel: VueComponentOption;
export declare const AchievementBadge: VueComponentOption;
export declare const ArtifactCatalogBrowser: VueComponentOption;
export declare const ArtifactGridBoard: VueComponentOption;
export declare const ArtifactStatSummary: VueComponentOption;
export declare const BackpackZone: VueComponentOption;
export declare const StorageZone: VueComponentOption;
export declare const CatalogPageScreen: VueComponentOption;
export declare const FighterCard: VueComponentOption;
export declare const FusionReveal: VueComponentOption;
export declare function createGoogleIdentityConfig(options: {
  clientId: string;
  uxMode?: 'popup' | 'redirect';
  loginUri?: string;
  onCredential: (credential: string) => void;
}): Record<string, unknown>;
export declare const GoogleIdentityButton: VueComponentOption;
export declare const HomeSocialSidebar: VueComponentOption;
export declare const InventoryZone: VueComponentOption;
export declare const PrepScreen: VueComponentOption;
export declare const PrepActions: VueComponentOption;
export declare const RecipeCard: VueComponentOption;
export declare const RecipeList: VueComponentOption;
export declare const ReplayDuel: VueComponentOption;
export declare const ReplayScreen: VueComponentOption;
export declare const RunHud: VueComponentOption;
export declare const RunCompleteScreen: VueComponentOption;
export declare const RunSummaryScreen: VueComponentOption;
export declare const SellZone: VueComponentOption;
export declare const GachaOddsTable: VueComponentOption;
export declare const ShopZone: VueComponentOption;
export declare const ArtifactTile: VueComponentOption;
export declare const BackpackGrid: VueComponentOption;
export declare const BattleLog: VueComponentOption;
export declare const SeasonRankEmblem: VueComponentOption;
export declare const ShopItemRow: VueComponentOption;
export declare const ShopItemList: VueComponentOption;
export declare const TutorialPopup: VueComponentOption;
export declare const GachaPackCard: VueComponentOption;
export declare const GachaPackCardList: VueComponentOption;

export declare const BackpackInteractionControls: VueComponentOption;

export declare const BackpackSaleAction: VueComponentOption;
export declare const GameDialog: VueComponentOption;
export declare const ActivityFeed: VueComponentOption;
export declare const WalletPanel: VueComponentOption;
