// Real child-process harness for the synthetic mouse fixture. Frames are toy bytes
// and the HID transport is fake; this never touches native HID or real hardware.
const readline = require('node:readline');
const { activate } = require('./Synthetic-Mouse-1.0.0/backend.cjs');
(async () => {
  const context = { moduleId: 'twoinhub.mouse.synthetic', userDataDir: process.env.SYNTHETIC_TEST_USER_DATA || '.', moduleDir: __dirname };
  if (!process.env.TWOINHUB_MODULE_ID) process.env.TWOINHUB_MODULE_ID = 'twoinhub.mouse.synthetic';
  const exports = await activate(context);
  const api = exports.commands;
  const cin = readline.createInterface({ input: process.stdin });
  cin.on('line', async (line) => {
    let request; try { request = JSON.parse(line); } catch { return; }
    try {
      let result;
      if (request.cmd === 'pulse') result = await api.pulse(request.args);
      else if (request.cmd === 'claim') result = await api.claim(request.args);
      else if (request.cmd === 'release') result = await api.release(request.args);
      else if (request.cmd === 'diagnostics') result = await api.diagnostics();
      else if (request.cmd === 'dispose') { await exports.dispose(); result = { ok: true }; }
      else throw new Error('unknown synthetic mouse command');
      process.stdout.write(JSON.stringify({ id: request.id, ok: true, result }) + '\n');
    } catch (error) { process.stdout.write(JSON.stringify({ id: request.id, ok: false, error: error.message }) + '\n'); }
    if (request.cmd === 'dispose') { cin.close(); process.exit(0); }
  });
  process.stdout.write(JSON.stringify({ ready: true, pid: process.pid, kind: require('./Synthetic-Mouse-1.0.0/module.json').kind }) + '\n');
})().catch((error) => { process.stderr.write(String(error.stack || error) + '\n'); process.exit(1); });
