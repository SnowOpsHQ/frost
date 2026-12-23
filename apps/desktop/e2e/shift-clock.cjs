// Loaded in main before the app's own code (harness.ts, `mainPreload`): `globalThis.__shiftClock(ms)` moves
// main's `Date` by `ms`, so one run can save page versions and rankings on different days. Test code only.
const RealDate = Date;
let shift = 0;
globalThis.__shiftClock = (ms) => {
  shift = ms;
};
globalThis.Date = class Date extends RealDate {
  constructor(...args) {
    if (args.length === 0) super(RealDate.now() + shift);
    else super(...args);
  }
  static now() {
    return RealDate.now() + shift;
  }
  static [Symbol.hasInstance](value) {
    return value instanceof RealDate;
  }
};
