// Test only: moves the clock of the process that loads it (node --import). CLOCK_FILE holds the shift in milliseconds.
import fs from 'node:fs';

const RealDate = Date;
let shift = 0;
const read = () => { try { shift = Number(fs.readFileSync(process.env.CLOCK_FILE, 'utf8')) || 0; } catch { /* keep the last value */ } };
read();
setInterval(read, 100).unref();
globalThis.Date = class extends RealDate {
  constructor(...args) { super(...(args.length ? args : [RealDate.now() + shift])); }
  static now() { return RealDate.now() + shift; }
};
