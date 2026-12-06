'use strict';

const SERVICE = 'Fynext';

function entryFor(provider) {
  const { Entry } = require('@napi-rs/keyring');
  return new Entry(SERVICE, `api:${provider}`);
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

module.exports = { getApiKey, setApiKey, removeApiKey };
