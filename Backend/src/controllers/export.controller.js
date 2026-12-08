'use strict';

const { buildExport } = require('../services/export');

function poolOf(req) {
  return req.app.locals.pool;
}

async function exportSnapshot(req, res) {
  const format = String(req.query.format || 'json').toLowerCase();
  if (format !== 'json' && format !== 'csv') {
    return res.status(400).json({ message: 'format must be json or csv' });
  }

  const snapshot = await buildExport(poolOf(req), req.repo, format);
  res.setHeader('Content-Type', snapshot.contentType);
  res.setHeader('Content-Disposition', `attachment; filename="${snapshot.filename}"`);
  return res.send(snapshot.body);
}

module.exports = {
  exportSnapshot,
};
