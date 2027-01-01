import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { FakeFirmwareLink } from './fake-firmware.mjs'

const dist = process.env.X1_TEST_DIST
assert.ok(dist, 'X1_TEST_DIST env required')
const load = (name) => import(pathToFileURL(join(dist, name + '.cjs')).href)

const proto = await load('x1-protocol')
const deviceMod = await load('x1-device')
const bindings = await load('bindings')
const configMod = await load('config')
const macrosMod = await load('macros')
const storeMod = await load('config-store')
const mockMod = await load('mock-transport')

test('mergeMouseConfigPatch merges lighting subfields and stages by id without dropping siblings', () => {
  const merged = configMod.mergeMouseConfigPatch(
    { lighting: { enabled: false, brightness: 80, color: '#FFFFFF' }, stages: [{ id: 1, x: 400, y: 400, color: '#FF0000' }, { id: 2, x: 800, y: 800, color: '#00FF00' }] },
    { lighting: { brightness: 50 }, stages: [{ id: 1, x: 900, y: 900, color: '#FF0000' }, { id: 3, x: 1600, y: 1600, color: '#0000FF' }], pollingRate: 2000 },
  )
  assert.deepEqual(merged.lighting, { enabled: false, brightness: 50, color: '#FFFFFF' })
  assert.equal(merged.stages.length, 3)
  assert.deepEqual(merged.stages.map((s) => [s.id, s.x]), [[1, 900], [2, 800], [3, 1600]])
  assert.equal(merged.pollingRate, 2000)

  const colorsOnly = configMod.mergeMouseConfigPatch(
    { lighting: { enabled: true, brightness: 100 } },
    { lighting: { color: '#112233' } },
  )
  assert.deepEqual(colorsOnly.lighting, { enabled: true, brightness: 100, color: '#112233' })
})

