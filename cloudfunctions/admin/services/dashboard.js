'use strict';

const { countWhere, queryPage } = require('../db');
const { syncBatchView } = require('../views');

function chinaDayStart(now = new Date()) {
  const shifted = new Date(now.getTime() + 8 * 3600 * 1000);
  return new Date(Date.UTC(
    shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()
  ) - 8 * 3600 * 1000);
}

async function latestOne(db, collection, orderField) {
  const result = await db.collection(collection)
    .orderBy(orderField, 'desc')
    .limit(1)
    .get()
    .catch(() => ({ data: [] }));
  return result.data[0] || null;
}

async function getSummary(ctx) {
  const { db, _ } = ctx;
  const todayStart = chinaDayStart(ctx.now);
  const [
    pendingCustomers, approvedCustomers, rejectedCustomers, bannedCustomers,
    totalProducts, visibleProducts, outWithIncoming, negativeStock, missingLaunch,
    totalWishes, todayShared, totalFollowups, toContact, contacted, confirmed, offlineClosed, closed
  ] = await Promise.all([
    countWhere(db, 'customers', { status: 'pending' }),
    countWhere(db, 'customers', { status: 'approved' }),
    countWhere(db, 'customers', { status: 'rejected' }),
    countWhere(db, 'customers', { status: 'banned' }),
    countWhere(db, 'products', undefined),
    countWhere(db, 'products', { visible: true }),
    countWhere(db, 'products', { stock: _.lte(0), incoming: _.gt(0) }),
    countWhere(db, 'products', { stock: _.lt(0) }),
    countWhere(db, 'products', _.or([
      { launchDate: '' }, { launchDate: null }, { launchDate: _.exists(false) }
    ])),
    countWhere(db, 'wish_list', undefined),
    countWhere(db, 'wish_list', { sharedAt: _.gte(todayStart) }),
    countWhere(db, 'inquiry_followups', undefined),
    countWhere(db, 'inquiry_followups', { status: 'to_contact' }),
    countWhere(db, 'inquiry_followups', { status: 'contacted' }),
    countWhere(db, 'inquiry_followups', { status: 'confirmed' }),
    countWhere(db, 'inquiry_followups', { status: 'offline_closed' }),
    countWhere(db, 'inquiry_followups', { status: 'closed' })
  ]);

  const [latestStock, latestRank, latestSync] = await Promise.all([
    latestOne(db, 'products', 'stockUpdatedAt'),
    latestOne(db, 'products', 'rankUpdatedAt'),
    queryPage(db, 'sync_batches', {
      orderField: 'startedAt', order: 'desc', page: 1, pageSize: 5, skip: 0
    }).catch(() => ({ list: [], hasMore: false }))
  ]);

  const unrecorded = Math.max(0, totalWishes - totalFollowups);
  return {
    customers: { pending: pendingCustomers, approved: approvedCustomers, rejected: rejectedCustomers, banned: bannedCustomers },
    products: {
      total: totalProducts,
      visible: visibleProducts,
      hidden: Math.max(0, totalProducts - visibleProducts),
      outWithIncoming,
      negativeStock,
      missingLaunch
    },
    inquiries: {
      total: totalWishes,
      todayShared,
      toContact: toContact + unrecorded,
      unrecorded,
      contacted,
      confirmed,
      offlineClosed,
      closed
    },
    dataFreshness: {
      stockUpdatedAt: latestStock && latestStock.stockUpdatedAt || null,
      rankUpdatedAt: latestRank && latestRank.rankUpdatedAt || null,
      rankWindowEnd: latestRank && latestRank.rankWindowEnd || null
    },
    recentSyncBatches: latestSync.list.map((item) => syncBatchView(item, false))
  };
}

module.exports = { getSummary, chinaDayStart };
