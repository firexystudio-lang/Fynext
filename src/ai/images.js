'use strict';

const fs = require('fs');
const path = require('path');

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
const cache = new Map();

function isImagePath(filePath) {
  return Object.prototype.hasOwnProperty.call(TYPES, path.extname(String(filePath || '')).toLowerCase());
}

/** The real type comes from the content; renamed files are common. */
function sniff(buffer) {
  if (buffer.length > 8 && buffer.readUInt32BE(0) === 0x89504e47) return 'image/png';
  if (buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8) return 'image/jpeg';
  if (buffer.length > 6 && /^GIF8/.test(buffer.toString('latin1', 0, 4))) return 'image/gif';
  if (buffer.length > 12 && buffer.toString('latin1', 0, 4) === 'RIFF' && buffer.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

function checkImage(filePath) {
  const stat = fs.statSync(filePath);
  if (!stat.isFile()) throw new Error('not a file');
  if (stat.size > MAX_IMAGE_BYTES) {
    throw new Error(`the image is ${(stat.size / 1048576).toFixed(1)} MB; the limit is ${MAX_IMAGE_BYTES / 1048576} MB`);
  }
  const buffer = fs.readFileSync(filePath);
  const type = sniff(buffer);
  if (!type) throw new Error('not a PNG, JPEG, GIF, or WebP image');
  return { type, data: buffer.toString('base64'), stamp: `${stat.size}:${stat.mtimeMs}` };
}

/**
 * History keeps only paths, so conversations stay small. The bytes are read
 * once, and an image attached earlier survives the file being changed later.
 */
function loadImages(message) {
  const images = [];
  const missing = [];
  for (const image of (message && message.images) || []) {
    const filePath = image && image.path;
    if (!filePath) continue;
    if (!cache.has(filePath)) {
      try {
        cache.set(filePath, checkImage(filePath));
      } catch (_) {
        missing.push(path.basename(filePath));
        continue;
      }
    }
    images.push(cache.get(filePath));
  }
  return { images, missing };
}

function rememberImage(filePath) {
  const image = checkImage(filePath);
  cache.set(filePath, image);
  return image;
}

function imageNote(message) {
  const names = ((message && message.images) || []).map((image) => path.basename(image.path || 'image'));
  return names.length ? `\n[${names.join(', ')}: not shown, because this model cannot see images]` : '';
}

module.exports = { isImagePath, loadImages, rememberImage, imageNote, MAX_IMAGE_BYTES };