test('MouseStateStore migrates legacy stageColors to per-profile and persists atomically', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'x1-store-test-'))
  try {
    const sub = join(dir, 'mouse-xiaomi-x1')
    mkdirSync(sub, { recursive: true })
    writeFileSync(
      join(sub, 'state.json'),
      JSON.stringify({ stageColors: ['#111111', '#222222'], skinIndexByDevice: {}, macros: [{ id: 'M1-1', name: 'dup' }, { id: 'M1', name: 'first' }], macroBindings: {} }),
      'utf8',
    )
    const store = new storeMod.MouseStateStore(dir)
    assert.equal(store.getStageColors(1)[0], '#111111')
    assert.equal(store.getStageColors(2)[1], '#222222')
    store.updateStageColorsFromStages([{ id: 1, x: 800, y: 800, color: '#ABCDEF' }], 2)
    assert.equal(store.getStageColors(2)[0], '#ABCDEF')
    assert.equal(store.getStageColors(1)[0], '#111111', 'profile 1 colors must not change when profile 2 updated')
    // Macros normalized into the fixed 24-slot library: M1-1 overflow fills the next empty slot (M2), never M1-1.
    const ms = store.getMacros()
    assert.equal(ms.length, 24)
    assert.deepEqual(ms.slice(0, 2).map((m) => m.id), ['M1', 'M2'])
    assert.equal(ms[23].id, 'M24')
    await store.setSkinIndex('xiaomi-x1:test', 0)
    const raw = JSON.parse(readFileSync(join(sub, 'state.json'), 'utf8'))
    assert.ok(raw.stageColorsByProfile['2'][0] === '#ABCDEF')
    assert.ok(existsSync(join(sub, 'state.json')))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

function requireFs() {
  return { mkdirSync: (...args) => process.getBuiltinModule('node:fs').mkdirSync(...args) }
}

test('macro normalizeMacroList keeps dynamic slots, claims unique ids and fills overflow without M1-1', () => {
  const mk = (id, key) => ({ id, name: '', playMode: 1, count: 1, entries: key ? [{ id: 'e', key, isDown: true, isMouse: false, delayMs: 20 }] : [] })
  const list = macrosMod.normalizeMacroList([
    mk('M1', 'A'),
    mk('M1', 'B'), // duplicate M1 -> overflow to first unfilled slot (M2)
    mk('M3', 'C'), // claims exact slot M3
    mk('weird', 'D'), // non-slot id -> fills next empty slot (M4)
  ])
  assert.equal(list.length, 24)
  assert.deepEqual(list.slice(0, 5).map((m) => m.id), ['M1', 'M2', 'M3', 'M4', 'M5'])
  assert.equal(list[0].entries[0].key, 'A')
  assert.equal(list[1].entries[0].key, 'B')
  assert.equal(list[2].entries[0].key, 'C')
  assert.equal(list[3].entries[0].key, 'D')
  assert.equal(list[4].entries.length, 0, 'remaining fixed slots are empty placeholders')
  assert.equal(macrosMod.nextMacroId(list), 'M5')
  assert.equal(macrosMod.MACRO_SLOT_LIMIT, 24)
})

test('mergeImportedMacros never silently overwrites non-empty slots (custom-name-only counts non-empty)', () => {
  const mk = (id, name, keys) => ({
    id, name, playMode: 1, count: 1,
    entries: keys.map((k, i) => ({ id: `${id}-${i}`, key: k, isDown: true, isMouse: false, delayMs: 30 })),
  })
  const current = macrosMod.createMacroSlots([
    mk('M1', '已有宏', ['Q']),
    mk('M2', '只改名空动作', []),
  ])
  const { macros, touched, skipped } = macrosMod.mergeImportedMacros(current, [
    mk('M1', '导入的M1', ['Z']), // id collides with non-empty M1, name differs -> goes to M3
    mk('M9', '同名新宏', ['W']), // fixed slot library: its own slot M9 is an empty placeholder -> fills M9
  ])
  assert.equal(touched.length, 2)
  assert.equal(skipped, 0)
  assert.equal(macros[0].name, '已有宏')
  assert.equal(macros[0].entries[0].key, 'Q')
  assert.equal(macros[1].name, '只改名空动作', 'custom-name-only slot must NOT be overwritten')
  assert.equal(macros[2].name, '导入的M1')
  assert.equal(macros[2].entries[0].key, 'Z')
  assert.equal(macros[8].id, 'M9')
  assert.equal(macros[8].name, '同名新宏')
  assert.equal(macros[8].entries[0].key, 'W')
  assert.equal(macros[3].name, '', 'untouched slots stay empty placeholders')

  // Same custom name updates intentionally; with all 24 fixed slots occupied a different name is skipped.
  const allFull = macrosMod.createMacroSlots(macros.map((m) => m.entries.length === 0 ? { ...m, entries: [{ id: 'x', key: 'A', isDown: true, isMouse: false, delayMs: 0 }] } : m))
  const sameName = macrosMod.mergeImportedMacros(allFull, [mk('EXT', '已有宏', ['R'])])
  assert.equal(sameName.touched[0], 'M1')
  assert.equal(sameName.macros[0].entries[0].key, 'R')
  const over = macrosMod.mergeImportedMacros(allFull, [mk('M1', '另一个不同名', ['T'])])
  assert.equal(over.touched.length, 0)
  assert.equal(over.skipped, 1)
  assert.equal(over.macros.length, 24)
  assert.equal(over.macros[0].entries[0].key, 'Q')
  // Slot cap 24: importing into a full 24-slot library skips the extra item.
  const full24 = macrosMod.createMacroSlots(Array.from({ length: 24 }, (_, i) => mk('M' + (i + 1), '宏' + (i + 1), ['A'])))
  assert.equal(full24.length, 24)
  assert.equal(macrosMod.nextMacroId(full24), null)
  const capImport = macrosMod.mergeImportedMacros(full24, [mk('EXT', '超出', ['B'])])
  assert.equal(capImport.skipped, 1)
  assert.equal(capImport.touched.length, 0)
})

test('keyNameFromCode, macroStepKeyUsage, sendable & validators match keyboard semantics', () => {
  assert.equal(macrosMod.keyNameFromCode('Backquote'), '`')
  assert.equal(macrosMod.keyNameFromCode('Minus'), '-')
  assert.equal(macrosMod.keyNameFromCode('Equal'), '=')
  assert.equal(macrosMod.keyNameFromCode('PrintScreen'), 'Print')
  assert.equal(macrosMod.keyNameFromCode('ScrollLock'), 'ScrollLk')
  assert.equal(macrosMod.keyNameFromCode('ControlLeft'), 'LCtrl')
  assert.equal(macrosMod.macroStepKeyUsage({ key: 'A', isMouse: false }), 0x04)
  assert.equal(macrosMod.macroStepKeyUsage({ key: '`', isMouse: false }), 0x35)
  assert.equal(macrosMod.macroStepKeyUsage({ key: '左 Ctrl', isMouse: false }), 0xe0) // legacy alias
  assert.equal(macrosMod.macroStepKeyUsage({ key: '左键', isMouse: true }), 0xb0)
  assert.equal(macrosMod.macroStepKeyUsage({ key: '滚轮向上', isMouse: true }), null)

  const mk = (key, isDown, isMouse = false) => ({ id: '1', key, isDown, isMouse, delayMs: 0 })
  assert.equal(macrosMod.isMacroSendable({ entries: [] }), false)
  assert.equal(macrosMod.isMacroSendable({ entries: [mk('A', false)] }), false, 'only key-up without down is not sendable')
  assert.equal(macrosMod.isMacroSendable({ entries: [mk('未知键XYZ', true)] }), false)
  assert.equal(macrosMod.isMacroSendable({ entries: [mk('A', true), mk('A', false)] }), true)
  assert.equal(macrosMod.isMacroSendable({ entries: [mk('滚轮向上', true, true)] }), false)
  const issues = macrosMod.validateMacroEntries([mk('滚轮向上', true, true), mk('A', false)])
  assert.ok(issues.some((s) => s.includes('第 1 步')))
  assert.ok(macrosMod.validateMacroEntries([mk('A', false)]).includes('缺少按下动作'))

  // Hardware sync rejects standalone modifier keys with exact step reason; empty macro is clearable.
  const modIssues = macrosMod.macroHardwareSyncIssues({ entries: [mk('LCtrl', true), mk('B', true)] })
  assert.ok(modIssues.some((s) => s.includes('第 1 步') && s.includes('修饰键')))
  assert.deepEqual(macrosMod.macroHardwareSyncIssues({ entries: [] }), [])
})

test('3-byte macro wire records match official SDK round-trip vector and unpack back losslessly', () => {
  const macro = {
    id: 'M1', name: '', playMode: 1, count: 1, updatedAt: 0,
    entries: [
      { id: 'a', key: 'A', isDown: true, isMouse: false, delayMs: 50 },
      { id: 'b', key: 'A', isDown: false, isMouse: false, delayMs: 0 },
      { id: 'c', key: '左键', isDown: true, isMouse: true, delayMs: 30 },
      { id: 'd', key: '左键', isDown: false, isMouse: true, delayMs: 0 },
    ],
  }
  const recs = macrosMod.buildMacroWireRecords(macro)
  const hex = Buffer.from(recs).toString('hex')
  assert.equal(hex, '0404000d320003040002b0000d1e0001b000')
  const block = macrosMod.packMacroHardwareBlock(macro)
  // 18 packed bytes -> aligned to the 50-byte chunk size.
  assert.equal(block.length, 50)
  assert.ok(block.slice(18).every((b) => b === 0))
  const back = macrosMod.unpackMacroHardwareBlock(block)
  assert.ok(back)
  assert.deepEqual(back.map((e) => [e.key, e.isDown, e.isMouse, e.delayMs]), [
    ['A', true, false, 50],
    ['A', false, false, 0],
    ['左键', true, true, 30],
    ['左键', false, true, 0],
  ])
  // 125 entries with delays = 750 bytes -> exactly 750-byte block.
  const maxMacro = { entries: Array.from({ length: 125 }, (_, i) => ({ id: `m${i}`, key: 'A', isDown: true, isMouse: false, delayMs: 10 })) }
  assert.equal(macrosMod.buildMacroWireRecords(maxMacro).length, 750)
  assert.equal(macrosMod.packMacroHardwareBlock(maxMacro).length, 750)
  // Dynamic allocation: beyond 750 bytes still allowed up to MACRO_SIZE_MAX (16384), aligned to 50.
  const big = { entries: Array.from({ length: 200 }, (_, i) => ({ id: `b${i}`, key: 'A', isDown: true, isMouse: false, delayMs: 10 })) }
  assert.equal(macrosMod.buildMacroWireRecords(big).length, 1200)
  assert.equal(macrosMod.packMacroHardwareBlock(big).length, 1200)
  // Over the 16384-byte per-macro limit is rejected, never truncated.
  const tooLong = { entries: Array.from({ length: 2731 }, (_, i) => ({ id: `m${i}`, key: 'A', isDown: true, isMouse: false, delayMs: 10 })) }
  assert.throws(() => macrosMod.buildMacroWireRecords(tooLong), /16384/)
  // Storage helpers: empty macros are not written (0 bytes); non-empty slot sizes align to 50.
  assert.equal(macrosMod.macroSlotSize({ entries: [] }), 0)
  assert.equal(macrosMod.macroSlotSize(big), 1200)
  const usage = macrosMod.macroSpaceUsage([{ id: 'M1', name: '', playMode: 1, count: 1, entries: [], updatedAt: 0 }])
  assert.equal(usage.total, 49792)
  assert.equal(usage.used, 0)
  assert.equal(usage.free, 49792)
  assert.equal(usage.slotLimit, 24)
})

test('mouse movement macro steps encode official type 15/16 signed displacement + fixed 100ms and unpack losslessly', () => {
  const moveEntries = [
    { id: 'u', key: '鼠标上移', isDown: true, isMouse: true, delayMs: 100, move: { dx: 0, dy: -12 } },
    { id: 'd', key: '鼠标下移', isDown: true, isMouse: true, delayMs: 100, move: { dx: 0, dy: 255 } },
    { id: 'l', key: '鼠标左移', isDown: true, isMouse: true, delayMs: 100, move: { dx: -1, dy: 0 } },
    { id: 'r', key: '鼠标右移', isDown: true, isMouse: true, delayMs: 100, move: { dx: 40, dy: 0 } },
  ]
  const macro = { id: 'M1', name: '', playMode: 1, count: 1, updatedAt: 0, entries: moveEntries }
  assert.equal(macrosMod.isMacroSendable(macro), true)
  assert.deepEqual(macrosMod.macroHardwareSyncIssues(macro), [])
  const recs = macrosMod.buildMacroWireRecords(macro)
  // type 15 = X axis (right + / left -), type 16 = Y axis (down + / up -); each followed by delay 100ms.
  assert.equal(Buffer.from(recs).toString('hex'), '10f4ff0d640010ff000d64000fffff0d64000f28000d6400')
  const back = macrosMod.unpackMacroHardwareBlock(macrosMod.packMacroHardwareBlock(macro))
  assert.ok(back)
  assert.deepEqual(back.map((e) => [e.move?.dx, e.move?.dy, e.delayMs, e.key]), [
    [0, -12, 100, '鼠标上移'],
    [0, 255, 100, '鼠标下移'],
    [-1, 0, 100, '鼠标左移'],
    [40, 0, 100, '鼠标右移'],
  ])
  // normalizeMacro preserves movement on import/export; invalid diagonal vector is rejected.
  const normalized = macrosMod.normalizeMacro({ entries: [{ key: 'x', delayMs: 50, move: { dx: 12, dy: 0 } }] }, 'M2')
  assert.deepEqual(normalized?.entries[0].move, { dx: 12, dy: 0 })
  assert.equal(normalized?.entries[0].delayMs, 100)
  assert.equal(macrosMod.normalizeMacroMove({ dx: 3, dy: 4 }), null)
  assert.equal(macrosMod.normalizeMacroMove({ dx: 0, dy: 0 }), null)
  const exported = macrosMod.buildMacroFile([macrosMod.createMacroSlots([macro])[0]])
  assert.deepEqual(exported.macros[0].entries[0].move, { dx: 0, dy: -12 })
})

test('planMacroSlotSync writes only changed slots and skips unsupported macro steps with reasons', () => {
  const local = macrosMod.createMacroSlots([
    { id: 'M1', name: '连招', playMode: 1, count: 1, entries: [{ id: '1', key: 'Q', isDown: true, isMouse: false, delayMs: 10 }], updatedAt: 0 },
    { id: 'M2', name: '', playMode: 1, count: 1, entries: [{ id: '2', key: '滚轮向下', isDown: true, isMouse: true, delayMs: 0 }], updatedAt: 0 },
  ])
  // Device has legacy 8 slots (750 bytes each); M1 needs a 50-byte allocation -> delete + recreate.
  const deviceSlots = Array.from({ length: 8 }, (_, i) => ({
    macroId: i + 1, byteSize: 750, name: 'YM00', data: new Array(750).fill(0),
  }))
  const plan = macrosMod.planMacroSlotSync(deviceSlots, local)
  assert.equal(plan.writes.length, 1)
  assert.equal(plan.writes[0].localId, 'M1')
  assert.equal(plan.writes[0].name, '连招')
  assert.equal(plan.writes[0].writeData, true)
  assert.equal(plan.writes[0].size, 50)
  assert.equal(plan.skipped.length, 1)
  assert.equal(plan.skipped[0].id, 'M2')
  assert.match(plan.skipped[0].reason, /第 1 步/)
  // Unused device slots 3..8 are deleted; slot 1 is recreated with its new allocation size.
  assert.deepEqual(plan.creates, [{ macroId: 1, localId: 'M1', size: 50 }])
  assert.deepEqual(plan.deletes, [8, 7, 6, 5, 4, 3, 1])
  assert.equal(plan.unchanged.length, 0)
  // Empty macros are neither written nor reported as unchanged; stale device slots for them are deleted.
  const emptyPlan = macrosMod.planMacroSlotSync(
    [{ macroId: 2, byteSize: 750, name: 'YM00', data: new Array(750).fill(0) }],
    macrosMod.createMacroSlots([{ id: 'M1', name: '', playMode: 1, count: 1, entries: [], updatedAt: 0 }]),
  )
  assert.equal(emptyPlan.writes.length, 0)
  assert.equal(emptyPlan.creates.length, 0)
  assert.deepEqual(emptyPlan.deletes, [2])
  assert.equal(emptyPlan.unchanged.length, 0)
  // Re-running the plan against the synced device state is a no-op.
  const syncedDevice = [
    { macroId: 1, byteSize: 50, name: '连招', data: plan.writes[0].dataBlock },
  ]
  const again = macrosMod.planMacroSlotSync(syncedDevice, local)
  assert.equal(again.writes.length, 0)
  assert.equal(again.creates.length, 0)
  assert.equal(again.deletes.length, 0)
  assert.ok(again.unchanged.includes('M1'))
  assert.equal(again.skipped.length, 1)
})

test('macroBindingLabel reflects live macro playMode/count and macro tuples map cleanly', () => {
  const m = { id: 'M1', name: '', playMode: 1, count: 5, entries: [{ id: '1', key: 'Q', isDown: true, isMouse: false, delayMs: 0 }], updatedAt: 0 }
  assert.equal(macrosMod.macroBindingLabel({ macroId: 'M1', playMode: 1, count: 1 }, [m]), '宏 1 × 5')
  const t4 = macrosMod.macroTupleForMacro(m)
  assert.deepEqual(t4, { type: 4, code: 1, param1: 0, param2: 5 })
  assert.deepEqual(macrosMod.macroTupleForMacro({ ...m, playMode: 4 }), { type: 5, code: 1, param1: 0, param2: 0 })
  assert.deepEqual(macrosMod.macroTupleForMacro({ ...m, playMode: 2 }), { type: 6, code: 1, param1: 0, param2: 0 })
  assert.deepEqual(macrosMod.macroTupleForMacro({ ...m, playMode: 7, count: 1 }), { type: 7, code: 1, param1: 0, param2: 0 })
  assert.deepEqual(macrosMod.bindingFromHardwareTuple(7, 1, 0, 0), { macroId: 'M1', playMode: 7, count: 1 })
  assert.equal(macrosMod.macroUiMode({ playMode: 1, count: 1 }), 'normal')
  assert.equal(macrosMod.macroUiMode({ playMode: 1, count: 5 }), 'repeat')
  assert.equal(macrosMod.macroUiMode({ playMode: 7, count: 1 }), 'releaseNow')
  assert.equal(macrosMod.macroTriggerLabel({ playMode: 1, count: 1 }), '正常')
  assert.equal(macrosMod.macroTriggerLabel({ playMode: 1, count: 5 }), '播放完指定次数后停止')
  assert.equal(macrosMod.macroSummary({ ...m, playMode: 1, count: 1 }), '1 个动作 · 正常')
  assert.equal(macrosMod.macroSummary({ ...m, playMode: 1, count: 5 }), '1 个动作 · 重复 5 次')
  assert.equal(macrosMod.macroSummary({ ...m, playMode: 4 }), '1 个动作 · 释放停止')
  assert.equal(macrosMod.macroSummary({ ...m, playMode: 7, count: 1 }), '1 个动作 · 释放立即停止')
  assert.equal(bindings.macroSlotNumberFromTuple(4, 233, 0), null)
  assert.equal(bindings.isMacroTupleType(13), false)
  const custom = bindings.buildKeyboardComboOption(0x13, 0x03)
  assert.equal(custom.label, 'Ctrl + Shift + P')
  assert.equal(custom.code, 0x13)
  assert.equal(custom.param1, 3)
  assert.equal(bindings.hidUsageFromDomCode('Backquote'), 0x35)
  assert.equal(bindings.validateHardwareButtonTuple({ buttonId: 4, type: 13, code: 0x23, param1: 2 }), null)
  assert.notEqual(bindings.validateHardwareButtonTuple({ buttonId: 4, type: 0, code: 0 }), null)
  assert.notEqual(bindings.validateHardwareButtonTuple({ buttonId: 4, type: 9, code: 4 }), null)
})

test('X1 protocol builders match real captured SetDPIStageColor ACK hex and macro chunk headers', () => {
  const hexToBytes = (hex) => {
    const out = new Uint8Array(hex.length / 2)
    for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
    return out
  }
  const realAck = hexToBytes('0001050505000000051122330000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000007b00')
  const parsed = proto.parseX1Response(realAck, 0x05, 0x05)
  const c = proto.parseDpiStageColor(parsed.data)
  assert.deepEqual(c, { stageId: 5, r: 17, g: 34, b: 51 })
  assert.deepEqual([...proto.buildDpiStageColorSet(5, 17, 34, 51)], [0, 5, 17, 34, 51])
  assert.deepEqual([...proto.buildDpiStageColorGet(5)], [0, 5, 0, 0, 0, 0])

  // SetMacroData wire frame: 06:06, b4=56 (0x38), header [idLo,idHi,offLo,offHi,0,0], records from byte 6 of data.
  const recs = [4, 4, 0, 13, 50, 0]
  const chunkData = proto.buildMacroDataSetChunk(8, 50, recs)
  assert.equal(chunkData.length, 56)
  assert.deepEqual([...chunkData.subarray(0, 6)], [8, 0, 50, 0, 0, 0])
  const tx = proto.buildX1Request({ group: 0x06, sub: 0x06, dataLength: 56, data: chunkData, modeByte: 0 })
  assert.deepEqual([...tx.subarray(2, 9)], [0x06, 0x06, 56, 0, 0, 8, 0])
  assert.equal(tx[7 + 2], 50) // data[2] = offset low byte at b[9]
  assert.deepEqual([...tx.subarray(7 + 6, 7 + 12)], [4, 4, 0, 13, 50, 0])
  assert.equal(proto.hasValidX1Checksum(tx), true)
  // SetMacroName header carries total UTF-16LE byte length at data[4..5].
  const nameBytes = macrosMod.utf16leBytes('连招')
  const nameChunk = proto.buildMacroNameSetChunk(8, 0, nameBytes.length, nameBytes)
  assert.deepEqual([...nameChunk.subarray(0, 6)], [8, 0, 0, 0, 4, 0])
})

test('X1Device stage colors read from 05:85, only changed color written and read back, lighting independent', async () => {
  const link = new FakeFirmwareLink(proto)
  const dev = new deviceMod.X1Device({ modeByte: 0, link, settleMs: 0 })
  const initial = await dev.readParams()
  assert.equal(initial.stages.length, 5)
  assert.equal(initial.stages[0].color, '#FF0000')
  assert.equal(initial.stages[4].color, '#FF8000')
  assert.equal(initial.lighting.color, '#0A141E') // ledRgb [10,20,30]

  const next = await dev.applyPatch(
    {
      stages: [
        { id: 1, x: 400, y: 400, color: '#112233' },
        { id: 5, x: 6400, y: 6400, color: '#ABCDEF' },
      ],
    },
    initial,
    [],
  )
  assert.equal(link.state.setCounts.get('5:5'), 2, 'only 2 changed stage colors written to 05:05')
  assert.equal(next.stages[0].color, '#112233')
  assert.equal(next.stages[4].color, '#ABCDEF')
  assert.equal(next.lighting.color, '#0A141E', 'RGB indicator LED must remain independent of stage colors')

  // stageCount clamped to 6 and supports 6th stage color roundtrip.
  const six = await dev.applyPatch({ stageCount: 6 }, next, [])
  assert.equal(six.stageCount, 6)
  assert.equal(six.stages.length, 6)
  dev.close()
})

test('X1Device macro sync writes changed slots with readback verify, skips unchanged, clears bindings across profiles', async () => {
  const link = new FakeFirmwareLink(proto)
  const dev = new deviceMod.X1Device({ modeByte: 0, link, settleMs: 0 })
  const local = macrosMod.createMacroSlots([
    {
      id: 'M1', name: '技能连招', playMode: 1, count: 3,
      entries: [
        { id: '1', key: 'Q', isDown: true, isMouse: false, delayMs: 50 },
        { id: '2', key: 'Q', isDown: false, isMouse: false, delayMs: 0 },
      ],
      updatedAt: 0,
    },
    {
      id: 'M2', name: '含修饰不支持', playMode: 1, count: 1,
      entries: [{ id: '3', key: 'LCtrl', isDown: true, isMouse: false, delayMs: 0 }],
      updatedAt: 0,
    },
  ])

  const r1 = await dev.syncMacros(local)
  assert.equal(r1.synced.length, 1)
  assert.equal(r1.synced[0].id, 'M1')
  assert.equal(r1.skipped.length, 1)
  assert.equal(r1.skipped[0].id, 'M2')
  assert.equal(r1.unchanged.length, 0)
  assert.equal(link.state.setCounts.get('6:3'), 1, 'missing macro slot is created via Set 06:03')
  assert.equal(link.state.macros.get(1).size, 50, 'created with the exact chunk-aligned wire size')
  assert.equal(link.state.setCounts.get('6:6'), 1, '50-byte block writes exactly 1 data chunk')
  assert.equal(link.state.macros.get(1).nameBytes.length, '技能连招'.length * 2)
  assert.equal(link.state.macros.get(1).data[0], 4)
  assert.equal(link.state.macros.get(1).data[1], 0x14) // 'Q' HID usage 0x14 (20)

  // Repeat sync with identical content -> zero 6:3 / 6:5 / 6:6 writes!
  const wDataBefore = link.state.setCounts.get('6:6')
  const wNameBefore = link.state.setCounts.get('6:5') ?? 0
  const wCreateBefore = link.state.setCounts.get('6:3') ?? 0
  const r2 = await dev.syncMacros(local)
  assert.equal(r2.synced.length, 0)
  assert.equal(r2.unchanged.length, 1)
  assert.equal(link.state.setCounts.get('6:6'), wDataBefore)
  assert.equal(link.state.setCounts.get('6:5') ?? 0, wNameBefore)
  assert.equal(link.state.setCounts.get('6:3') ?? 0, wCreateBefore)

  // Bind button 4 on profile 1 and button 2 on profile 2 to macro 1, then clear across profiles without changing active profile.
  await dev.writeButtonBindings(1, [{ buttonId: 4, type: 4, code: 1, param1: 0, param2: 3 }])
  await dev.writeButtonBindings(2, [{ buttonId: 2, type: 5, code: 1, param1: 0, param2: 0 }])
  const b4 = await dev.readButtons(1)
  assert.equal(b4.find((b) => b.buttonId === 4).label, '宏 1 × 3 次')
  const p2b2 = await dev.readButtons(2)
  assert.equal(p2b2.find((b) => b.buttonId === 2).label, '宏 1（释放停止）')

  const cleared = await dev.clearMacroButtonBindings(1)
  assert.equal(cleared.currentProfileId, 1)
  assert.equal(cleared.currentProfileCount, 1)
  assert.equal(cleared.allProfilesCount, 2)
  assert.equal(cleared.perProfileCounts[2], 1)
  assert.equal(link.state.activeProfile, 1, 'active profile must stay 1 after clearing profile 2 bindings')
  assert.equal((await dev.readButtons(1)).find((b) => b.buttonId === 4).type, 1)
  assert.equal((await dev.readButtons(2)).find((b) => b.buttonId === 2).type, 1)
  dev.close()
})

test('X1Device factory reset deletes other profiles, switches to the first slot and resets it via 02:05', async () => {
  const link = new FakeFirmwareLink(proto)
  const dev = new deviceMod.X1Device({ modeByte: 0, link, settleMs: 0 })
  // Customize profile 2 and make it active before the reset.
  await dev.writeButtonBindings(2, [{ buttonId: 5, type: 9, code: 1, param1: 0, param2: 0 }])
  await dev.setActiveProfileId(2)
  assert.deepEqual(await dev.readProfileIds(), [1, 2, 3, 4])

  // Single-slot device reset (02:05) on slot 2: only slot 2 reverts; slot list and slot 3 stay.
  await dev.writeButtonBindings(3, [{ buttonId: 5, type: 9, code: 2, param1: 0, param2: 0 }])
  await dev.resetProfileSlot(2)
  assert.deepEqual(await dev.readProfileIds(), [1, 2, 3, 4])
  assert.equal((await dev.readButtons(2)).find((b) => b.buttonId === 5).label, '前进')
  assert.equal((await dev.readButtons(3)).find((b) => b.buttonId === 5).type, 9)
  assert.equal((await dev.readButtons(3)).find((b) => b.buttonId === 5).code, 2)

  // Same sequence as x1-host `profile_factory_reset`.
  const ids = [...(await dev.readProfileIds())].sort((a, b) => a - b)
  const keepId = ids[0]
  for (let i = ids.length - 1; i >= 0; i--) {
    if (ids[i] !== keepId) await dev.deleteProfileSlot(ids[i])
  }
  await dev.setActiveProfileId(keepId)
  await dev.resetProfileSlot(keepId)

  assert.deepEqual(await dev.readProfileIds(), [1])
  assert.equal(await dev.readActiveProfileId(), 1)
  assert.equal(link.state.setCounts.get('2:4'), 3, 'slots 4,3,2 deleted via Set 02:04')
  assert.equal(link.state.setCounts.get('2:5'), 2, 'single-slot reset + kept slot reset via Set 02:05')
  assert.equal((await dev.readButtons(1)).find((b) => b.buttonId === 5).label, '前进')
  dev.close()
})

test('macrosFromDeviceTable maps device slots into the local 24-slot library (device wins)', () => {
  const src = {
    id: 'M1', name: '甲', playMode: 4, count: 5, updatedAt: 0,
    entries: [
      { id: 'a', key: 'A', isDown: true, isMouse: false, delayMs: 30 },
      { id: 'b', key: 'A', isDown: false, isMouse: false, delayMs: 0 },
    ],
  }
  const block = macrosMod.packMacroHardwareBlock(src)
  const table = {
    slots: [
      { macroId: 1, byteSize: block.length, name: '甲', data: block },
      { macroId: 3, byteSize: 750, name: '空壳', data: new Array(750).fill(0) },
      { macroId: 5, byteSize: 750, name: '', data: new Array(750).fill(0) },
      { macroId: 7, byteSize: 750, name: '未知', data: [9, 0, 0, ...new Array(747).fill(0)] },
      { macroId: 25, byteSize: 750, name: '超出', data: new Array(750).fill(0) },
    ],
  }
  const fallback = macrosMod.createMacroSlots([
    { id: 'M3', name: '本机旧名', playMode: 4, count: 3, entries: [], updatedAt: 0 },
    { id: 'M7', name: '本机原宏', playMode: 1, count: 1, entries: [{ id: 'x', key: 'B', isDown: true, isMouse: false, delayMs: 0 }], updatedAt: 0 },
    { id: 'M9', name: '不在鼠标内', playMode: 1, count: 1, entries: [{ id: 'y', key: 'C', isDown: true, isMouse: false, delayMs: 0 }], updatedAt: 0 },
  ])
  const res = macrosMod.macrosFromDeviceTable(table, {
    triggers: { M1: { playMode: 4, count: 5 } },
    fallback,
  })
  assert.equal(res.macros.length, 24)
  assert.equal(res.macros[0].id, 'M1')
  assert.equal(res.macros[0].name, '甲')
  assert.equal(res.macros[0].entries.length, 2)
  assert.equal(res.macros[0].entries[0].key, 'A')
  assert.equal(res.macros[0].entries[0].delayMs, 30)
  assert.equal(res.macros[0].playMode, 4)
  assert.equal(res.macros[0].count, 5)
  // Name-only shell on device is kept (name counts as content); trigger stays from fallback when unbound.
  assert.equal(res.macros[2].name, '空壳')
  assert.equal(res.macros[2].entries.length, 0)
  assert.equal(res.macros[2].playMode, 4)
  assert.equal(res.macros[2].count, 3)
  // All-zero unnamed device slot -> empty placeholder.
  assert.equal(macrosMod.isMacroSlotEmpty(res.macros[4]), true)
  // Undecodable slot keeps the fallback local macro.
  assert.equal(res.macros[6].name, '本机原宏')
  assert.equal(res.macros[6].entries[0].key, 'B')
  // Local macro not present on the device is dropped (device wins).
  assert.equal(macrosMod.isMacroSlotEmpty(res.macros[8]), true)
  assert.deepEqual(res.imported, ['M1', 'M3'])
  assert.equal(res.skipped.length, 2)
  assert.ok(res.skipped.some((x) => x.id === 'M7'))
  assert.ok(res.skipped.some((x) => x.id === 'M25'))
})

test('X1Device.readMacroTable reads slot name/data back and round-trips through macrosFromDeviceTable', async () => {
  const link = new FakeFirmwareLink(proto)
  const dev = new deviceMod.X1Device({ modeByte: 0, link, settleMs: 0 })
  const macro = {
    id: 'M2', name: '读取宏', playMode: 1, count: 1, updatedAt: 0,
    entries: [
      { id: 'a', key: 'A', isDown: true, isMouse: false, delayMs: 30 },
      { id: 'b', key: 'A', isDown: false, isMouse: false, delayMs: 0 },
    ],
  }
  await dev.syncMacros(macrosMod.createMacroSlots([macro]))
  const table = await dev.readMacroTable()
  assert.equal(table.count, 1)
  assert.deepEqual(table.macroIds, [2])
  assert.equal(table.slots[0].name, '读取宏')
  const res = macrosMod.macrosFromDeviceTable(table)
  assert.equal(res.macros[1].id, 'M2')
  assert.equal(res.macros[1].name, '读取宏')
  assert.equal(res.macros[1].entries.length, 2)
  assert.equal(res.macros[1].entries[0].key, 'A')
  assert.equal(res.macros[1].entries[0].delayMs, 30)
  assert.deepEqual(res.imported, ['M2'])
  dev.close()
})

test('readMacroTable strict mode rejects read failures instead of returning an empty table', async () => {
  const link = new FakeFirmwareLink(proto)
  const dev = new deviceMod.X1Device({ modeByte: 0, link, settleMs: 0 })
  const original = dev.get.bind(dev)
  dev.get = async (cmd, ...rest) => {
    if (cmd === proto.X1_CMD.macroNum || (cmd && cmd.group === 6 && cmd.sub === 1)) {
      throw new Error('通信超时')
    }
    return original(cmd, ...rest)
  }
  await assert.rejects(() => dev.readMacroTable({ strict: true }), /读取鼠标宏表失败（数量）/)
  // Non-strict keeps the legacy tolerant behavior (empty table).
  const loose = await dev.readMacroTable()
  assert.equal(loose.count, 0)
  dev.get = original
  const strictEmpty = await dev.readMacroTable({ strict: true })
  assert.equal(strictEmpty.count, 0)
  assert.deepEqual(strictEmpty.slots, [])
  dev.close()
})

test('MockMouseTransport simulates dynamic macro sync diff, remove bindings and 6-stage clamp', async () => {
  const mock = new mockMod.MockMouseTransport()
  await mock.start()
  const devId = 'xiaomi-x1:mock'
  const local = macrosMod.createMacroSlots([
    { id: 'M1', name: 'Mock宏', playMode: 4, count: 1, entries: [{ id: 'a', key: 'A', isDown: true, isMouse: false, delayMs: 20 }], updatedAt: 0 },
  ])
  const first = await mock.syncMacros(devId, local)
  assert.equal(first.synced.length, 1)
  const again = await mock.syncMacros(devId, local)
  assert.equal(again.synced.length, 0)
  assert.equal(again.unchanged.length, 1)
  // Read table back from mock (device -> local, device wins).
  const readBack = await mock.readMacros(devId)
  assert.equal(readBack.count, 1)
  assert.deepEqual(readBack.macroIds, [1])
  assert.equal(readBack.slots[0].name, 'Mock宏')
  assert.equal(readBack.space.totalBytes, macrosMod.MACRO_SPACE_TOTAL)
  const restored = macrosMod.macrosFromDeviceTable(readBack)
  assert.equal(restored.macros[0].name, 'Mock宏')
  assert.equal(restored.macros[0].entries[0].key, 'A')
  assert.equal(restored.macros[0].entries[0].delayMs, 20)
  assert.deepEqual(restored.imported, ['M1'])

  await mock.applyParams(devId, { buttons: [{ buttonId: 3, type: 5, code: 1, param1: 0, param2: 0 }] }, [])
  const bindingsRead = await mock.readAllButtons(devId)
  assert.equal(bindingsRead[1].find((b) => b.buttonId === 3).type, 5)
  const removed = await mock.removeMacroBindings(devId, 1)
  assert.equal(removed.allProfilesCount, 1)
  assert.equal((await mock.readParams(devId, [])).buttons.find((b) => b.buttonId === 3).type, 1)

  const six = await mock.applyParams(devId, { stageCount: 6 }, [])
  assert.equal(six.stageCount, 6)
  const three = await mock.applyParams(devId, { stageCount: 3 }, [])
  assert.equal(three.stageCount, 3)

  // Device reset on the current slot only: other slots keep their settings.
  await mock.createProfileSlot(devId, 4, '配置4')
  await mock.applyParams(devId, { profileId: 2 }, [])
  await mock.applyParams(devId, { pollingRate: 500 }, [])
  await mock.applyParams(devId, { profileId: 3 }, [])
  await mock.applyParams(devId, { pollingRate: 500 }, [])
  await mock.applyParams(devId, { profileId: 2 }, [])
  const slotReset = await mock.resetProfile(devId, 2, [])
  assert.equal(slotReset.profileId, 2)
  assert.equal(slotReset.pollingRate, 1000)
  assert.deepEqual(slotReset.profileIds, [1, 2, 3, 4])
  await mock.applyParams(devId, { profileId: 3 }, [])
  assert.equal((await mock.readParams(devId, [])).pollingRate, 500)
  await mock.applyParams(devId, { profileId: 2 }, [])

  // Factory reset keeps only the first onboard slot, switches to it and restores its defaults.
  await mock.applyParams(devId, { profileId: 2 }, [])
  const reset = await mock.resetButtons(devId, 1, [])
  assert.deepEqual(reset.profileIds, [1])
  assert.equal(reset.profileId, 1)
  assert.equal((await mock.readProfileState(devId)).profileIds.length, 1)
  await mock.dispose()
})
