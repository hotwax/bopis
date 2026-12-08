import { commonUtil, firebaseMessaging, logger, translate, useNotificationStore } from "@common";
import { alertForNotification } from "@/utils/firebaseUtil";
import { useNotificationHistoryStore } from "@/store/notificationHistory";

/**
 * Announce new open orders by diffing the open order list, rather than by waiting for a push to
 * arrive. The list is fetched by the app-level watcher (services/openOrderWatcher), not by a page.
 *
 * This is not a replacement for push: it can only fire while the app is open and running, so a
 * closed or suspended device still hears nothing. It covers the case where the app IS open, which
 * is exactly where push has been unreliable, and it depends on none of the push chain - no token,
 * no subscription, no topic, no service worker registration, no backend publish.
 */

/**
 * Enum id of the "new order" notification preference. Hardcoded the way the product store setting
 * ids are: it is stable OMS data, and the app already reads none of it back from the API.
 */
const NEW_ORDER_ENUM_ID = "NEW_BOPIS_ODR";

/**
 * Whether this device is subscribed to new order notifications for this facility.
 *
 * Read from getAllNotificationPrefs rather than getNotificationPrefs: only the former is loaded at
 * login, and the Orders screen never calls fetchNotificationPreferences, so the latter is usually
 * empty here. Those rows are already scoped to this device, so this answers "is THIS device
 * subscribed", which is the question that matters for an alert raised on this device.
 */
function isSubscribedToNewOrders(facilityId: string) {
  const topicName = firebaseMessaging.generateTopicName(commonUtil.getOMSInstanceName(), facilityId, NEW_ORDER_ENUM_ID);

  return (useNotificationStore().getAllNotificationPrefs || []).some((pref: any) => pref?.topic === topicName);
}

let trackedFacilityId = "";
/** null means nothing has been observed yet for this facility, which is not the same as "none". */
let seenOrderIds: Set<string> | null = null;
let previousOpenOrderIds = new Set<string>();

interface SyncOpenOrdersArgs {
  facilityId: string;
  orders: any[];
  /** A filtered list is not the facility's full set of open orders, see below. */
  isSearchActive?: boolean;
}

/** Drops the baseline so the next observation seeds silently instead of announcing. */
export function resetNewOrderTracking() {
  if (trackedFacilityId) {
    logger.info(`BOPIS open orders event=reset facilityId=${trackedFacilityId} openCount=${previousOpenOrderIds.size}`);
  }
  trackedFacilityId = "";
  seenOrderIds = null;
  previousOpenOrderIds.clear();
}

/**
 * One order, in the shape an FCM data message arrives in, so every consumer downstream reads it
 * the same way whether it came from push or from the diff.
 */
/**
 * Items this facility is responsible for.
 *
 * An order can be split across facilities, so only the ship groups assigned here count - the
 * picker is being told what THEY have to pack, not how large the customer's order was. The
 * fallback covers a ship group that arrives without a facilityId rather than announcing "0 items".
 */
function countItemsForFacility(order: any, facilityId: string) {
  const shipGroups = order?.shipGroups || [];
  const facilityShipGroups = shipGroups.filter((shipGroup: any) => shipGroup?.facilityId === facilityId);
  const counted = facilityShipGroups.length ? facilityShipGroups : shipGroups;

  return counted.reduce((total: number, shipGroup: any) => total + (shipGroup?.items?.length || 0), 0);
}

function buildOrderBody(order: any, facilityId: string) {
  const itemCount = countItemsForFacility(order, facilityId);

  return `${order.customerName} has placed ${order.orderName || order.orderId} for ${itemCount} item${itemCount === 1 ? "" : "s"}`;
}

function buildOrderPayload(order: any, facilityId: string) {
  return {
    // toStoredNotification keys the history row on messageId, so deriving it from the order makes
    // a repeat announcement update that row rather than adding a duplicate.
    messageId: `local-order-${order.orderId}`,
    data: {
      title: translate("New Order"),
      body: buildOrderBody(order, facilityId),
      // showForegroundSystemNotification tags the banner with this, so re-announcing the same
      // order replaces its banner rather than stacking another.
      orderId: order.orderId
    }
  };
}

