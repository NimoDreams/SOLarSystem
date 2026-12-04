// Fills the placeholder page's status line from /data/v1/meta.json, every 30 seconds.
// Text only: every value goes through textContent, and numbers must be real JSON numbers (counts: non-negative whole numbers) first.
// Without a document (the infra tests run it that way) it only exposes describeStatus.
(function () {
  'use strict';

  var STALE_AFTER_SEC = 180;
  var REFRESH_MS = 30000;
  var UNAVAILABLE = { line: 'Status unavailable', tone: 'unavailable', counts: null };

  // Only a real JSON number counts: a string (including "") is never converted.
  function finite(value) {
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
  }

  function count(value) {
    var n = finite(value);
    return n !== null && n >= 0 && Number.isInteger(n) ? n : null;
  }

  function plural(n, one, many) {
    return n.toLocaleString('en-US') + ' ' + (n === 1 ? one : many);
  }

  function describeCounts(counts) {
    if (!counts || typeof counts !== 'object') return null;
    var planets = count(counts.planets);
    var stars = count(counts.stars);
    var tiers = counts.memecoins;
    if (planets === null || stars === null || !tiers || typeof tiers !== 'object') return null;
    var moon = count(tiers.moon);
    var asteroid = count(tiers.asteroid);
    var dust = count(tiers.dust);
    var faded = count(tiers.faded);
    if (moon === null || asteroid === null || dust === null || faded === null) return null;
    return [
      plural(planets, 'planet', 'planets'),
      plural(stars, 'star', 'stars'),
      plural(moon + asteroid + dust + faded, 'memecoin', 'memecoins'),
      plural(moon, 'moon', 'moons'),
    ].join(', ');
  }

  function utcDate(sec) {
    var d = new Date(sec * 1000);
    return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
  }

  /** meta: the parsed meta.json (untrusted); nowSec: the browser's clock in Unix seconds. */
  function describeStatus(meta, nowSec) {
    if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return UNAVAILABLE;
    var state = meta.state;
    var line;
    var tone;
    if (state === 'live') {
      var generatedAt = finite(meta.generatedAt);
      if (generatedAt === null) return UNAVAILABLE;
      var age = Math.max(0, Math.floor(nowSec - generatedAt));
      if (age < STALE_AFTER_SEC) {
        line = 'LIVE, updated ' + plural(age, 'second', 'seconds') + ' ago';
        tone = 'live';
      } else {
        line = 'Stale: last update ' + plural(Math.floor(age / 60), 'minute', 'minutes') + ' ago';
        tone = 'stale';
      }
    } else if (state === 'paused') {
      line = 'Paused';
      tone = 'paused';
    } else if (state === 'ended') {
      var endedAt = finite(meta.recordingEndedAt);
      var date = endedAt === null ? null : utcDate(endedAt);
      if (date === null) return UNAVAILABLE;
      line = 'Recording ended on ' + date;
      tone = 'ended';
    } else {
      return UNAVAILABLE;
    }
    return { line: line, tone: tone, counts: describeCounts(meta.counts) };
  }

  if (typeof document === 'undefined') {
    globalThis.solarSystemStatus = { describeStatus: describeStatus };
    return;
  }

  var lineEl = document.getElementById('status-line');
  var countsEl = document.getElementById('status-counts');
  if (!lineEl || !countsEl) return;

  function show(status) {
    lineEl.textContent = status.line;
    lineEl.className = 'status-line status-' + status.tone;
    countsEl.textContent = status.counts === null ? '' : status.counts;
  }

  function refresh() {
    fetch('/data/v1/meta.json', { cache: 'no-store', credentials: 'omit' })
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (meta) {
        show(describeStatus(meta, Date.now() / 1000));
      })
      .catch(function () {
        show(UNAVAILABLE);
      });
  }

  lineEl.textContent = 'Checking status...';
  refresh();
  setInterval(refresh, REFRESH_MS);
})();
