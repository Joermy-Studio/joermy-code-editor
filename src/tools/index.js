const { buildFileTools } = require('./fileTools');
const { buildShellTool } = require('./shellTool');
const { buildObsidianTools } = require('./obsidianTools');
const { buildBrowserTools } = require('./browserTools');
const { buildDesktopTools } = require('./desktopTools');
const { buildEmailTools } = require('./emailTools');
const { buildVideoNoteTools } = require('./videoNoteTools');
const { buildComfyUiTools } = require('./comfyUiTools');
const { buildPdfTools } = require('./pdfTools');
const { buildWebSearchTools } = require('./webSearchTool');
const { buildStudioMcpTools } = require('./studioMcpTools');
const { buildMcpServerTools } = require('./mcpServerTools');
const { buildSkillTools } = require('./skillTools');

function buildTools(
  root,
  {
    vaultPath,
    enableShellTool,
    enableBrowserTool,
    browserProfileDir,
    enableDesktopTool,
    desktopScreenshotDir,
    enableEmailTool,
    emailAccount,
    enableComfyUiTool,
    comfyUiConfig,
    enableStudioMcpTool,
    studioMcpConfig,
    getMessages,
    historyLength,
    controller,
    onEvent
  } = {}
) {
  const tools = buildFileTools(root);
  tools.push(...buildPdfTools(root));
  tools.push(...buildWebSearchTools());
  tools.push(...buildSkillTools());
  tools.push(...buildMcpServerTools());
  if (vaultPath) tools.push(...buildObsidianTools(vaultPath), ...buildVideoNoteTools(vaultPath));
  if (enableShellTool) tools.push(buildShellTool(root));
  if (enableBrowserTool) tools.push(...buildBrowserTools(browserProfileDir));
  if (enableDesktopTool) tools.push(...buildDesktopTools({ screenshotDir: desktopScreenshotDir }));
  if (enableEmailTool) tools.push(...buildEmailTools(emailAccount, getMessages, historyLength));
  if (enableComfyUiTool) tools.push(...buildComfyUiTools(comfyUiConfig, { controller, onEvent }));
  if (enableStudioMcpTool) tools.push(...buildStudioMcpTools(studioMcpConfig));
  return tools;
}

module.exports = { buildTools };
