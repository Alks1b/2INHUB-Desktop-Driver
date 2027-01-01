// Real seven-module backend activation against an offline Electron utilityProcess stand-in.
// No executable host, utilityProcess, .NET, native module, or real HID endpoint is started.
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const require = createRequire(import.meta.url);
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const dist = process.env.NODE_TRANSPORT_DIST;
if (!dist) throw new Error("run through tests/device-transport/run.mjs");
const IDENTITY_KEYS = ["TWOINHUB_MODULE_ID", "TWOINHUB_DEVICE_COORDINATION_DIR"];
const AMBIENT_KEY = "TWOINHUB_OFFLINE_TRANSPORT_PROBE";
const DEVICE_ID = "fixture-node-device";
const modules = [
  { dir: "keyboard-k98pro", deployed: "Lingbao-K98Pro-0.1.0", ledCount: 119, mockDeviceId: "lingbao-k98pro", identityEnv: false },
  { dir: "keyboard-s99", deployed: "VGN-S99-0.1.2", ledCount: 128, mockDeviceId: "vgn-s99", identityEnv: false },
  { dir: "keyboard-ks99", deployed: "Redragon-KS99-0.1.1", ledCount: 126, mockDeviceId: "redragon-ks99", identityEnv: true },
  { dir: "keyboard-lingbao-g5", deployed: "Lingbao-G5-0.1.0", ledCount: 126, mockDeviceId: "lingbao-k75", identityEnv: true, mockDeviceCount: 4 },
].map(mod => ({ ...mod, moduleId: JSON.parse(readFileSync(join(repoRoot, "..", "modules", mod.deployed, "module.json"), "utf8")).id }));

async function withEnv(overrides, run) {
  const names = new Set([...Object.keys(overrides), ...IDENTITY_KEYS, AMBIENT_KEY]);
  const saved = new Map([...names].map(name => [name, process.env[name]]));
  for (const name of identities()) delete process.env[name];
  delete process.env.TWOINHUB_TRANSPORT;
  delete process.env.BECODING_TRANSPORT;
  process.env[AMBIENT_KEY] = "sentinel";
  for (const [name, value] of Object.entries(overrides)) {
    if (value === undefined) delete process.env[name]; else process.env[name] = value;
  }
  try { return await run(); } finally {
    for (const [name, value] of saved) { if (value === undefined) delete process.env[name]; else process.env[name] = value; }
  }
}
function identities() { return IDENTITY_KEYS; }

function makeHarness(ledCount, { failFork = false } = {}) {
  const forks = [];
  let shutdowns = 0;
  let kills = 0;
  const fork = (hostPath, args, options) => {
    forks.push({ hostPath, args: [...args], env: { ...options.env }, serviceName: options.serviceName, stdio: [...options.stdio] });
    if (failFork) throw new Error("SYNTHETIC_FORK_REFUSED");
    const proc = new EventEmitter();
    proc.stdout = new PassThrough();
    proc.stderr = new PassThrough();
    proc.pid = 42424;
    proc.killed = false;
    proc.postMessage = message => {
      if (message.type === "out") { proc.emit("message", message); return; }
      if (message.type === "shutdown") { shutdowns += 1; return; }
      if (message.type !== "line") return;
      const command = JSON.parse(message.line);
      // The command is recorded, then a compliant protocol reply is emitted over the link.
      proc.lastCommand = command;
      if (command.cmd !== "devices" && command.cmd !== "refresh") {
        proc.emit("message", { type: "out", line: JSON.stringify({ id: command.id, ok: true, message: "" }) });
        return;
      }
      const devices = [{ id: DEVICE_ID, name: "Fixture Node Device", model: "offline-fixture", kind: "keyboard", connection: "wired", connected: true, ledCount, firmware: "fixture", batteryPercent: 63, charging: false }];
      queueMicrotask(() => proc.emit("message", { type: "out", line: JSON.stringify({ id: command.id, ok: true, message: "", devices }) }));
    };
    proc.kill = () => {
      if (!proc.killed) { proc.killed = true; kills += 1; proc.stderr.end(); proc.emit("exit", 0, null); }
      return true;
    };
    return proc;
  };
  return { fork, forks, counts: () => ({ shutdowns, kills }) };
}

