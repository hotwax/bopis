import { createPinia, setActivePinia } from "pinia";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => vi.fn());
const loggerError = vi.hoisted(() => vi.fn());

vi.mock("@common", () => ({
  api,
  commonUtil: { hasError: (resp: any) => !!resp?.data?._ERROR_MESSAGE_ },
  emitter: { emit: vi.fn() },
  logger: { error: loggerError, warn: vi.fn() },
  translate: (key: string) => key,
  useSolrSearch: () => ({})
}));
vi.mock("@/utils/orderUtil", () => ({ orderUtil: {} }));
vi.mock("@/store/productStore", () => ({ useProductStore: () => ({}) }));
vi.mock("@/store/product", () => ({ useProductStore: () => ({}) }));
vi.mock("@/store/user", () => ({ useUserStore: () => ({}) }));

const { useOrderStore } = await import("@/store/order");
const { isRealTimeFeed, isSettingEnabled } = await import("@/utils/cancellationSync");

type Backend = {
  feeds?: Record<string, string | Error>;
  shops?: any[] | Error;
  settings?: any[] | Error;
};

// Answers each endpoint the store calls from a description of the backend state.
function mockBackend({ feeds = {}, shops = [], settings = [] }: Backend) {
  api.mockImplementation(({ url }: any) => Promise.resolve().then(() => {
    const feedId = url.match(/^admin\/dataFeeds\/(.+)$/)?.[1];
    if(feedId) {
      const type = feeds[feedId];
      if(type instanceof Error) {throw type;}

      return { data: { dataFeedId: feedId, dataFeedTypeEnumId: type ?? "DTFDTP_MAN_PULL" } };
    }
    if(url === "sob/shopify/shops") {
      if(shops instanceof Error) {throw shops;}

      return { data: shops };
    }
    if(url === "sob/shopify/shopSetting") {
      if(settings instanceof Error) {throw settings;}

      return { data: settings };
    }
    throw new Error(`unexpected url ${url}`);
  }));
}

const bothFeedsOn = { ShopifyOrderCancelFeed: "DTFDTP_RT_PUSH", ShopifyOrderItemCancelFeed: "DTFDTP_RT_PUSH" };

