/* Dawn Game Analytics — shared fleet module (SINGLE SOURCE, do not fork per game).
 * Standard: ~/workspace/dawn-game-analytics-standard.md (v1)
 * Design: hand-rolled PostHog capture-API client. No autocapture, no session
 * recording, no person profiles, no cookies. Anonymous UUID only.
 * If PH_KEY is empty the module is a silent no-op (games must never break
 * because analytics is unconfigured or blocked).
 *
 * Usage per product (inline this file, then):
 *   DA.init({ game: 'nighthunt', version: 'nighthunt-v6-...' });
 *   DA.track('milestone', { milestone_id: 'first_kill' });
 * The `game` property is the fleet-wide PRODUCT SLUG carrier (historical name,
 * kept so games/apps/sites share one field — do not rename). Apps and sites
 * pass type: DA.init({ game: 'openmusic', type: 'app', version: '...' });
 * type is 'game' (default) | 'app' | 'site', emitted as `product_type`.
 * Settings opt-out toggle must call DA.setOptOut(true/false).
 */
(function () {
  'use strict';

  /* ===== CONFIG — the ONLY lines that change per rollout ===== */
  var PH_KEY = 'phc_Dn2EebGR8eVrLKfQwArtfwxE4cUKQq2NPhwMRph4LqUf'; // PostHog project API key (public client key, phc_...). Empty = inert. Filled 2026-11-30 (Default project 657661, US cloud).
  var PH_HOST = 'https://us.i.posthog.com'; // Confirm region at key pickup: US cloud = us.i.posthog.com, EU cloud = eu.i.posthog.com.
  /* ============================================================ */

  var LS_ANON = 'dawn-anon-id';
  var LS_OFF = 'dawn-analytics-off';
  var LS_LAST = 'dawn-last-visit';

  var state = {
    inited: false,
    enabled: false,
    game: '',
    type: 'game',
    version: '',
    sessionId: '',
    startedAt: 0,
    anonId: '',
    isReturning: false,
    queue: [],
    timer: null
  };

  function lsGet(k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { window.localStorage.setItem(k, v); } catch (e) {} }
  function lsDel(k) { try { window.localStorage.removeItem(k); } catch (e) {} }

  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = (Math.random() * 16) | 0, v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  function optedOut() {
    if (lsGet(LS_OFF) === '1') return true;
    try { if (navigator.doNotTrack === '1' || window.doNotTrack === '1') return true; } catch (e) {}
    return false;
  }

  function platform() {
    var w = window.innerWidth || 0;
    if (w <= 640) return 'mobile';
    if (w <= 1024) return 'tablet';
    return 'desktop';
  }

  function bucket(sec) {
    if (sec < 60) return '<60';
    if (sec < 300) return '60-300';
    if (sec < 900) return '300-900';
    return '>900';
  }

  function baseProps() {
    return {
      game: state.game,
      product_type: state.type,
      game_version: state.version,
      lang: (document.documentElement && document.documentElement.lang) || '',
      session_id: state.sessionId,
      is_returning: state.isReturning,
      platform: platform(),
      $lib: 'dawn-analytics',
      $lib_version: '1.1.0'
    };
  }

  function send(events) {
    if (!events.length) return;
    var payload = JSON.stringify({
      api_key: PH_KEY,
      batch: events.map(function (e) {
        return {
          event: e.event,
          distinct_id: state.anonId,
          properties: e.properties,
          timestamp: e.timestamp
        };
      })
    });
    var url = PH_HOST + '/batch/';
    try {
      if (navigator.sendBeacon) {
        var blob = new Blob([payload], { type: 'application/json' });
        if (navigator.sendBeacon(url, blob)) return;
      }
    } catch (e) {}
    try {
      fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: payload, keepalive: true }).catch(function () {});
    } catch (e) {}
  }

  function flush() {
    if (!state.enabled || !state.queue.length) return;
    var evts = state.queue.slice();
    state.queue.length = 0;
    send(evts);
  }

  function track(event, props) {
    if (!state.inited) return;
    if (optedOut()) { state.enabled = false; return; }
    if (!state.enabled) return;
    var p = baseProps();
    if (props) for (var k in props) if (Object.prototype.hasOwnProperty.call(props, k)) p[k] = props[k];
    state.queue.push({ event: event, properties: p, timestamp: new Date().toISOString() });
    if (state.queue.length >= 10) flush();
  }

  function init(opts) {
    if (state.inited) return;
    state.inited = true;
    opts = opts || {};
    state.game = opts.game || '';
    state.type = opts.type || 'game';
    state.version = opts.version || '';
    if (!PH_KEY) return; // inert until key is configured
    if (optedOut()) return;

    var prev = lsGet(LS_ANON);
    state.isReturning = !!prev;
    state.anonId = prev || uuid();
    if (!prev) lsSet(LS_ANON, state.anonId);

    var last = parseInt(lsGet(LS_LAST) || '0', 10);
    var now = Date.now();
    lsSet(LS_LAST, String(now));

    state.sessionId = uuid();
    state.startedAt = now;
    state.enabled = true;

    track('session_start', {});
    if (state.isReturning && last) {
      var days = Math.floor((now - last) / 86400000);
      track('return_visit', { days_since_last: days });
    }

    state.timer = setInterval(flush, 5000);

    function endSession() {
      if (!state.enabled) return;
      state.enabled = false;
      var dur = Math.round((Date.now() - state.startedAt) / 1000);
      var p = baseProps();
      p.duration_bucket = bucket(dur);
      state.queue.push({ event: 'session_end', properties: p, timestamp: new Date().toISOString() });
      flush();
    }
    window.addEventListener('pagehide', endSession);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') flush();
    });
  }

  function setOptOut(off) {
    if (off) {
      track('analytics_optout', {}); // last event before shutdown, if enabled
      flush();
      state.enabled = false;
      lsSet(LS_OFF, '1');
      lsDel(LS_ANON);
      if (state.timer) clearInterval(state.timer);
    } else {
      lsDel(LS_OFF);
      // Takes effect next session start (init already ran); flag for games to re-init on reload.
    }
  }

  window.DA = {
    init: init,
    track: track,
    setOptOut: setOptOut,
    flush: flush,
    _state: state // exposed for probes/tests only
  };
})();
