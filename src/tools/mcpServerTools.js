const fs = require('fs');
const path = require('path');

const COMFY = path.join(__dirname, '..', '..', '..', '..');
const LIST_FILE = path.join(COMFY, 'Agenten-MCP.json');

let clientModulePromise = null;
function loadMcpClient() {
  if (!clientModulePromise) {
    clientModulePromise = Promise.all([
      import('@modelcontextprotocol/sdk/client/index.js'),
      import('@modelcontextprotocol/sdk/client/stdio.js')
    ]);
  }
  return clientModulePromise;
}

const expand = (s) =>
  String(s).replace(/%([A-Za-z_]+)%/g, (m, k) => (k.toUpperCase() === 'COMFY' ? COMFY : process.env[k] ?? m));

function readServers() {
  let list;
  try {
    list = JSON.parse(fs.readFileSync(LIST_FILE, 'utf8')).server || {};
  } catch {
    return {};
  }
  const out = {};
  for (const [name, s] of Object.entries(list)) {
    if (Array.isArray(s.agenten) && !s.agenten.includes('jormy')) continue;
    out[name] = {
      command: expand(s.command),
      args: (s.args || []).map(expand),
      env: Object.fromEntries(Object.entries(s.env || {}).map(([k, v]) => [k, expand(v)])),
      beschreibung: s.beschreibung || '',
      braucht: s.braucht || ''
    };
  }
  return out;
}

const clientCache = new Map();

function getClient(name, server) {
  if (!clientCache.has(name)) {
    const promise = (async () => {
      const [{ Client }, { StdioClientTransport }] = await loadMcpClient();
      const transport = new StdioClientTransport({
        command: server.command,
        args: server.args,
        env: { ...process.env, ...server.env },
        stderr: 'ignore'
      });
      const client = new Client({ name: 'joermy', version: '1.0.0' }, { capabilities: {} });
      await client.connect(transport);
      return client;
    })().catch((err) => {
      clientCache.delete(name);
      throw err;
    });
    clientCache.set(name, promise);
  }
  return clientCache.get(name);
}

function dropClient(name) {
  const promise = clientCache.get(name);
  clientCache.delete(name);
  if (promise) promise.then((c) => c.close()).catch(() => {});
}

async function closeMcpServerClients() {
  const all = [...clientCache.values()];
  clientCache.clear();
  await Promise.all(all.map((p) => p.then((c) => c.close()).catch(() => {})));
}

function buildMcpServerTools() {
  const servers = readServers();
  const names = Object.keys(servers);
  if (!names.length) return [];
  const serverList = names.map((n) => `"${n}" (${servers[n].beschreibung})`).join(', ');
  const unknown = (server) => `FEHLER: MCP-Server "${server}" gibt es nicht. Vorhanden: ${names.join(', ')}.`;
  const hint = (server) => (servers[server].braucht ? ` Voraussetzung: ${servers[server].braucht}.` : '');

  return [
    {
      name: 'mcp_list_tools',
      description:
        `Listet die Werkzeuge eines lokalen MCP-Servers mit Beschreibung und Parameter-Schema. Server: ${serverList}. ` +
        'Nur nutzen, wenn der Nutzer eines dieser Programme gesteuert haben will. IMMER vor mcp_call_tool aufrufen, nie Werkzeugnamen raten.',
      parameters: {
        type: 'object',
        properties: { server: { type: 'string', description: `Einer von: ${names.join(', ')}` } },
        required: ['server']
      },
      execute: async ({ server }) => {
        if (!servers[server]) return unknown(server);
        try {
          const client = await getClient(server, servers[server]);
          const { tools } = await client.listTools();
          if (!tools || !tools.length) return `${server} meldet keine Werkzeuge.`;
          return tools
            .map((t) => `- ${t.name}: ${String(t.description || '').slice(0, 300)}\n  Parameter-Schema: ${JSON.stringify(t.inputSchema)}`)
            .join('\n');
        } catch (err) {
          dropClient(server);
          return `FEHLER: Verbindung zu MCP-Server "${server}" fehlgeschlagen (${err.message || err}).${hint(server)}`;
        }
      }
    },
    {
      name: 'mcp_call_tool',
      description:
        'Ruft ein Werkzeug eines lokalen MCP-Servers auf (Server, Werkzeugname und Parameter vorher mit mcp_list_tools holen). ' +
        'Wirkt direkt im offenen Programm (z.B. Python in Blender ausführen) — nur auf Wunsch des Nutzers.',
      parameters: {
        type: 'object',
        properties: {
          server: { type: 'string', description: `Einer von: ${names.join(', ')}` },
          tool_name: { type: 'string', description: 'Name des Werkzeugs laut mcp_list_tools' },
          arguments_json: { type: 'string', description: 'Argumente als JSON-String laut Parameter-Schema, z.B. {"code":"print(1)"}. Leer, wenn keine.' }
        },
        required: ['server', 'tool_name']
      },
      execute: async ({ server, tool_name, arguments_json }) => {
        if (!servers[server]) return unknown(server);
        if (!tool_name) return 'FEHLER: "tool_name" fehlt.';
        let args = {};
        if (arguments_json) {
          try {
            args = typeof arguments_json === 'string' ? JSON.parse(arguments_json) : arguments_json;
          } catch (err) {
            return `FEHLER: arguments_json ist kein gültiges JSON (${err.message}).`;
          }
        }
        try {
          const client = await getClient(server, servers[server]);
          const result = await client.callTool({ name: tool_name, arguments: args });
          const text = (result.content || []).map((c) => (c.type === 'text' ? c.text : `[${c.type} content]`)).join('\n');
          if (result.isError) return `FEHLER von ${server} ("${tool_name}"): ${text || JSON.stringify(result)}`;
          return text || 'OK (keine Textantwort).';
        } catch (err) {
          dropClient(server);
          return `FEHLER beim Aufruf von "${tool_name}" über ${server}: ${err.message || err}.${hint(server)}`;
        }
      }
    }
  ];
}

module.exports = { buildMcpServerTools, closeMcpServerClients, readServers };
