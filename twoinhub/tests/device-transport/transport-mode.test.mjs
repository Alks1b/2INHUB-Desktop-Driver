import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
const require = createRequire(import.meta.url);
const { selectKeyboardTransport, nodeKeyboardHostPath, requireNodeKeyboardHost } = require(join(process.env.NODE_TRANSPORT_DIST, "transport-mode.cjs"));
const blank = Object.freeze({});

test("selection: absent and blank variables default to node", () => {
  assert.equal(selectKeyboardTransport(blank), "node");
  assert.equal(selectKeyboardTransport({ TWOINHUB_TRANSPORT: "", BECODING_TRANSPORT: "" }), "node");
  assert.equal(selectKeyboardTransport({ TWOINHUB_TRANSPORT: "  \t ", BECODING_TRANSPORT: " \n " }), "node");
  assert.equal(selectKeyboardTransport({ TWOINHUB_TRANSPORT: undefined, BECODING_TRANSPORT: undefined }), "node");
});

test("selection: both values accept trimmed mixed case, and nonblank new wins", () => {
  assert.equal(selectKeyboardTransport({ TWOINHUB_TRANSPORT: " node " }), "node");
  assert.equal(selectKeyboardTransport({ TWOINHUB_TRANSPORT: "\tMoCk\n" }), "mock");
  assert.equal(selectKeyboardTransport({ BECODING_TRANSPORT: " NODE " }), "node");
  assert.equal(selectKeyboardTransport({ BECODING_TRANSPORT: "mOcK" }), "mock");
  assert.equal(selectKeyboardTransport({ TWOINHUB_TRANSPORT: "MOCK", BECODING_TRANSPORT: "node" }), "mock");
  assert.equal(selectKeyboardTransport({ TWOINHUB_TRANSPORT: "node", BECODING_TRANSPORT: "mock" }), "node");
  assert.equal(selectKeyboardTransport({ TWOINHUB_TRANSPORT: "node", BECODING_TRANSPORT: "sidecar" }), "node");
});

test("selection: blank new falls back to legacy; invalid explicit new is not overridden", () => {
  assert.equal(selectKeyboardTransport({ TWOINHUB_TRANSPORT: "   ", BECODING_TRANSPORT: " MOCK " }), "mock");
  assert.equal(selectKeyboardTransport({ TWOINHUB_TRANSPORT: "", BECODING_TRANSPORT: "node" }), "node");
  for (const value of ["sidecar", "auto", "dotnet", "native", "unknown", "node mock", "node,node"]) {
    assert.throws(() => selectKeyboardTransport({ TWOINHUB_TRANSPORT: value }), new RegExp("^Error: 不支持的键盘传输模式：" + value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "（只支持 node 或 mock）$"));
    assert.throws(() => selectKeyboardTransport({ TWOINHUB_TRANSPORT: ` ${value} `, BECODING_TRANSPORT: "mock" }), new RegExp("不支持的键盘传输模式：" + value));
    assert.throws(() => selectKeyboardTransport({ TWOINHUB_TRANSPORT: "   ", BECODING_TRANSPORT: value }), new RegExp("不支持的键盘传输模式：" + value));
  }
  assert.throws(() => selectKeyboardTransport({ TWOINHUB_TRANSPORT: "auto", BECODING_TRANSPORT: "node" }), /不支持的键盘传输模式：auto（只支持 node 或 mock）/);
});

test("host path: fixed to this module under backend/hid-host.cjs; no existence probe", () => {
  const missing = join(tmpdir(), "twoinhub-no-such-module-" + Date.now());
  assert.equal(nodeKeyboardHostPath(missing), join(resolve(missing), "backend", "hid-host.cjs"));
  assert.equal(nodeKeyboardHostPath("C:/some/module/"), join(resolve("C:/some/module/"), "backend", "hid-host.cjs"));
  assert.throws(() => nodeKeyboardHostPath(""), /键盘模块目录未配置/);
  assert.throws(() => nodeKeyboardHostPath("   "), /键盘模块目录未配置/);
  assert.throws(() => nodeKeyboardHostPath(undefined), /键盘模块目录未配置/);
});

test("host validation: missing, directory and non-file fail; a regular host is returned as-is", () => {
  const dir = mkdtempSync(join(tmpdir(), "twoinhub-transport-path-"));
  try {
    assert.throws(() => requireNodeKeyboardHost(join(dir, "absent")), /Keyboard Node HID host not found or not a regular file:/);
    mkdirSync(join(dir, "empty-module"));
    const absent = nodeKeyboardHostPath(join(dir, "empty-module"));
    assert.throws(() => requireNodeKeyboardHost(join(dir, "empty-module")), err => err.message.includes(absent));
    const asDirectory = join(dir, "directory-module");
    mkdirSync(join(asDirectory, "backend", "hid-host.cjs"), { recursive: true });
    assert.throws(() => requireNodeKeyboardHost(asDirectory), /not a regular file:/);
    const asBroken = join(dir, "broken-module");
    mkdirSync(join(asBroken, "backend"), { recursive: true });
    // A missing entry is different from a present, non-file entry; neither may be accepted.
    writeFileSync(join(dir, "marker.txt"), "marker");
    assert.throws(() => requireNodeKeyboardHost(asBroken), /not a regular file:/);
    const regular = join(dir, "regular-module");
    mkdirSync(join(regular, "backend"), { recursive: true });
    const host = join(regular, "backend", "hid-host.cjs");
    writeFileSync(host, "// test stub; never executed\n");
    assert.equal(requireNodeKeyboardHost(regular), host);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
