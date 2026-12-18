// node --test js/ui/sky.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { sunTimes, skyAt, arubaTime } from './sky.js';
test('Aruba sun times are right to a few minutes', () => {
  const dec = sunTimes(new Date('2026-12-18T16:00:00Z'));   // noon in Aruba
  assert.match(arubaTime(dec.rise), /^6:(4\d|5\d) am$/);
  assert.match(arubaTime(dec.set), /^6:(1\d|2\d) pm$/);
  const jun = sunTimes(new Date('2026-06-21T16:00:00Z'));
  assert.match(arubaTime(jun.set), /^7:\d\d pm$/);
});
test('night, gold and day', () => {
  assert.equal(skyAt(new Date('2026-12-18T03:00:00Z')).sky, 'night');   // 11 pm Aruba
  assert.equal(skyAt(new Date('2026-12-18T16:00:00Z')).sky, 'day');
  assert.equal(skyAt(new Date('2026-12-18T22:00:00Z')).sky, 'gold');    // 6 pm Aruba
  const noon = skyAt(new Date('2026-12-18T16:30:00Z')).sun;
  assert.ok(noon > 0.4 && noon < 0.6);
});