async function attempt(mod, { host = "regular", env = {}, failFork = false, replyLedCount = mod.ledCount, inspect = null } = {}) {
  const temp = mkdtempSync(join(tmpdir(), "twoinhub-node-transport-e2e-"));
  const moduleDir = join(temp, "modules", mod.moduleId);
  const userDataDir = join(temp, "userdata");
  const resourcesDir = join(temp, "resources");
  const backendDir = join(moduleDir, "backend");
  const expectedHost = join(resolve(moduleDir), "backend", "hid-host.cjs");
  mkdirSync(userDataDir, { recursive: true });
  mkdirSync(resourcesDir, { recursive: true });
  mkdirSync(moduleDir, { recursive: true });
  if (host === "regular") { mkdirSync(backendDir, { recursive: true }); writeFileSync(expectedHost, "// Offline host fixture only. It is never executed.\n"); }
  if (host === "directory") { mkdirSync(expectedHost, { recursive: true }); }
  const harness = makeHarness(replyLedCount, { failFork });
  const emitted = [];
  const context = {
    moduleId: mod.moduleId, moduleDir, userDataDir, resourcesDir, appPath: repoRoot, repoRoot, modulesDir: join(temp, "modules"), isPackaged: false,
    emit: (event, payload) => emitted.push({ event, payload }), emitDeviceChanged: devices => emitted.push({ event: "devices_changed", devices }),
  };
  const backend = require(join(dist, "backend-" + mod.dir + ".cjs"));
  globalThis.__TWOINHUB_NODE_TRANSPORT_TEST__ = harness;
  try {
    return await withEnv(env, async () => {
      let result;
      try { result = await backend.activate(context); } catch (error) { return { ok: false, error, harness, expectedHost, temp }; }
      try {
        const devices = result.device ? await result.device.list() : [];
        let inspection;
        if (inspect) {
          try { inspection = await inspect({ result, context, devices, harness }); }
          catch (error) { inspection = { error: error.stack || String(error) }; }
        }
        let disposeError = null;
        try { await result.dispose?.(); } catch (error) { disposeError = error; }
        return { ok: true, devices, inspection, disposeError, harness, expectedHost, temp, exportedDeviceProvider: Boolean(result.device), emittedCount: emitted.length };
      } finally {
        if (result.dispose && harness.counts().kills === 0 && !harness.forks.length) { /* rejected before a process: nothing to stop */ }
      }
    });
  } finally {
    delete globalThis.__TWOINHUB_NODE_TRANSPORT_TEST__;
    rmSync(temp, { recursive: true, force: true });
  }
}

