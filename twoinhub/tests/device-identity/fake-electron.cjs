// Offline stand-in for Electron used only to test ModuleService policy publication.
const protocol = { registerSchemesAsPrivileged() {}, handle(scheme, handler) { globalThis.__TWOINHUB_FAKE_PROTOCOL_HANDLER__ = handler; } };
const app = { isPackaged: false, getAppPath: () => process.cwd() };
const BrowserWindow = { getAllWindows: () => [] };
module.exports = { app, BrowserWindow, protocol };
