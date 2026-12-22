const openaiCompatible = require('./openaiCompatible');
const anthropic = require('./anthropic');
const localServer = require('./localServer');

const ADAPTERS = {
  'openai-compatible': openaiCompatible,
  anthropic,
  'local-gguf': localServer
};

function getAdapter(kind) {
  const adapter = ADAPTERS[kind];
  if (!adapter) throw new Error(`Unbekannter Connection-Typ: ${kind}`);
  return adapter;
}

async function chat(connection, args) {
  const adapter = getAdapter(connection.kind);
  return adapter.chat({
    baseUrl: connection.baseUrl,
    apiKey: connection.apiKey,
    modelsFolder: connection.modelsFolder,
    ...args
  });
}

async function prepare(connection, args) {
  const adapter = getAdapter(connection.kind);
  if (!adapter.prepare) return null;
  return adapter.prepare({ modelsFolder: connection.modelsFolder, ...args });
}

async function listModels(connection) {
  const adapter = getAdapter(connection.kind);
  return adapter.listModels({
    baseUrl: connection.baseUrl,
    apiKey: connection.apiKey,
    modelsFolder: connection.modelsFolder
  });
}

module.exports = { chat, prepare, listModels, ADAPTERS };
