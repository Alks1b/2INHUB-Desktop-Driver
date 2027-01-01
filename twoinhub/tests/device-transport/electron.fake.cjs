// Offline Electron stand-in. Nothing here launches a real process or loads a native binding.
const harness = () => globalThis.__TWOINHUB_NODE_TRANSPORT_TEST__;
const app = { isPackaged: false, getAppPath: () => process.cwd() };
const utilityProcess = { fork(hostPath, args, options) { const h = harness(); if (!h) throw new Error("offline transport harness is not installed"); return h.fork(hostPath, args, options); } };
// Note: the harness records only real calls passed through the production node-host-link adapter.
module.exports = { app, utilityProcess };
