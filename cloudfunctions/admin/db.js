'use strict';

const { notFound, conflict } = require('./errors');

async function getDoc(db, collection, id) {
  if (!id) return null;
  const result = await db.collection(collection).doc(String(id)).get().catch(() => null);
  return result && result.data ? result.data : null;
}

async function getOne(db, collection, where) {
  const result = await db.collection(collection).where(where).limit(1).get();
  return result.data[0] || null;
}

function buildQuery(db, collection, where, orderField, order) {
  let query = db.collection(collection);
  if (where) query = query.where(where);
  if (orderField) query = query.orderBy(orderField, order || 'desc');
  return query;
}

async function queryPage(db, collection, options) {
  const { where, orderField, order = 'desc', page, pageSize, skip } = options;
  const result = await buildQuery(db, collection, where, orderField, order)
    .skip(skip)
    .limit(pageSize + 1)
    .get();
  return {
    list: result.data.slice(0, pageSize),
    hasMore: result.data.length > pageSize,
    page,
    pageSize
  };
}

async function countWhere(db, collection, where) {
  let query = db.collection(collection);
  if (where) query = query.where(where);
  const result = await query.count();
  return Number(result.total) || 0;
}

function updatedCount(result) {
  return Number(result && (result.updated ?? result.stats?.updated)) || 0;
}

async function updateVersioned(db, _, collection, id, expectedVersion, data) {
  const versionCondition = expectedVersion === 1
    ? _.or([{ version: 1 }, { version: _.exists(false) }])
    : { version: expectedVersion };
  const where = _.and([{ _id: id }, versionCondition]);
  const result = await db.collection(collection).where(where).update({
    data: { ...data, version: expectedVersion + 1 }
  });
  if (!updatedCount(result)) {
    const current = await getDoc(db, collection, id);
    if (!current) throw notFound('记录不存在');
    throw conflict('数据已被其他人更新，请刷新后重试');
  }
  return expectedVersion + 1;
}

async function tempUrlMap(cloud, fileIDs) {
  const unique = [...new Set(fileIDs.filter((id) => typeof id === 'string' && id.startsWith('cloud://')))];
  if (!unique.length) return {};
  try {
    const result = await cloud.getTempFileURL({ fileList: unique });
    const map = {};
    (result.fileList || []).forEach((item) => {
      if (item.status === 0 && item.tempFileURL) map[item.fileID] = item.tempFileURL;
    });
    return map;
  } catch (error) {
    console.error('temp file url failed', error.errCode || error.code || 'unknown');
    return {};
  }
}

async function attachProductUrls(cloud, records, includeAllImages) {
  const fileIDs = [];
  records.forEach((record) => {
    if (record.cover) fileIDs.push(record.cover);
    if (includeAllImages && Array.isArray(record.images)) fileIDs.push(...record.images);
  });
  const urls = await tempUrlMap(cloud, fileIDs);
  records.forEach((record) => {
    record.coverUrl = urls[record.cover] || '';
    if (includeAllImages) {
      record.imageUrls = (record.images || []).map((fileID) => urls[fileID] || '');
    }
  });
  return records;
}

async function attachAvatarUrls(cloud, records) {
  const urls = await tempUrlMap(cloud, records.map((record) => record.avatarFileID));
  records.forEach((record) => {
    record.avatarUrl = urls[record.avatarFileID] || '';
  });
  return records;
}

async function attachItemUrls(cloud, items) {
  const urls = await tempUrlMap(cloud, items.map((item) => item.cover));
  items.forEach((item) => {
    item.coverUrl = urls[item.cover] || '';
  });
  return items;
}

module.exports = {
  getDoc,
  getOne,
  queryPage,
  countWhere,
  updatedCount,
  updateVersioned,
  tempUrlMap,
  attachProductUrls,
  attachAvatarUrls,
  attachItemUrls
};
