// Offline-only synthetic mouse transport. It has no native code, no USB/HID access
// and is not a driver for any real mouse. Report bytes below are invented for tests.
const fs = require('node:fs');
function createFakeMouse() {
  const logFile = process.env.SYNTHETIC_MOUSE_LOG || '';
  const state = { opened: 0, closed: 0, reads: 0, writes: 0, observes: 0 };
  const append = (entry) => { if (logFile) fs.appendFileSync(logFile, JSON.stringify(entry) + '\n'); };
  return {
    state,
    async open() {
      state.opened++; append({ op: 'open', pid: process.pid });
      let closed = false;
      return {
        async getFeature(id, length) {
          if (closed) throw new Error('synthetic mouse handle is closed');
          state.reads++; append({ op: 'get', id, length, pid: process.pid });
          // A toy identity report: NUL-padded ASCII token, intentionally not a G5 frame.
          const token = Buffer.from(process.env.SYNTHETIC_MOUSE_OBSERVED ?? 'alpha-0001', 'utf8');
          return Buffer.concat([Buffer.from([0x71, 0x01]), token.subarray(0, length - 2)]);
        },
        async write(bytes) {
          if (closed) throw new Error('synthetic mouse handle is closed');
          state.writes++; append({ op: 'write', bytes: Array.from(bytes), pid: process.pid });
        },
        async read() { state.reads++; return 0; },
        close() { if (closed) return; closed = true; state.closed++; append({ op: 'close', pid: process.pid }); },
      };
    },
  };
}
module.exports = { createFakeMouse };
