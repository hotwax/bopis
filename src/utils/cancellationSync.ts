// How Maarg syncs OMS cancellations to Shopify: two DataFeeds push each cancellation as it happens,
// one for whole-order cancellations and one for item cancellations. A feed only runs when its type is
// real-time push; the seeded type (DTFDTP_MAN_PULL) leaves it off. Keep this knowledge here so a
// backend change to how cancellations sync is a change to this file only.
export const CANCELLATION_SYNC_FEED_IDS = ["ShopifyOrderCancelFeed", "ShopifyOrderItemCancelFeed"] as const;
export const REAL_TIME_FEED_TYPE = "DTFDTP_RT_PUSH";

// ShopifyShopSetting that decides whether the refund created for a synced cancellation moves money.
export const PROCESS_REFUND_SETTING_TYPE = "SHPFY_PROC_REFUND";

export const isRealTimeFeed = (dataFeed: any): boolean => dataFeed?.dataFeedTypeEnumId === REAL_TIME_FEED_TYPE;

// The setting is stored as "Y"/"N"; an unset setting means refund processing is off.
export const isSettingEnabled = (settingValue: any): boolean => ["y", "true"].includes(String(settingValue ?? "").trim().toLowerCase());
