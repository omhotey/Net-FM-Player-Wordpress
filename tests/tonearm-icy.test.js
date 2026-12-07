const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require('node:path').join(__dirname, '../assets/net-fm-player.js'), 'utf8');
function extract(name) {
  const start = source.indexOf('    function ' + name + '(');
  assert.notEqual(start, -1);
  let depth = 0;
  for (let i = source.indexOf('{', start); i < source.length; i++) {
    if (source[i] === '{') depth++;
    if (source[i] === '}' && --depth === 0) return source.slice(start, i + 1);
  }
  throw new Error('Unterminated function');
}
const entry = { duration: 200, elapsed: 100 };
const ctx = vm.createContext({
  icyData: { now_playing: entry }, icyDataAt: 9000, icyInitialTrack: true,
  icyTrackStartedAt: 5, tonearmClockInitialized: false, tonearmNeedsPlaybackSync: true,
  audio: { currentTime: 10, buffered: { length: 1, end: () => 13 } },
  Date: { now: () => 11000 }, result: null,
  syncTonearm(value) { ctx.result = value; }
});
vm.runInContext(extract('syncIcyTonearm'), ctx);
ctx.syncIcyTonearm(entry);
assert.equal(ctx.result.elapsed, 99, 'Initial live song accounts for API age and buffer');
assert.equal(ctx.result.duration, 200);
ctx.icyInitialTrack = false;
ctx.syncIcyTonearm(entry);
assert.equal(ctx.result.elapsed, 5, 'Late duration for next audible track starts at its marker');
ctx.tonearmClockInitialized = true;
ctx.result = null;
ctx.syncIcyTonearm(entry);
assert.equal(ctx.result, null, 'Later metadata does not reset the running clock');
ctx.tonearmClockInitialized = false;
ctx.syncIcyTonearm({ duration: 0 });
assert.equal(ctx.result, null, 'Unknown duration does not invent progress');
console.log('ICY tonearm initial position, buffered delay and late duration checks passed');

const frames = vm.createContext({
  destroyed: false, tonearmClockRunning: true, trackChangeActive: false,
  trackDuration: 100, trackElapsed: 0, tonearmFrameAt: 1000,
  tonearmCatchupRemaining: 0, TONEARM_MAX_CATCHUP_RATE: 0.12,
  TONEARM_START_ANGLE: 87, TONEARM_END_ANGLE: 101, TRACK_CHANGE_LEAD_SECONDS: 0,
  tonearmLastBaseAngle: 87, trackEndReached: false, tonearmFrame: null,
  window: { requestAnimationFrame: () => 1 }, angles: [],
  setTonearmAngle(value) { frames.angles.push(value); frames.tonearmLastBaseAngle = value; },
  startBoundaryPolling() {}, scheduleEndOfTrackTransition() {}, beginEndOfTrackTransition() {}
});
vm.runInContext(extract('updateTonearmFrame'), frames);
frames.updateTonearmFrame(51000);
assert.equal(frames.angles.at(-1), 94, 'Half of the audible duration reaches the middle groove');
frames.tonearmClockRunning = false;
frames.updateTonearmFrame(71000);
assert.equal(frames.angles.at(-1), 94, 'Paused playback does not advance the arm');
frames.tonearmClockRunning = true;
frames.tonearmFrameAt = 71000;
frames.updateTonearmFrame(121000);
assert.equal(frames.angles.at(-1), 101, 'Track end reaches the inner groove');
console.log('Tonearm progresses through grooves and freezes when playback stops');