for (const mod of modules) {
  test("activation " + mod.dir + ": Node default, explicit mock, invalid mode and host failures", async () => {
    const label = mod.dir + ": ";
    // 1. No transport env: this module's own fixed Node host is forked, and its synthetic reply reaches DeviceService.
    const node = await attempt(mod, { env: {} });
    assert.equal(node.ok, true, label + (node.ok ? "" : String(node.error && node.error.stack || node.error)));
    assert.equal(node.disposeError, null, label + "dispose must not fail");
    assert.equal(node.exportedDeviceProvider, true);
    assert.equal(node.harness.forks.length, 1, label + "exactly one Node host launch, never DLL or mock fallback");
    const launched = node.harness.forks[0];
    assert.equal(launched.hostPath, node.expectedHost);
    assert.deepEqual(launched.args, []);
    assert.match(launched.serviceName, /^2InHub/);
    assert.deepEqual(launched.stdio, ["ignore", "pipe", "pipe"]);
    assert.equal(launched.env[AMBIENT_KEY], "sentinel", label + "parent process env must still be inherited");
    assert.equal(launched.env.TWOINHUB_APP_PATH, repoRoot, label + "appPath comes from Electron app.getAppPath()");
    assert.equal(launched.env.NODE_PATH, join(repoRoot, "node_modules"));
    for (const key of IDENTITY_KEYS) {
      if (mod.identityEnv) assert.equal(launched.env[key], key === "TWOINHUB_MODULE_ID" ? mod.moduleId : join(node.temp, "userdata", "device-coordination"), label + key);
      else assert.equal(Object.hasOwn(launched.env, key), false, label + "must not inject " + key);
    }
    assert.deepEqual(node.harness.forks[0].args, []);
    assert.equal(node.devices.length, 1, label + "DeviceService consumed the Node reply");
    // Expected fields follow each module's existing mapDevices shape; the transport tag now comes from the Node-only label.
    const expected = {
      id: DEVICE_ID, name: "Fixture Node Device", model: "offline-fixture", kind: "keyboard", connected: true,
      transport: "node", connection: "usb", ledCount: mod.ledCount, firmware: "fixture",
    };
    if (mod.dir === "keyboard-k98pro") {
      Object.assign(expected, { vendorId: 0x258a, productId: 0x019d, capabilities: ["lighting", "perkey", "remap", "macro", "screen", "settings"], batteryPercent: 63, charging: false });
    } else if (mod.dir === "keyboard-s99") {
      Object.assign(expected, { vendorId: 0x320f, productId: 0x5055, capabilities: ["lighting", "perkey", "remap", "macro", "settings"], batteryPercent: 63, charging: false });
    } else {
      Object.assign(expected, { vendorId: 0x258a, productId: 0x010c, capabilities: ["lighting", "perkey", "remap", "macro", "settings"], batteryPercent: 63, charging: false });
      if (mod.dir !== "keyboard-ks99") {
        Object.assign(expected, { batteryState: undefined, batteryLow: false, batteryUpdatedAt: undefined, powerUnlocked: false });
      }
    }
    assert.deepEqual(node.devices[0], expected, label + "mapped Node devices");
    assert.deepEqual(node.harness.counts(), { shutdowns: 1, kills: 1 }, label + "disposed through Node link only");
    assert.equal(node.harness.forks.length, 1, label + "no extra host was launched by dispose or list");

    // 2. Explicit mock must not probe or fork a host, even when the module has no host file.
    const mock = await attempt(mod, { host: "absent", env: { TWOINHUB_TRANSPORT: " MoCk ", BECODING_TRANSPORT: "node" } });
    assert.equal(mock.ok, true, label + "explicit mock with absent host");
    assert.equal(mock.disposeError, null);
    assert.equal(mock.harness.forks.length, 0, label + "mock must not fork");
    assert.equal(mock.devices.length, mod.mockDeviceCount ?? 1, label + "mock device count");
    assert.equal(mock.devices.some((d) => d.id === mod.mockDeviceId), true, label + "mock device ids");
    assert.equal(mock.devices[0].transport, "mock");
    assert.deepEqual(mock.harness.counts(), { shutdowns: 0, kills: 0 });

    // 3. Legacy spelling is accepted only when the new variable is blank, including through real activation.
    const legacy = await attempt(mod, { host: "absent", env: { TWOINHUB_TRANSPORT: " \t ", BECODING_TRANSPORT: " mOcK " } });
    assert.equal(legacy.ok, true, label + "legacy mock");
    assert.equal(legacy.harness.forks.length, 0);
    assert.equal(legacy.devices.length, mod.mockDeviceCount ?? 1, label + "legacy mock count");
    assert.equal(legacy.devices.some((d) => d.id === mod.mockDeviceId), true, label + "legacy mock ids");
    assert.equal(legacy.devices[0].transport, "mock");
    assert.equal(legacy.disposeError, null);

    // 4. Invalid explicit modes must reject before transport construction, never launch anything, never return mock.
    for (const raw of ["sidecar", "auto", "future-mode"]) {
      const invalid = await attempt(mod, { env: { TWOINHUB_TRANSPORT: " " + raw + " " } });
      assert.equal(invalid.ok, false, label + raw + " must reject");
      assert.equal(invalid.error.message, "不支持的键盘传输模式：" + raw + "（只支持 node 或 mock）");
      assert.equal(invalid.harness.forks.length, 0, label + raw + " must not fork or fall back");
    }
    const precedence = await attempt(mod, { env: { TWOINHUB_TRANSPORT: "sidecar", BECODING_TRANSPORT: "mock" } });
    assert.equal(precedence.ok, false, label + "nonblank invalid new value must not fall back to valid legacy value");
    assert.match(precedence.error.message, /不支持的键盘传输模式：sidecar/);
    assert.equal(precedence.harness.forks.length, 0);

    // 5. Node mode confirms host presence/types before activation; there is no silent mock fallback.
    const missing = await attempt(mod, { host: "absent", env: {} });
    assert.equal(missing.ok, false, label + "missing backend/hid-host.cjs must reject");
    assert.equal(missing.error.message, "Keyboard Node HID host not found or not a regular file: " + missing.expectedHost);
    assert.equal(missing.harness.forks.length, 0);
    const directory = await attempt(mod, { host: "directory", env: {} });
    assert.equal(directory.ok, false, label + "directory named hid-host.cjs must reject");
    assert.match(directory.error.message, /not a regular file:/);
    assert.equal(directory.harness.forks.length, 0);

    // 6. A host that exists but is refused by utilityProcess.fork yields no devices. The legacy listDevices
    //    error boundary returns an empty Node snapshot, never mock devices and never a second host.
    const refused = await attempt(mod, { env: {}, failFork: true });
    assert.equal(refused.ok, true, label + "existing listDevices boundary turns fork refusal into an empty Node snapshot");
    assert.equal(refused.disposeError, null);
    assert.deepEqual(refused.devices, [], label + "no mock and no fallback devices after a refused fork");
    assert.equal(refused.harness.forks.length, 1, label + "only the module's Node host was attempted");
    assert.equal(refused.harness.forks[0].hostPath, refused.expectedHost);
    assert.deepEqual(refused.harness.counts(), { shutdowns: 0, kills: 0 });
    void label;
  });
}