function buildAlertPayload(newOrders: any[], facilityId: string) {
  if (newOrders.length === 1) return buildOrderPayload(newOrders[0], facilityId);

  return {
    data: {
      title: translate("New Orders"),
      body: newOrders.map((order: any) => buildOrderBody(order, facilityId)).join(", ")
    }
  };
}

/**
 * Compare the current open orders against what has already been seen and alert on the difference.
 * Returns the orders judged new, so a caller can act on them without repeating the diff.
 */
export async function syncOpenOrders({ facilityId, orders, isSearchActive = false }: SyncOpenOrdersArgs) {
  if (!facilityId) return [];

  // A searched list is a subset, so it must neither seed nor be diffed: seeding from it would
  // treat every filtered-out order as new the moment the search is cleared, and diffing it would
  // announce orders that were already there.
  if (isSearchActive) return [];

  // A facility switch replaces the whole list, so the previous facility's baseline is meaningless.
  if (facilityId !== trackedFacilityId) {
    trackedFacilityId = facilityId;
    seenOrderIds = null;
  }

  const currentOrders = (orders || []).filter((order: any) => order?.orderId);
  const currentOpenOrderIds = new Set<string>(currentOrders.map((order: any) => order.orderId));

  // Startup, and the first observation after any reset, seeds silently. Orders already on screen
  // when the app opens are not news, and announcing them would be a burst of banners at login.
  if (seenOrderIds === null) {
    seenOrderIds = new Set(currentOpenOrderIds);
    previousOpenOrderIds = currentOpenOrderIds;
    logger.info(`BOPIS open orders event=baseline facilityId=${facilityId} openCount=${currentOpenOrderIds.size}`);
    return [];
  }

  const newOrders = currentOrders.filter((order: any) => !seenOrderIds?.has(order.orderId));
  for (const orderId of previousOpenOrderIds) {
    if (!currentOpenOrderIds.has(orderId)) {
      logger.info(`BOPIS open orders event=removed facilityId=${facilityId} orderId=${orderId}`);
    }
  }
  for (const orderId of currentOpenOrderIds) {
    if (!previousOpenOrderIds.has(orderId) && seenOrderIds.has(orderId)) {
      logger.info(`BOPIS open orders event=returned facilityId=${facilityId} orderId=${orderId}`);
    }
  }
  previousOpenOrderIds = currentOpenOrderIds;

  // Recorded before alerting so a failure to display cannot make the same order announce again
  // on every subsequent poll.
  currentOrders.forEach((order: any) => seenOrderIds?.add(order.orderId));

  if (!newOrders.length) return [];

  // Checked after the baseline is updated, not before: an unsubscribed stretch must not leave a
  // gap that gets announced in one burst when the preference is switched back on. The orders are
  // still returned, since they are new whether or not this device is told about them.
  const subscribed = isSubscribedToNewOrders(facilityId);
  for (const order of newOrders) {
    const outcome = subscribed ? "alert_requested" : "not_subscribed";
    logger.info(`BOPIS open orders event=discovered facilityId=${facilityId} orderId=${order.orderId} outcome=${outcome}`);
  }
  if (!subscribed) return newOrders;

  let stage = "history";
  try {
    // Every new order is recorded, not just the one named in a collapsed banner: the notifications
    // page is a log of orders rather than of alerts, and each row is keyed on its own order id.
    for (const order of newOrders) {
      await useNotificationHistoryStore().addNotification(buildOrderPayload(order, facilityId));
    }

    stage = "display";
    await alertForNotification(buildAlertPayload(newOrders, facilityId), { source: "open_order_watcher", orderCount: newOrders.length });
  } catch {
    logger.error(`BOPIS alert source=open_order_watcher event=failed facilityId=${facilityId} stage=${stage} orderCount=${newOrders.length}`);
  }

  return newOrders;
}

export const newOrderAlert = {
  syncOpenOrders,
  resetNewOrderTracking
}
