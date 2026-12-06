// Every published file is untrusted: the server can be older than the site, rolled back, or wrong.
// Each reader returns a fully typed value or null and never throws. A malformed entry inside a file is
// dropped and its neighbours kept. Every string is cleaned again, every address must be base58, and a
// number that is not finite becomes null, never 0 (and a 0 stays 0).
// The readers are split by file kind; this module is their one entry point.
export { hasMoonsFile, readMeta, readRulesInForce, readSystem } from './validate-system.js';
export { readArrivals } from './validate-arrivals.js';
export { readChunk, readMoons, readPlanet } from './validate-rows.js';
export { readReplayState, REPLAY_MAX_BYTES } from './validate-replay.js';