const s99 = modules.find(mod => mod.dir === "keyboard-s99");
test("activation keyboard-s99: config save/apply through the Node transport defers to the S99 v2 guard", async () => {
  const saved = [];
  const scene = await attempt(s99, {
    env: { TWOINHUB_TRANSPORT: "node" },
    inspect: async ({ result, context, devices }) => {
      // The invalid payload must be rejected by the transport guard, not throw ReferenceError.
      const invalid = { deviceId: "config-guard-invalid", config: { lighting: null, remap: null, macros: "not-an-array" } };
      saved.push({ name: "persist-invalid", reply: await result.commands["config.save"](invalid) });
      saved.push({ name: "apply-invalid", reply: await result.commands["config.apply"](invalid) });
      // Read the real S99 factory shape, mutate lighting to an explicit static effect and use the actual save command.
      const config = await result.commands["config.read"](devices[0].id);
      assert.equal(typeof config.lighting, "object");
      assert.equal(Array.isArray(config.macros), true);
      const persisted = { ...config, lighting: { ...config.lighting, mode: "static", static: { ...config.lighting.static, color: "#123456" } } };
      saved.push({ name: "persist-valid", reply: await result.commands["config.save"]({ deviceId: devices[0].id, config: persisted }), color: persisted.lighting.static.color });
      const after = await result.commands["config.read"](devices[0].id);
      saved.push({ name: "read-after", mode: after.lighting.mode, color: after.lighting.static.color });
      return saved;
    },
  });
  assert.equal(scene.ok, true, String(scene.error && scene.error.stack || scene.error));
  assert.equal(scene.disposeError, null);
  assert.equal(scene.inspection.error, undefined, "activation config operations must not throw: " + scene.inspection.error);
  const replies = Object.fromEntries(scene.inspection.filter(item => item.name !== "read-after").map(item => [item.name, item.reply]));
  // The invalid payloads must reach each guard and return the existing Chinese rejection.
  assert.deepEqual(replies["persist-invalid"], { success: false, message: "配置内容无效，已取消保存" }, "save must reject an invalid config through the real command service");
  assert.deepEqual(replies["apply-invalid"], { success: false, message: "配置内容无效，已取消写入" }, "apply must reject an invalid config through the real command service");
  assert.equal(replies["persist-valid"].success, true, JSON.stringify(replies["persist-valid"]));
  const read = scene.inspection.find(item => item.name === "read-after");
  assert.equal(read.mode, "static", "saved valid config must be readable from disk");
  assert.equal(read.color, "#123456", "saved valid config must be readable from disk");
});