describe("order store cancellation sync status", () => {
  beforeEach(() => {
    setActivePinia(createPinia());
    api.mockReset();
    loggerError.mockReset();
  });

  it("reports sync and refund on when both feeds push in real time and the shop processes refunds", async () => {
    mockBackend({
      feeds: bothFeedsOn,
      shops: [{ shopId: "SHOP_1" }],
      settings: [{ shopId: "SHOP_1", settingTypeEnumId: "SHPFY_PROC_REFUND", settingValue: "Y" }]
    });

    await expect(useOrderStore().fetchCancellationSyncStatus("STORE")).resolves.toEqual({ isCancellationSyncEnabled: true, isProcessRefundEnabled: true });

    const urls = api.mock.calls.map(([config]) => config.url);
    expect(urls).toEqual(expect.arrayContaining([
      "admin/dataFeeds/ShopifyOrderCancelFeed",
      "admin/dataFeeds/ShopifyOrderItemCancelFeed",
      "sob/shopify/shops",
      "sob/shopify/shopSetting"
    ]));
    expect(api.mock.calls.every(([config]) => config.baseURL === undefined)).toBe(true);
    expect(api.mock.calls.find(([config]) => config.url === "sob/shopify/shops")[0].params).toMatchObject({ productStoreId: "STORE" });
    expect(api.mock.calls.find(([config]) => config.url === "sob/shopify/shopSetting")[0].params)
      .toMatchObject({ shopId: "SHOP_1", shopId_op: "in", settingTypeEnumId: "SHPFY_PROC_REFUND" });
  });

  it("reports sync off when the feeds keep the seeded manual-pull type", async () => {
    mockBackend({ shops: [{ shopId: "SHOP_1" }], settings: [{ shopId: "SHOP_1", settingValue: "Y" }] });

    await expect(useOrderStore().fetchCancellationSyncStatus("STORE")).resolves.toEqual({ isCancellationSyncEnabled: false, isProcessRefundEnabled: true });
  });

  it("reports sync off when only one of the two feeds is real time", async () => {
    mockBackend({ feeds: { ShopifyOrderItemCancelFeed: "DTFDTP_RT_PUSH" } });

    expect((await useOrderStore().fetchCancellationSyncStatus("STORE")).isCancellationSyncEnabled).toBe(false);
  });

  it("reports refund off when a shop of the store has no setting or has it off", async () => {
    mockBackend({
      feeds: bothFeedsOn,
      shops: [{ shopId: "SHOP_1" }, { shopId: "SHOP_2" }],
      settings: [{ shopId: "SHOP_1", settingValue: "Y" }]
    });
    expect((await useOrderStore().fetchCancellationSyncStatus("STORE")).isProcessRefundEnabled).toBe(false);

    mockBackend({ feeds: bothFeedsOn, shops: [{ shopId: "SHOP_1" }], settings: [{ shopId: "SHOP_1", settingValue: "N" }] });
    expect((await useOrderStore().fetchCancellationSyncStatus("STORE")).isProcessRefundEnabled).toBe(false);
  });

  it("reports refund off without asking for settings when the store has no Shopify shop", async () => {
    mockBackend({ feeds: bothFeedsOn, shops: [] });

    expect(await useOrderStore().fetchCancellationSyncStatus("STORE")).toEqual({ isCancellationSyncEnabled: true, isProcessRefundEnabled: false });
    expect(api.mock.calls.some(([config]) => config.url === "sob/shopify/shopSetting")).toBe(false);
  });

  it("reports sync off when a feed can't be read, keeping the refund answer, and logs the failure", async () => {
    mockBackend({ feeds: { ...bothFeedsOn, ShopifyOrderItemCancelFeed: new Error("500") }, shops: [{ shopId: "SHOP_1" }], settings: [{ shopId: "SHOP_1", settingValue: "Y" }] });

    expect(await useOrderStore().fetchCancellationSyncStatus("STORE")).toEqual({ isCancellationSyncEnabled: false, isProcessRefundEnabled: true });
    expect(loggerError).toHaveBeenCalledTimes(1);
  });

  // Store managers get a 403 from sob/*, which is granted to admins only: refund is then unknown, not off.
  it("reports refund as unknown (null), not off, when the shops or settings can't be read", async () => {
    mockBackend({ feeds: bothFeedsOn, shops: new Error("403") });
    expect(await useOrderStore().fetchCancellationSyncStatus("STORE")).toEqual({ isCancellationSyncEnabled: true, isProcessRefundEnabled: null });
    expect(loggerError).toHaveBeenCalledTimes(1);

    loggerError.mockReset();
    mockBackend({ feeds: bothFeedsOn, shops: [{ shopId: "SHOP_1" }], settings: new Error("403") });
    expect(await useOrderStore().fetchCancellationSyncStatus("STORE")).toEqual({ isCancellationSyncEnabled: true, isProcessRefundEnabled: null });
    expect(loggerError).toHaveBeenCalledTimes(1);
  });

  it("makes no call to the OFBiz job API", async () => {
    mockBackend({ feeds: bothFeedsOn });
    await useOrderStore().fetchCancellationSyncStatus("");

    expect(api.mock.calls.some(([config]) => /findJobs|shopifyShops/.test(config.url))).toBe(false);
  });
});

describe("cancellationSync helpers", () => {
  it("treats only real-time push feeds as on", () => {
    expect(isRealTimeFeed({ dataFeedTypeEnumId: "DTFDTP_RT_PUSH" })).toBe(true);
    expect(isRealTimeFeed({ dataFeedTypeEnumId: "DTFDTP_MAN_PULL" })).toBe(false);
    expect(isRealTimeFeed(undefined)).toBe(false);
  });

  it("reads Y or true as an enabled setting, anything else as off", () => {
    expect(isSettingEnabled("Y")).toBe(true);
    expect(isSettingEnabled("true")).toBe(true);
    expect(isSettingEnabled("N")).toBe(false);
    expect(isSettingEnabled(undefined)).toBe(false);
  });
});
