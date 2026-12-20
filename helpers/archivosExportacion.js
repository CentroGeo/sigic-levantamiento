const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const directory = path.resolve('downloads');

async function nuevaRutaExportacion() {
  await fs.mkdir(directory, { recursive: true });
  return path.join('downloads', randomUUID() + '.zip');
}

async function resolverExportacion(storedPath) {
  if (typeof storedPath !== 'string' || path.extname(storedPath).toLowerCase() !== '.zip') {
    return null;
  }

  const requested = path.resolve(storedPath);
  const allowedParent = path.dirname(requested);
  // Hay exportaciones históricas guardadas junto al proceso, además de las de downloads.
  if (allowedParent !== directory && allowedParent !== path.resolve('.')) return null;

  try {
    const actual = await fs.realpath(requested);
    const actualParent = await fs.realpath(allowedParent);
    if (path.dirname(actual) !== actualParent || !(await fs.stat(actual)).isFile()) return null;
    return actual;
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
    throw error;
  }
}

module.exports = { nuevaRutaExportacion, resolverExportacion };
