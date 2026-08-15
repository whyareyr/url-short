'use strict';
const prisma = require('../db/prisma');

function create(data) {
  return prisma.url.create({ data });
}

function findByCode(shortCode) {
  return prisma.url.findUnique({ where: { shortCode } });
}

function updateByCode(shortCode, data) {
  return prisma.url.update({ where: { shortCode }, data });
}

function deleteByCode(shortCode) {
  return prisma.url.delete({ where: { shortCode } });
}

function recordClick({ urlId, referrer, userAgent, ipHash, occurredAt }) {
  return prisma.$transaction([
    prisma.url.update({
      where: { id: urlId },
      data: { clickCount: { increment: 1 } },
    }),
    prisma.clickEvent.create({
      data: { urlId, referrer, userAgent, ipHash, occurredAt },
    }),
  ]);
}

function getRecentClicks(urlId, limit = 20) {
  return prisma.clickEvent.findMany({
    where: { urlId },
    orderBy: { occurredAt: 'desc' },
    take: limit,
    select: { occurredAt: true, referrer: true, userAgent: true },
  });
}

function getClicksPerDay(urlId, days = 7) {
  return prisma.$queryRaw`
    SELECT date_trunc('day', occurred_at) AS day, COUNT(*)::int AS clicks
    FROM click_events
    WHERE url_id = ${urlId}
      AND occurred_at >= NOW() - make_interval(days => ${days})
    GROUP BY 1
    ORDER BY 1
  `;
}

module.exports = {
  create,
  findByCode,
  updateByCode,
  deleteByCode,
  recordClick,
  getRecentClicks,
  getClicksPerDay,
};
