'use strict';

const SERVICE = 'Fynext';

function entryFor(provider) {
  const { Entry } = require('@napi-rs/keyring');
  return new Entry(SERVICE, `api:${provider}`);
}

// Windows limits one entry to 2560 bytes, which long sign-in tokens exceed.
const PART = 1000;

function secretEntry(name, index) {
  const { Entry } = require('@napi-rs/keyring');
  return new Entry(SERVICE, `${name}#${index}`);
}

function getSecret(name) {
  const count = Number(secretEntry(name, 'count').getPassword());
  if (!count) return null;
  let value = '';
  for (let i = 0; i < count; i += 1) value += secretEntry(name, i).getPassword() || '';
  return value;
}

function removeSecret(name) {
  const count = Number(secretEntry(name, 'count').getPassword()) || 0;
  for (let i = 0; i < count; i += 1) secretEntry(name, i).deletePassword();
  if (count) secretEntry(name, 'count').deletePassword();
}

function setSecret(name, value) {
  removeSecret(name);
  const parts = String(value).match(new RegExp(`[\\s\\S]{1,${PART}}`, 'g')) || [];
  parts.forEach((part, index) => secretEntry(name, index).setPassword(part));
  secretEntry(name, 'count').setPassword(String(parts.length));
}

function getApiKey(provider) {
  try {
    return entryFor(provider).getPassword();
  } catch (err) {
    throw new Error(`Could not read the operating system credential store: ${err.message}`);
  }
}

function setApiKey(provider, value) {
  try {
    entryFor(provider).setPassword(value);
  } catch (err) {
    throw new Error(`Could not save the API key to the operating system credential store: ${err.message}`);
  }
}

function removeApiKey(provider) {
  try {
    return entryFor(provider).deletePassword();
  } catch (err) {
    throw new Error(`Could not remove the API key from the operating system credential store: ${err.message}`);
  }
}

module.exports = { getApiKey, setApiKey, removeApiKey, getSecret, setSecret, removeSecret };
