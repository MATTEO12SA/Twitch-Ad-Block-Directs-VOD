'use strict';

// Live engine: upstream vaft 68.5.7 with only the documented MATTEO12SA changes, and those changes at work.
// The engine runs end to end, in a browser against a fake Twitch, in live-engine.cjs.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const vm = require('node:vm');
const { legacySource } = require('./helpers.cjs');
// A top-level function of the live engine (4-space indent), as written in the script.
const grab = name => legacySource.match(new RegExp('\\n    function ' + name + '\\([^)]*\\) \\{\\n[\\s\\S]*?\\n    \\}\\n'))?.[0];

// 38.0.0: the live engine is vaft 68.5.7 from ryanbr/TwitchAdSolutions, file vaft/vaft.user.js at commit
// 74f1248f22a61fcbb559882f93cb60ca25b414e8 (git blob c80fb54fb3bedc72d0b2d0cf8ad3e90607fa6744). Its body after
// the metadata block hashes to ba3df7aa9b02f23d9a61c0b013a39541039ba888b34d6ea50e48aeb160763abc; the hash below
// is that same body with these documented changes and nothing else (each changed line carries "MATTEO12SA"):
//   1. 38.0.0: the notice line shows the French text;
//   2. 38.0.1: the buffering monitor reschedules itself through one stored timer, because upstream started an
//      extra polling chain on every tab return (measured on Twitch: 10 ticks per 6 s became 110 after 10 returns);
//   3. 38.0.2: a playlist-processing error rejects the worker request instead of leaving it pending;
//   4. 38.0.2: the page fetch hook no longer assumes a GQL call carries headers;
//   5. 38.0.2: after a reload and on tab return, the engine acts on the player's own video, and its drift
//      correction, auto-resume and separate-ad-video hiding apply to live content only;
//   6. 38.0.2: the ad-completion spoofing (off by default upstream, never executed here) is removed;
//   7. 38.0.3: every console line goes through vaftLog (coloured MATTEO12SA tag, detailed journal off by
//      default, switched with matteo12saDebug()), and eight always-visible lines in French are added;
//   8. 38.0.4: a stream that is no longer polled is forgotten only while another stream is active, so a paused
//      player keeps its ad filtering (approach of Helli24/TwitchAdSolutions v68.11.0);
//   9. 38.0.5: when the script started after Twitch's player worker, the monitor notices the unhooked worker
//      on a live stream and recovers: one player reload, then one page reload at most every 10 minutes per tab
//      (approach of Helli24/TwitchAdSolutions v68.6.0 and v68.9.0);
//  10. 38.0.6: the page is reported visible to Twitch, which lowered a hidden tab to 360p, while the engine reads
//      the real state through isPageHidden(); recovery segments are emptied at break end and never replayed when
//      older than 30 s (approach of Helli24 v68.12.2); the post-break wedge check skips hidden ticks and the
//      position-jump check discounts the elapsed time (approach of xBandaku/TwitchAdSolutions 68.5.47 and 68.5.49);
//      a player left dead after a reload by the script (error screen in any language, or an empty video) gets an
//      'error-recovery' reload that also works on a player that looks paused; right after a reload the single
//      backup probe starts at the head of the order and an ad-laden commit is never pinned (xBandaku 68.5.44,
//      rrro0orrr 68.5.48); page values written into the worker code are JSON strings; worker-crash reloads are
//      limited to two per 5 minutes; the buffer monitor arms its next tick first; two master-playlist guards;
//  11. 38.0.7: live media playlists lose their #EXT-X-DATERANGE lines of CLASS "twitch-maf-ad" (read as an
//      attribute, so with ID first as Twitch writes it), which start the ad that shrinks the stream into a corner
//      (approach of GosuDRM/TTV-AB 28.0.0, Purple Adblock and rrro0orrr/TwitchAdSolutions); a mute or a pause the
//      user made, read from their input on the player (approach of Helli24 v68.9.1), is kept across reloads and
//      respected by the dead-player check; the never-matching "twitch-trigger" signifier is removed;
//  12. 38.0.8: the user's mute is read on the player's own video, including at hard-reload time; the recycled-video
//      restore stamps only that video and leaves it muted when the user muted it; Space and the arrows count as
//      player input only when nothing else has the focus;
//  13. 38.0.9: missed-ad alarm, playlist side: segments that are not live in a live playlist with no known ad marker are
//      sent to the page (message MissedAdAlarm, then a window event) for the alarm's report (approach of Helli24/
//      TwitchAdSolutions); nothing is blocked by it. The version is exposed for that report;
//  14. 38.1.0: backup streams (approach of Helli24/TwitchAdSolutions v68.8.0 to v68.14.0, also in xBandaku 68.5.45):
//      a committed backup playlist is renumbered onto the live numbering, matched by PROGRAM-DATE-TIME, once per
//      backup session and break (AlignBackupSequence); an ad-laden backup session is kept for up to 60 s of ads instead
//      of a new token on every poll, the last resort stays on the active type, and while every type carries ads no
//      early reload and no loading-circle reload is made (KeepBackupSessions); a live media playlist no master
//      registered gets an 'untracked-ads' reload when it carries ads, at most one per 30 s and two per 10 minutes,
//      VOD playlists and the mini player's variants left alone (UntrackedReload). Each can be switched off;
//  15. 38.1.1: stabilisation. The backup offset comes from EXT-X-TWITCH-LIVE-SEQUENCE, the same on every token, when
//      the live segments open both playlists (Purple B-054, B-057, B-060), PROGRAM-DATE-TIME being only the fallback,
//      and that tag is no longer shifted; nested frames are found with window.self !== window.top; the engine version
//      is 9999 and any vaft already active makes it stand down (ryanbr 68.5.14 uses 100); a worker answer with status
//      101/204/205/304 gets no body (ryanbr 68.5.13); the GQL timeout also covers the body and a body that is not JSON
//      goes out as it is (xBandaku 68.5.8, 68.5.42); the worker-script cache keeps one entry; the player's video is
//      looked for in the player box first (ryanbr 68.5.12); hasHadData is reset on a channel change; on "Auto" the
//      quality playing is no longer saved as the viewer's choice before a reload (it became a fixed 720p60 after an
//      ad); the copy of the player settings kept for reloads forgets a removed key; two error lines in French. Upstream code that never ran with this script's settings is removed: the CSAI
//      fast path, the sticky CSAI path and its escape hatch (LastBreakUsedEscapeHatch is now LastBreakAllSourceAdLaden),
//      the fallback player type, BackupSwapFirst, SoftReloadNoStrip and the 'post-ad' reload kind, SkipPlayerReloadOnHevc,
//      AlwaysReloadPlayerOnAd, PlayerBufferingFix, PlayerBufferingDoPlayerReload, the preroll buffering check,
//      IsAdStrippingEnabled, AllSegmentsAreAdSegments, the CSAI request counters and their XHR hook,
//      window.reloadTwitchPlayer and window.allSegmentsAreAdSegments, with comments and log lines that named them.
test('live engine is upstream vaft 68.5.7 with only the documented changes', () => {
    const body = legacySource.slice(legacySource.indexOf('// ==/UserScript==') + '// ==/UserScript=='.length).trim();
    assert.equal(crypto.createHash('sha256').update(body).digest('hex'),
        '12965bce8195711c838dd290d3519ec550f8f75b03744739729ab944faab91ff');
    // No direct console call is left in the engine: everything is tagged.
    assert.doesNotMatch(body, /console\.(log|error|warn|info|debug)\(/);
    assert.ok(body.includes('${vaftLog.toString()}'));
    assert.equal(body.split('return processAfter(response);').length, 3);
    assert.doesNotMatch(body, /^\s*processAfter\(response\);/m);
    assert.ok(body.includes("if (url.includes('gql') && init && init.headers) {"));
    assert.ok(body.includes('if (adHost && vid !== primaryVideo && playerBufferState.isLive) {'));
    assert.doesNotMatch(body, /videos\[0\]/);
    assert.doesNotMatch(body, /notifyAdComplete|DisableAdSpoofing|SpoofedAdIds|ClientSideAdEventHandling/);
    assert.equal(body.split("adBlockDiv.P.textContent = 'Pub bloquée';").length, 2);
    assert.equal(body.split('adBlockDiv.P.textContent = ').length, 2);
    // Exactly one place schedules the monitor, and it cancels the pending tick first.
    assert.equal(body.split('setTimeout(monitorPlayerBuffering, nextDelay)').length, 2);
    assert.ok(body.includes('clearTimeout(monitorPlayerBuffering.timer);\n' +
        '        monitorPlayerBuffering.timer = setTimeout(monitorPlayerBuffering, nextDelay);'));
    // 38.1.1: the upstream code that never ran here is gone, settings, worker copies and page hooks included (its
    // names stay only in the comments that say so).
    const code = body.replace(/^\s*\/\/.*\n/gm, '').replace(/\/\/ MATTEO12SA.*$/gm, '');
    assert.doesNotMatch(code, /BackupSwapFirst|SoftReloadNoStrip|SkipPlayerReloadOnHevc|AlwaysReloadPlayerOnAd|PlayerBufferingFix\b|PlayerBufferingDoPlayerReload|PlayerBufferingPrerollCheck|IsAdStrippingEnabled|AllSegmentsAreAdSegments|allSegmentsAreAdSegments|csaiRequestCounts|realXHROpen|reloadTwitchPlayer|FallbackPlayerType|fallbackM3u8|CsaiOnlyThisBreak|EscapeHatchFired|'post-ad'/);
    assert.equal(body.split('XMLHttpRequest.prototype.open').length, 1, 'the engine no longer hooks XHR');
    // 38.1.1: fixes, each at its place.
    assert.ok(body.includes('try { _isNested = window.self !== window.top; } catch (_e) { _isNested = true; }'));
    assert.ok(body.includes('const ourTwitchAdSolutionsVersion = 9999;'));
    assert.ok(body.includes("if (typeof window.twitchAdSolutionsVersion !== 'undefined') {// MATTEO12SA 38.1.1: any vaft, see above"));
    assert.ok(body.includes('const nullBodyStatus = [101, 204, 205, 304].includes(responseData.status);'));
    assert.ok(body.includes('new Response(nullBodyStatus ? null : responseData.body, {'));
    assert.ok(body.includes('try { newBody = JSON.parse(init.body); } catch {}'));
    assert.equal(body.split('playerBufferState.hasHadData = false;').length - 1, 1);
    assert.ok(body.includes('for (const scope of playerRootDiv ? [playerRootDiv, document] : [document]) {'));
    assert.ok(body.includes('const responseBody = await response.text();\n            clearTimeout(timeoutId);'));
    assert.ok(body.includes('getWasmWorkerJs.cache = { url: twitchBlobUrl, text: text };'));
    assert.ok(body.includes('try { autoQuality = player.isAutoQualityMode?.() === true || player.core?.state?.autoQualityMode === true; } catch {}\n' +
        '                if (!autoQuality && player?.core?.state?.quality?.group) {'));
    assert.doesNotMatch(body, /setAutoQualityMode/);
    assert.ok(body.includes("localStorage.removeItem = maskAsNative(function(key) {\n                if (cachedValues.has(key)) {\n                    cachedValues.set(key, null);"));
});

test('engine logger: tag on every line, detailed journal hidden until it is switched on', () => {
    const fnSource = legacySource.match(/\n    function vaftLog\(text, level\) \{\n[\s\S]*?\n    \}\n/)?.[0];
    assert.ok(fnSource, 'vaftLog must be a plain function declaration');
    const make = stored => {
        const out = [];
        const context = vm.createContext({
            console: { log: (...a) => out.push(['log', ...a]), error: (...a) => out.push(['error', ...a]) },
            localStorage: { getItem: () => stored }
        });
        vm.runInContext(fnSource, context);
        return { out, log: (...a) => vm.runInContext('vaftLog', context)(...a), ctx: context };
    };
    const quiet = make(null);
    quiet.log('[AD DEBUG] detail line');
    quiet.log('[AD DEBUG] Pub bloquée', 'ok');
    quiet.log('Attention', 'warn');
    quiet.log('Cassé', 'error');
    assert.deepEqual(quiet.out.map(l => [l[0], l[1], l[3], l[4]]), [
        ['log', '%cMATTEO12SA%c %s', 'color:#22a06b', 'Pub bloquée'],
        ['log', '%cMATTEO12SA%c %s', 'color:#d97706', 'Attention'],
        ['error', '%cMATTEO12SA%c %s', '', 'Cassé']
    ]);
    assert.ok(quiet.out.every(l => l[2].startsWith('background:#9146FF')));
    // The text is passed as a %s value, so a "%" inside it is never read as a format.
    const detailed = make('1');
    detailed.log('[AD DEBUG] 100%c done', { extra: true });
    assert.deepEqual(detailed.out[0].slice(1), ['%cMATTEO12SA%c %s', detailed.out[0][2], 'color:#888', '100%c done', { extra: true }]);
    // In the worker there is no localStorage: the journal stays off instead of throwing.
    const worker = vm.createContext({ console: { log() { throw new Error('should stay silent'); } } });
    vm.runInContext(fnSource, worker);
    vm.runInContext("vaftLog('detail')", worker);
});

// 38.0.4: a stream must stay registered while its player is paused, or its ads pass unfiltered on resume.
test('stream pruning keeps a paused stream and drops one the viewer left', () => {
    const fnSource = legacySource.match(/\n    function pruneStreamInfos\(\) \{\n[\s\S]*?\n    \}\n/)?.[0];
    assert.ok(fnSource, 'pruneStreamInfos must be a plain function declaration');
    const minutes = n => Date.now() - n * 60 * 1000;
    const prune = streams => {
        const byUrl = Object.create(null);
        for (const name in streams) for (const url in streams[name].Urls || {}) byUrl[url] = streams[name];
        const context = vm.createContext({ StreamInfos: streams, StreamInfosByUrl: byUrl, StreamInfoMaxAgeMs: 30 * 60 * 1000 });
        vm.runInContext(fnSource + '\npruneStreamInfos();', context);
        return { names: Object.keys(streams), urls: Object.keys(byUrl) };
    };
    const stream = (seenMinutesAgo, url) => ({ LastSeenAt: minutes(seenMinutesAgo), Urls: { [url]: {} } });

    // Paused for three hours, nothing else polled in this worker: the stream and its playlist URLs stay known.
    assert.deepEqual(prune({ paused: stream(180, 'paused.m3u8') }), { names: ['paused'], urls: ['paused.m3u8'] });
    // The viewer moved to another channel, which is being polled: the old stream is dropped.
    assert.deepEqual(prune({ left: stream(45, 'left.m3u8'), current: stream(0, 'current.m3u8') }),
        { names: ['current'], urls: ['current.m3u8'] });
    // Two recent streams are both kept, and a malformed entry is always removed.
    assert.deepEqual(prune({ a: stream(5, 'a.m3u8'), b: stream(29, 'b.m3u8'), broken: { Urls: { 'x.m3u8': {} } } }).names, ['a', 'b']);
});

// 38.0.5: recovery when the script started after Twitch's player worker.
test('late start: an unhooked live worker gets one player reload, then one guarded page reload', () => {
    const block = legacySource.match(/\n    const unhookedWorkerState = [\s\S]*?\n    \/\/ Poll the player state/)?.[0];
    assert.ok(block, 'late-start recovery block not found');
    const make = () => {
        const events = [];
        const stores = { local: {}, session: {} };
        const storage = bag => ({ getItem: k => (k in bag ? bag[k] : null), setItem: (k, v) => { bag[k] = String(v); } });
        const state = { now: 1000000, hidden: false };
        const context = vm.createContext({
            hookedTwitchWorkers: new WeakSet(), playerBufferState: { userPauseIntent: false },
            document: { pictureInPictureElement: null }, isPageHidden: () => state.hidden,
            localStorage: storage(stores.local), sessionStorage: storage(stores.session),
            location: { reload: () => events.push('page-reload') },
            vaftLog: (text, level) => { if (level) events.push(level + ': ' + text); },
            doTwitchPlayerTask: (...args) => events.push('player-reload ' + args.join(',')),
            Date: { now: () => state.now }, parseInt, Math, String
        });
        vm.runInContext(block.replace(/\n    \/\/ Poll the player state$/, ''), context);
        const video = { isConnected: true, readyState: 4, paused: false, ended: false };
        const player = worker => ({ core: { worker }, getHTMLVideoElement: () => video });
        const check = (worker, isLive = true) => context.checkUnhookedPlayerWorker(player(worker), isLive);
        return { events, state, context, stores, video, check };
    };
    const worker = () => ({ postMessage() {} });

    // A worker created through the hook never triggers anything.
    const fine = make(); const hooked = worker(); fine.context.hookedTwitchWorkers.add(hooked);
    fine.check(hooked); fine.state.now += 60000; fine.check(hooked);
    assert.deepEqual(fine.events, []);

    // An unhooked worker: nothing for 5 s, then the player reload, then the page reload, then silence.
    const late = make(); const stranger = worker();
    late.check(stranger); late.state.now += 4000; late.check(stranger);
    assert.deepEqual(late.events, []);
    late.state.now += 1500; late.check(stranger);
    assert.equal(late.events.length, 2);
    assert.match(late.events[0], /^warn: Le script a démarré après le lecteur/);
    assert.equal(late.events[1], 'player-reload false,true,worker-recovery');
    late.state.now += 6000; late.check(stranger);
    assert.match(late.events[2], /^warn: .*rechargement de la page$/);
    assert.equal(late.events[3], 'page-reload');
    late.state.now += 60000; late.check(stranger); late.check(stranger);
    assert.equal(late.events.length, 4);

    // The page reload is refused when this tab was reloaded less than 10 minutes ago, and says so once.
    const guarded = make(); const w2 = worker();
    guarded.stores.session.matteo12sa_unhookedPageReloadAt = String(guarded.state.now - 60000);
    guarded.check(w2); guarded.state.now += 6000; guarded.check(w2); guarded.state.now += 6000; guarded.check(w2); guarded.check(w2);
    assert.equal(guarded.events.filter(e => e === 'page-reload').length, 0);
    assert.equal(guarded.events.filter(e => /Recharge la page pour l'activer/.test(e)).length, 1);

    // Never on a VOD, on a paused video, or in a hidden tab.
    for (const tweak of [t => ({ isLive: false }), t => { t.video.paused = true; return {}; }, t => { t.state.hidden = true; return {}; }]) {
        const quiet = make(); const w3 = worker(); const opts = tweak(quiet);
        const isLive = opts.isLive !== false;
        quiet.check(w3, isLive); quiet.state.now += 20000; quiet.check(w3, isLive); quiet.state.now += 20000; quiet.check(w3, isLive);
        assert.deepEqual(quiet.events, []);
    }
});

// 38.0.6: Twitch lowers a hidden tab to 360p; the page is reported visible to it, the engine still sees the truth.
test('background quality: Twitch sees a visible page, the engine sees the real state', () => {
    const block = legacySource.match(/\n    const realDocumentHidden = [\s\S]*?\n    let isActivelyStrippingAds = false;/)?.[0];
    assert.ok(block, 'visibility block not found');
    const make = optOut => {
        const state = { hidden: true };
        class Document {}
        Object.defineProperty(Document.prototype, 'hidden', { configurable: true, get() { return state.hidden; } });
        Object.defineProperty(Document.prototype, 'visibilityState', { configurable: true, get() { return state.hidden ? 'hidden' : 'visible'; } });
        const document = new Document();
        const logs = [];
        const context = vm.createContext({
            Document, document, Object,
            localStorage: { getItem: k => (optOut && k === 'matteo12sa_backgroundQuality' ? 'false' : null) },
            vaftLog: t => logs.push(t)
        });
        vm.runInContext(block.replace(/\n    let isActivelyStrippingAds = false;$/, '') + '\nkeepPageVisibleForTwitch();', context);
        return { state, document, logs, isPageHidden: () => vm.runInContext('isPageHidden()', context) };
    };
    const on = make(false);
    assert.equal(on.document.hidden, false);
    assert.equal(on.document.visibilityState, 'visible');
    assert.equal(on.document.webkitHidden, false);
    assert.equal(on.isPageHidden(), true);
    on.state.hidden = false;
    assert.equal(on.isPageHidden(), false);
    // Opt-out: Twitch keeps seeing the real state.
    const off = make(true);
    assert.equal(off.document.hidden, true);
    assert.equal(off.document.visibilityState, 'hidden');
    assert.equal(off.isPageHidden(), true);
    assert.equal(off.logs.length, 1);
    // No event is swallowed: the old capture-phase blocker must not come back.
    assert.doesNotMatch(legacySource, /stopImmediatePropagation/);
    // Every visibility read of the engine goes through isPageHidden().
    const engineCode = legacySource.replace(block, '').replace(/\/\/.*$/gm, '');
    assert.doesNotMatch(engineCode, /document\.hidden/);
    assert.equal(legacySource.split('keepPageVisibleForTwitch();// MATTEO12SA').length, 2);
});

// 38.0.6: recovery segments from an earlier break must never be replayed.
test('recovery segments: fresh ones are replayed, old ones and an earlier break are not', () => {
    const pieces = ['declareOptions', 'hasAdTags', 'stripAdSegments'].map(grab);
    assert.ok(pieces.every(Boolean), 'engine functions not found');
    const clock = { now: 1000000 };
    const logs = [];
    const context = vm.createContext({ Date: { now: () => clock.now }, Map, Set, Math, parseInt, isNaN, Infinity, vaftLog: t => logs.push(t) });
    vm.runInContext(pieces.join('\n') + '\ndeclareOptions(globalThis);', context);
    const strip = (text, info) => vm.runInContext('stripAdSegments', context)(text, false, info);
    const live = n => '#EXTINF:2.000,live\nhttps://cdn.example/live-' + n + '.ts';
    const ad = n => '#EXTINF:2.000,\nhttps://cdn.example/ad-' + n + '.ts';
    const playlist = (seq, ...segments) => ['#EXTM3U', '#EXT-X-MEDIA-SEQUENCE:' + seq, '#EXT-X-DATERANGE:ID="x",CLASS="twitch-stitched-ad"', ...segments].join('\n');
    const info = () => ({ NumStrippedAdSegments: 0, RecoverySegments: [], RecoveryStartSeq: undefined, RecoverySegmentsAt: 0,
        LastCleanNativeM3U8: null, LastCleanNativePlaylistAt: 0, LastPlayerReload: 0, HasLoggedAdAttributes: true, HasLoggedUnknownSignifiers: true });

    // A poll with live segments fills the cache; an all-ad poll 10 s later replays them.
    const fresh = info();
    strip(playlist(100, live(1), live(2), live(3), ad(1)), fresh);
    assert.equal(fresh.RecoverySegments.length, 3);
    clock.now += 10000;
    const replayed = strip(playlist(104, ad(2), ad(3)), fresh);
    assert.match(replayed, /live-3\.ts/);
    assert.match(replayed, /#EXT-X-MEDIA-SEQUENCE:100/);

    // The same cache 31 s old is dropped instead of replayed.
    const stale = info();
    strip(playlist(100, live(1), live(2), live(3), ad(1)), stale);
    clock.now += 31000;
    const notReplayed = strip(playlist(115, ad(4), ad(5)), stale);
    assert.doesNotMatch(notReplayed, /live-\d\.ts/);
    assert.match(notReplayed, /#EXT-X-MEDIA-SEQUENCE:115/);
    assert.equal(stale.RecoverySegments.length, 0);
    assert.ok(logs.some(t => /Recovery segments are 31s old/.test(t)));

    // Break end empties the cache, so the next break starts without the previous break's segments.
    const breakEnd = legacySource.match(/streamInfo\.IsShowingAd = false;\n[\s\S]*?\/\/ No segments were stripped/)?.[0] || '';
    assert.match(breakEnd, /streamInfo\.RecoverySegments = \[\];/);
    assert.match(breakEnd, /streamInfo\.RecoveryStartSeq = undefined;/);
    assert.match(breakEnd, /streamInfo\.RecoverySegmentsAt = 0;/);
});

// 38.0.6: background tabs must not trigger the wedge recovery or the drift catch-up.
test('hidden tab: no wedge recovery, no false position jump', () => {
    const wedge = legacySource.match(/\/\/ Post-break video-wedge recovery[\s\S]*?\/\/ Loading-circle health check/)?.[0] || '';
    assert.match(wedge, /const wedgeTabHidden = isPageHidden\(\) && !document\.pictureInPictureElement;\n\s*if \(wedgeTabHidden\) \{\n\s*playerBufferState\.wedgeLastTime = -1;\n\s*playerBufferState\.wedgeLastFrames = -1;\n\s*playerBufferState\.wedgeEvidence = 0;\n\s*playerBufferState\.wedgeHealthy = 0;\n\s*\}/);
    assert.match(wedge, /content\?\.type === 'live' && !wedgeTabHidden\) \{/);
    // The skip comes before any evaluation, so the watch window is not used up while hidden.
    assert.ok(wedge.indexOf('isPageHidden()') < wedge.indexOf('wedgeEvalsRemaining--'));
    assert.doesNotMatch(wedge, /else try/);
    assert.match(legacySource, /const positionGain = position - playerBufferState\.position - \(playerBufferState\.positionSampledAt \? \(Date\.now\(\) - playerBufferState\.positionSampledAt\) \/ 1000 : 0\);/);
    assert.match(legacySource, /playerBufferState\.position > 0 && positionGain > 5 &&/);
    assert.match(legacySource, /playerBufferState\.positionSampledAt = Date\.now\(\);\/\/ MATTEO12SA\n\s*playerBufferState\.position = position;/);
});

// 38.0.6: a player left dead after a reload by the script is replaced, in any interface language.
test('dead player: error screen or empty video after our reload gets an error-recovery reload, with limits', () => {
    const block = legacySource.match(/\n    const PlayerErrorCodePattern = [\s\S]*?\n    \/\/ MATTEO12SA: late-start recovery/)?.[0];
    assert.ok(block, 'dead-player block not found');
    const make = () => {
        const clock = { now: 1000000 };
        const events = [];
        const page = { gateText: null, path: '/somechannel', hidden: false, reported: true };
        const playerBufferState = { lastReloadAt: 0, lastReloadPath: null, inAdBreak: false };
        const context = vm.createContext({
            Date: { now: () => clock.now }, Infinity,
            document: {
                pictureInPictureElement: null,
                querySelector: sel => (sel === '[data-a-target="player-overlay-content-gate"]' && page.gateText !== null ? { textContent: page.gateText } : null)
            },
            location: { get pathname() { return page.path; } },
            playerBufferState,
            isPageHidden: () => page.hidden,
            get pageReportedVisible() { return page.reported; },
            vaftLog: (text, level) => { if (level) events.push(level + ': ' + text); },
            doTwitchPlayerTask: (...args) => events.push('reload ' + args.join(','))
        });
        vm.runInContext(block.replace(/\n    \/\/ MATTEO12SA: late-start recovery$/, ''), context);
        const video = { isConnected: true, ended: false, readyState: 4, buffered: { length: 1 } };
        const check = (isLive = true) => context.checkDeadPlayer({ getHTMLVideoElement: () => video }, isLive);
        const ourReload = () => { playerBufferState.lastReloadAt = clock.now; playerBufferState.lastReloadPath = page.path; };
        const reloads = () => events.filter(e => e.startsWith('reload '));
        return { clock, events, page, playerBufferState, video, check, ourReload, reloads };
    };

    // French screen seen on Twitch on 28 Nov 2026, and the English one: replaced after 2 s, not before.
    for (const text of ['Une erreur réseau est survenue. Veuillez réessayer. (Erreur 2000)Cliquez ici pour recharger le lecteur',
        'This video is either unavailable or not supported in this browser. (Error #4000)']) {
        const t = make(); t.ourReload(); t.clock.now += 1000; t.page.gateText = text;
        t.check(); t.clock.now += 1500; t.check();
        assert.deepEqual(t.reloads(), []);
        t.clock.now += 600; t.check();
        assert.deepEqual(t.reloads(), ['reload false,true,error-recovery']);
        assert.ok(t.events.some(e => /^warn: Le lecteur est bloqué \(erreur [24]000\)/.test(e)));
    }

    // Other overlays (subscriber-only gate), a VOD, or an error unrelated to the script: nothing.
    const gate = make(); gate.ourReload(); gate.page.gateText = 'Cette vidéo est réservée aux abonnés. Abonnez-vous pour la regarder.';
    gate.check(); gate.clock.now += 5000; gate.check();
    const vod = make(); vod.ourReload(); vod.page.gateText = '(Erreur 2000)'; vod.check(false); vod.clock.now += 5000; vod.check(false);
    const unrelated = make(); unrelated.page.gateText = '(Erreur 2000)'; unrelated.check(); unrelated.clock.now += 5000; unrelated.check();
    const otherPage = make(); otherPage.ourReload(); otherPage.page.path = '/otherchannel'; otherPage.page.gateText = '(Erreur 2000)';
    otherPage.check(); otherPage.clock.now += 5000; otherPage.check();
    for (const t of [gate, vod, unrelated, otherPage]) assert.deepEqual(t.reloads(), []);
    // During an ad break the error screen is acted on even without a reload of ours.
    const inBreak = make(); inBreak.playerBufferState.inAdBreak = true; inBreak.page.gateText = '(Error #4000)';
    inBreak.check(); inBreak.clock.now += 2100; inBreak.check();
    assert.equal(inBreak.reloads().length, 1);

    // Empty video after our reload: only once it has been empty 8 s and the reload is 15 s old.
    const empty = make(); empty.ourReload(); empty.video.readyState = 0; empty.video.buffered = { length: 0 };
    for (let s = 0; s < 14; s++) { empty.clock.now += 1000; empty.check(); }
    assert.deepEqual(empty.reloads(), []);
    empty.clock.now += 1500; empty.check();
    assert.deepEqual(empty.reloads(), ['reload false,true,error-recovery']);
    // A loading video (data on the way) is not dead, and nor is an idle player in a hidden tab when Twitch sees it hidden.
    // A video the user paused (pause right after their input) can hold no data either: never reloaded.
    const paused = make(); paused.ourReload(); paused.video.readyState = 0; paused.video.buffered = { length: 0 }; paused.playerBufferState.userPausedByInput = true;
    for (let s = 0; s < 30; s++) { paused.clock.now += 1000; paused.check(); }
    assert.deepEqual(paused.reloads(), []);
    // The error screen is acted on even then: the player is dead, not paused.
    paused.page.gateText = '(Erreur 2000)'; paused.check(); paused.clock.now += 2100; paused.check();
    assert.equal(paused.reloads().length, 1);
    const loading = make(); loading.ourReload(); loading.video.readyState = 1; loading.video.buffered = { length: 0 };
    const idle = make(); idle.ourReload(); idle.video.readyState = 0; idle.video.buffered = { length: 0 }; idle.page.hidden = true; idle.page.reported = false;
    for (const t of [loading, idle]) { for (let s = 0; s < 30; s++) { t.clock.now += 1000; t.check(); } assert.deepEqual(t.reloads(), []); }

    // Limits: 15 s between attempts, two per 10 minutes, then one line, then a new allowance after 10 minutes.
    const stuck = make(); stuck.page.gateText = '(Erreur 2000)';
    const tick = seconds => { for (let s = 0; s < seconds; s++) { stuck.clock.now += 1000; stuck.ourReload(); stuck.check(); } };
    stuck.ourReload(); tick(60);
    assert.equal(stuck.reloads().length, 2);
    assert.equal(stuck.events.filter(e => /recharge la page \(F5\)/.test(e)).length, 1);
    stuck.clock.now += 10 * 60 * 1000; tick(5);
    assert.equal(stuck.reloads().length, 3);
});

// 38.0.6: smaller fixes found by comparing with xBandaku, rrro0orrr and Helli24.
test('reload handling: error-recovery replaces a paused player, post-reload backup probe, crash and monitor limits', () => {
    // A player stopped by an error looks paused: only 'error-recovery' goes past that check.
    assert.ok(legacySource.includes("if (wasPaused && !(isReload && reloadKind === 'error-recovery')) {"));
    // Recovery reloads (38.1.0: 'untracked-ads' too) skip the "player is healthy" check and get a new instance and token.
    assert.ok(legacySource.includes("const isRecoveryReload = reloadKind === 'worker-recovery' || reloadKind === 'error-recovery' || reloadKind === 'untracked-ads';"));
    assert.ok(legacySource.includes('if (isReload && !isRecoveryReload) {'));
    assert.match(legacySource, /const hardReload = \(reloadKind === 'early' \|\| isRecoveryReload\) && !iosSoftReload;/);
    assert.match(legacySource, /const refreshToken = reloadKind === 'early' \|\| isRecoveryReload;/);
    assert.match(legacySource, /playerBufferState\.lastReloadAt = Date\.now\(\);\n\s*playerBufferState\.lastReloadPath = location\.pathname;/);
    assert.equal(legacySource.split('checkDeadPlayer(playerAndState.player,').length, 2);

    // Right after a reload, the single probe starts at the head of the order, never at a fixed index.
    assert.doesNotMatch(legacySource, /PlayerReloadMinimalRequestsPlayerIndex\s*=|startIndex = PlayerReloadMinimalRequestsPlayerIndex/);
    assert.match(legacySource, /const startIndex = 0;/);
    assert.match(legacySource, /if \(isDoingMinimalRequests && streamInfo\.ActiveBackupPlayerType\) \{/);
    // A backup committed with ads is never pinned and does not reset the fast-autoplay state. live-engine.cjs shows
    // the ad segments are blanked when every backup has ads (38.0.5 fails it), but not what the next break tries
    // first, hence these lines.
    assert.match(legacySource, /const committedHasAds = hasAdTags\(backupM3u8\);/);
    assert.match(legacySource, /if \(!committedHasAds && \(\(PinBackupPlayerType && backupPlayerType !== 'autoplay'\) \|\| sourceQualityTypes\.includes\(backupPlayerType\)\)\) \{/);
    assert.match(legacySource, /else if \(FastAutoplayFirstTry && backupPlayerType !== 'autoplay' && !committedHasAds\) \{/);

    // Worker crashes: at most two reloads per 5 minutes across workers.
    assert.match(legacySource, /if \(workerCrashReloads\.length >= 2\) \{/);
    assert.match(legacySource, /workerCrashReloads\.push\(crashNow\);/);
    // The buffer monitor arms a fallback tick before doing anything that could throw.
    assert.match(legacySource, /function monitorPlayerBuffering\(\) \{\n(\s*\/\/.*\n)+\s*clearTimeout\(monitorPlayerBuffering\.timer\);\n\s*monitorPlayerBuffering\.timer = setTimeout\(monitorPlayerBuffering, PlayerBufferingDelay \* 3\);/);
    // Master playlist: no fetch of undefined, no split of a missing RESOLUTION.
    assert.match(legacySource, /cachedVariantUrl && \(await realFetch\(cachedVariantUrl\)\)\.status !== 200/);
    assert.match(legacySource, /\(lineFamily === 'hevc' \|\| lineFamily === 'av1'\) && typeof resSettings\['RESOLUTION'\] === 'string'/);
});

// 38.0.6: values pasted into the worker code are escaped, so a quote or a line break cannot break it.
test('worker code: page values are written as JSON strings', () => {
    const lines = legacySource.match(/\n\s*ForceAccessTokenPlayerType = \$\{[\s\S]*?ClientSession = \$\{[^\n]*\n/)?.[0];
    assert.ok(lines, 'worker assignments not found');
    assert.doesNotMatch(lines, /'\$\{ForceAccessTokenPlayerType\}'|"'" \+ /);
    const render = values => vm.runInContext('`' + lines + '`', vm.createContext({ JSON, ...values }));
    const tricky = "it's \"quoted\"\\ and\nbroken ";
    const code = render({ ForceAccessTokenPlayerType: tricky, GQLDeviceID: tricky, AuthorizationHeader: 'OAuth ' + tricky,
        ClientIntegrityHeader: tricky, ClientVersion: tricky, ClientSession: tricky });
    const out = vm.createContext({});
    vm.runInContext(code, out);
    assert.equal(out.ForceAccessTokenPlayerType, tricky);
    assert.equal(out.AuthorizationHeader, 'OAuth ' + tricky);
    // Missing values keep their old meaning: null, and undefined for the authorization.
    const empty = vm.createContext({});
    vm.runInContext(render({ ForceAccessTokenPlayerType: 'popout', GQLDeviceID: null, AuthorizationHeader: undefined,
        ClientIntegrityHeader: null, ClientVersion: null, ClientSession: null }), empty);
    assert.equal(empty.ForceAccessTokenPlayerType, 'popout');
    assert.equal(empty.GQLDeviceID, null);
    assert.equal(empty.AuthorizationHeader, undefined);
});

// 38.0.7: the marker that starts the "stream shrinks into a corner" ad is removed from live playlists.
test('client-side ad slots: twitch-maf-ad lines are removed, everything else is kept', () => {
    const pieces = ['parseAttributes', 'removeClientAdSlotMarkers'].map(grab);
    assert.ok(pieces.every(Boolean), 'functions not found');
    const make = enabled => {
        const logs = [];
        const context = vm.createContext({ RemoveClientAdSlotMarkers: enabled, Number, String, Set, Math, JSON, Object,
            vaftLog: (text, level) => logs.push((level || 'debug') + ': ' + text) });
        vm.runInContext(pieces.join('\n'), context);
        return { logs, run: (text, info) => vm.runInContext('removeClientAdSlotMarkers', context)(text, info) };
    };
    // Shape of the real line (ID first, X-TTV-MAF-AD-* attributes), values made up.
    const maf = (id, cls = 'twitch-maf-ad') => '#EXT-X-DATERANGE:ID="' + id + '",CLASS="' + cls + '",START-DATE="2026-11-29T12:00:00.000Z",PLANNED-DURATION=60.000,END-ON-NEXT=YES,X-TTV-MAF-AD-PRIMARY-POD="6",X-TTV-MAF-AD-DECISION="QUJD=="';
    const playlist = eol => ['#EXTM3U', '#EXT-X-MEDIA-SEQUENCE:100',
        '#EXT-X-DATERANGE:ID="source-1",CLASS="twitch-stream-source",START-DATE="2026-11-29T11:00:00.000Z",END-ON-NEXT=YES,X-TV-TWITCH-STREAM-SOURCE="live"',
        maf('maf-ad-1'), '#EXT-X-DATERANGE:CLASS="twitch-maf-ad",ID="maf-ad-reordered",START-DATE="2026-11-29T12:00:01.000Z"',
        maf('maf-ad-like', 'twitch-maf-ad-preview'),
        '#EXTINF:2.000,live', 'https://cdn.example/seg-100.ts', '#EXTINF:2.000,live', 'https://cdn.example/seg-101.ts', maf('maf-ad-2')].join(eol);

    for (const eol of ['\n', '\r\n']) {
        const t = make(true);
        const info = { ChannelName: 'somechannel', RemovedClientAdSlots: new Set() };
        const out = t.run(playlist(eol), info);
        assert.doesNotMatch(out, /CLASS="twitch-maf-ad"/);
        assert.match(out, /twitch-maf-ad-preview/, 'a lookalike class is kept');
        assert.match(out, /twitch-stream-source/);
        assert.equal(out.split(eol).filter(l => l.startsWith('#EXTINF')).length, 2, 'segments untouched');
        assert.ok(out.endsWith('seg-101.ts' + eol) || out.endsWith('seg-101.ts'), 'last line removed cleanly');
        assert.doesNotMatch(out, new RegExp(eol === '\n' ? '\\n\\n' : '\\r\\n\\r\\n'), 'no blank line left behind');
        // One console line per slot, also when the same playlist comes back on the next poll.
        t.run(playlist(eol), info);
        assert.equal(t.logs.filter(l => l.startsWith('ok: Pub en incrustation empêchée sur somechannel')).length, 3);
        assert.ok(t.logs.some(l => /maf-ad-1, planned 60s/.test(l)));
    }
    // A value parseAttributes cannot read (invalid JSON escape) must not throw: the marker still goes, the rest stays.
    const broken = ['#EXTM3U', '#EXT-X-DATERANGE:ID="odd",CLASS="twitch-stream-source",X-ODD="a\\qb"',
        '#EXT-X-DATERANGE:ID="maf-ad-odd",CLASS="twitch-maf-ad",X-TTV-MAF-AD-ODD="c\\qd"', '#EXTINF:2.000,live', 'https://cdn.example/x.ts'].join('\n');
    const repaired = make(true).run(broken, { ChannelName: 'x', RemovedClientAdSlots: new Set() });
    assert.doesNotMatch(repaired, /maf-ad-odd/);
    assert.match(repaired, /CLASS="twitch-stream-source"/);
    // The marker is no longer an ad-break signifier (it never matched, ID comes first), and the logger knows it.
    assert.doesNotMatch(legacySource, /scope\.AdSignifiers = \[[^\]]*(twitch-maf-ad|EXT-X-DATERANGE)/);
    assert.match(legacySource, /scope\.KnownNonAdSignifiers = \[[^\]]*'twitch-maf-ad', 'twitch-trigger'\]/);
    // Opt-out, or a playlist without the marker: returned as is.
    const off = make(false);
    assert.equal(off.run(playlist('\n'), { ChannelName: 'x', RemovedClientAdSlots: new Set() }), playlist('\n'));
    const plain = '#EXTM3U\n#EXTINF:2.000,live\nhttps://cdn.example/a.ts';
    assert.equal(make(true).run(plain, { ChannelName: 'x', RemovedClientAdSlots: new Set() }), plain);
    // An untracked playlist (no stream info) is returned as is. Its wiring into the real worker is checked in
    // live-engine.cjs; only the opt-out switch is read here.
    assert.equal(make(true).run(playlist('\n'), undefined), playlist('\n'));
    assert.ok(legacySource.includes("localStorage.getItem('matteo12sa_blockShrinkAds') === 'false'"));
});

// 38.0.7: a mute or a pause the user made is theirs; Twitch's own changes and the script's pre-mute are not.
test('user input: a mute set by the user survives the next reload, a Twitch mute does not count', () => {
    const block = grab('trackUserInput');
    const ownVideo = grab('getOwnPlayerVideo');
    assert.ok(block && ownVideo, 'trackUserInput or getOwnPlayerVideo not found');
    const clock = { now: 1000000 };
    const handlers = {};
    class HTMLVideoElement {}
    const video = new HTMLVideoElement();
    video.muted = false;
    const playerBufferState = { lastUserInputAt: 0, lastOwnVolumeChangeAt: 0, userMuteIntent: false };
    const body = { tagName: 'BODY', closest: () => null };
    const context = vm.createContext({
        Date: { now: () => clock.now }, HTMLVideoElement, playerBufferState,
        document: { body, documentElement: { tagName: 'HTML', closest: () => null }, addEventListener: (type, fn) => { handlers[type] = fn; } },
        getPlayerVideoElement: () => video, vaftLog: () => {}, UserInputWindowMs: 1500, playerForMonitoringBuffering: null
    });
    vm.runInContext(ownVideo + block + '\ntrackUserInput();', context);
    const inPlayer = { closest: () => ({}) };
    const outside = { closest: () => null };
    const chat = { tagName: 'TEXTAREA', closest: () => null };
    const button = { tagName: 'BUTTON', closest: () => null };
    const mute = value => { video.muted = value; handlers.volumechange({ target: video }); };

    // Twitch mutes on its own (no input): not the user's.
    mute(true); assert.equal(playerBufferState.userMuteIntent, false);
    // Click on the player's mute button, then the mute: the user's choice, until they unmute the same way.
    mute(false); clock.now += 5000; handlers.pointerdown({ target: inPlayer }); clock.now += 200; mute(true);
    assert.equal(playerBufferState.userMuteIntent, true);
    clock.now += 60000; mute(false); assert.equal(playerBufferState.userMuteIntent, true, 'an unmute without input does not clear it');
    handlers.keydown({ target: outside, key: 'm' }); mute(false); mute(true); mute(false);
    assert.equal(playerBufferState.userMuteIntent, false, 'key "m" outside a text field counts');
    // Typing in chat, a click elsewhere on the page, or the script's own pre-mute: not the user's mute.
    clock.now += 10000; handlers.keydown({ target: chat, key: 'm' }); handlers.keydown({ target: outside, key: 'F12' }); handlers.keydown({ target: outside, key: 'm', ctrlKey: true }); handlers.pointerdown({ target: outside }); mute(true);
    assert.equal(playerBufferState.userMuteIntent, false);
    mute(false); handlers.pointerdown({ target: inPlayer }); playerBufferState.lastOwnVolumeChangeAt = clock.now; mute(true);
    assert.equal(playerBufferState.userMuteIntent, false);
    // The script's own unmute right after a click on the player is not the user's unmute either.
    clock.now += 5000; handlers.pointerdown({ target: inPlayer }); mute(true); assert.equal(playerBufferState.userMuteIntent, true);
    clock.now += 500; playerBufferState.lastOwnVolumeChangeAt = clock.now; mute(false);
    assert.equal(playerBufferState.userMuteIntent, true, "the script's own unmute does not clear the user's mute");

    // 38.0.8: Space and the arrows act on a focused control outside the player, so they only count with nothing
    // focused; "m" and "k" are Twitch's shortcuts wherever the focus is, outside a text field.
    const keyCounts = (target, key) => {
        playerBufferState.lastUserInputAt = 0;
        handlers.keydown({ target, key });
        return playerBufferState.lastUserInputAt === clock.now;
    };
    assert.equal(keyCounts(button, ' '), false, 'Space on a button outside the player');
    assert.equal(keyCounts(outside, 'ArrowDown'), false, 'an arrow on a focused list outside the player');
    assert.equal(keyCounts(body, ' '), true, 'Space with nothing focused');
    assert.equal(keyCounts(body, 'ArrowUp'), true, 'an arrow with nothing focused');
    assert.equal(keyCounts(button, 'm'), true, '"m" on a button outside the player');
    assert.equal(keyCounts(inPlayer, ' '), true, 'Space on a player control');
    assert.equal(keyCounts(chat, ' '), false, 'Space in chat');
    // The player's own video is read, not the first unmarked one: a mute on a separate ad video does not count.
    class Other extends HTMLVideoElement {}
    const adVideo = new Other();
    adVideo.muted = false;
    context.playerForMonitoringBuffering = { player: { getHTMLVideoElement: () => video } };
    context.getPlayerVideoElement = () => adVideo;
    clock.now += 60000; video.muted = true; playerBufferState.userMuteIntent = true;
    handlers.pointerdown({ target: inPlayer }); adVideo.muted = true; handlers.volumechange({ target: adVideo });
    adVideo.muted = false; handlers.volumechange({ target: adVideo });
    assert.equal(playerBufferState.userMuteIntent, true, 'an ad video is not the player');
    // Same video at hard-reload time and for the recycled-video restore, which stamps only that video.
    assert.match(legacySource, /const v = getOwnPlayerVideo\(\);\/\/ MATTEO12SA/);
    assert.ok(legacySource.includes('if (vid !== getOwnPlayerVideo()) vid.muted = false;\n' +
        '                    else if (!playerBufferState.userMuteIntent) setMutedByScript(vid, false);'));
    assert.match(legacySource, /if \(target !== getOwnPlayerVideo\(\)\) return;/);

    // The hard reload only "recovers" a mute that is not the user's, and the 3 s restore respects it too.
    assert.match(legacySource, /const shouldRecover = playerBufferState\.vaftEverUnmuted && RecoverFromSilentMute && !playerBufferState\.userMuteIntent;/);
    assert.match(legacySource, /setMutedByScript\(v, true\);\/\/ MATTEO12SA/);
    // An audible player at reload time clears a mute flag the script did not see being lifted.
    assert.match(legacySource, /if \(wasInitiallyUnmuted\) playerBufferState\.userMuteIntent = false;\n\s*const shouldRecover/);
    // Every unmute done by the script around a reload is stamped and skipped for a mute the user made meanwhile.
    assert.match(legacySource, /if \(cur && !playerBufferState\.userMuteIntent\) \{/);
    assert.match(legacySource, /if \(playerBufferState\.userMuteIntent\) \{\/\/ MATTEO12SA: the user muted it/);
    // Every mute/unmute of the script around a reload, and the recycled-video restore, go through the stamping helper.
    assert.equal(legacySource.split('setMutedByScript(').length - 1, 8);
    assert.match(legacySource, /function setMutedByScript\(video, muted\) \{\n\s*playerBufferState\.lastOwnVolumeChangeAt = Date\.now\(\);\n\s*video\.muted = muted;/);
    assert.doesNotMatch(legacySource, /(cur|playerVideo)\.muted = false;/);
    assert.match(legacySource, /playerVideo\.muted && !userIntendedMute && !playerBufferState\.userMuteIntent\)/);
    // A pause right after the user's input is marked, and play clears it.
    assert.match(legacySource, /playerBufferState\.userPausedByInput = notOurPause && Date\.now\(\) - playerBufferState\.lastUserInputAt <= UserInputWindowMs;/);
    // Cleared on reload and on channel change too: a replaced <video> may never fire 'play'.
    assert.equal(legacySource.split('playerBufferState.userPausedByInput = false;// MATTEO12SA').length - 1, 3);
    assert.match(legacySource, /playerBufferState\.userPausedByInput = false;\/\/ MATTEO12SA/);
    assert.equal(legacySource.split('trackUserInput();// MATTEO12SA').length, 2);
});

// 38.0.9: missed-ad alarm, playlist side. Its wiring into the real worker is checked in live-engine.cjs.
test('missed-ad alarm: segments that are not live, with no known ad marker, are reported at most once a minute', () => {
    const fn = grab('reportUnmarkedAdSegments');
    assert.ok(fn, 'reportUnmarkedAdSegments not found');
    const clock = { now: 1000000 };
    const logs = [];
    const posted = [];
    const context = vm.createContext({ Date: { now: () => clock.now }, Set, vaftLog: (text, level) => logs.push((level || 'debug') + ': ' + text),
        postMessage: message => posted.push(message), KnownNonAdSignifiers: ['twitch-session', 'twitch-stream-source', 'twitch-ad-quartile', 'twitch-assignment', 'twitch-maf-ad', 'twitch-trigger'] });
    vm.runInContext(fn, context);
    const report = (text, info) => vm.runInContext('reportUnmarkedAdSegments', context)(text, info);
    // Shape of a real live playlist (measured on 30 Nov 2026: 999 segments out of 999 titled "live").
    const live = ['#EXTM3U', '#EXT-X-MEDIA-SEQUENCE:5', '#EXT-X-DATERANGE:ID="s",CLASS="twitch-stream-source",START-DATE="x"',
        '#EXTINF:2.000,live', 'https://cdn.example/a.ts', '#EXTINF:2.002,live', 'https://cdn.example/b.ts'].join('\n');
    const info = { ChannelName: 'somechannel' };
    report(live, info);
    report(live.replace(/\n/g, '\r\n'), info);
    assert.deepEqual(posted, [], 'a normal live playlist, LF or CRLF, says nothing');
    const unmarked = live + '\n#EXT-X-DATERANGE:ID="new",CLASS="twitch-new-ad-kind",START-DATE="y"\n#EXTINF:2.000,Amazon|123|abc\nhttps://cdn.example/c.ts\n#EXTINF:2.000,\nhttps://cdn.example/d.ts';
    report(unmarked, info);
    assert.equal(posted.length, 1);
    assert.equal(posted[0].key, 'MissedAdAlarm');
    // The clue: what is not live, and only the markers the script does not know (the new one), not the usual ones.
    assert.equal(posted[0].clue, 'la playlist de somechannel a des segments qui ne sont pas du direct, sans annonce de pub connue du script (titres : Amazon|…, (sans titre) ; annonces inconnues : twitch-new-ad-kind)');
    assert.doesNotMatch(posted[0].clue, /123|abc/, 'the rest of a title (identifiers) is not sent');
    // At most once a minute per stream.
    clock.now += 30000; report(unmarked, info); assert.equal(posted.length, 1);
    clock.now += 31000; report(unmarked, info); assert.equal(posted.length, 2);
    // The page side: the engine forwards the clue as a window event for the alarm (checked at work in live-engine.cjs).
    assert.ok(legacySource.includes("window.dispatchEvent(new CustomEvent('matteo12sa-missed-ad', { detail: String(e.data.clue) }));"));
});

// 38.1.0: a backup numbered below the live stream looks already played to the player (10 to 30 s frozen at ad start).
// 38.1.1: the offset comes from EXT-X-TWITCH-LIVE-SEQUENCE (the same on every token), dates are only the fallback.
// The whole break, with the real worker, is in live-engine.cjs.
test('backup sequence alignment: renumbered by the live sequence, dates only as a fallback', () => {
    const pieces = ['getBackupSequenceOffset', 'shiftMediaSequence'].map(grab);
    assert.ok(pieces.every(Boolean), 'engine functions not found');
    const context = vm.createContext({});
    vm.runInContext(pieces.join('\n'), context);
    const align = (live, backup) => vm.runInContext('getBackupSequenceOffset', context)(live, backup);
    const measure = (live, backup) => { const { offset, method } = align(live, backup); return [offset, method]; };
    const shift = (text, offset) => vm.runInContext('shiftMediaSequence', context)(text, offset);
    // Live moment n starts at T(n); 2 s segments, as on Twitch. A playlist lists `count` segments from moment `from`,
    // numbered from `seq`; `live` is its EXT-X-TWITCH-LIVE-SEQUENCE (null: no tag); `ads`: indexes of ad segments;
    // `skew`: ms added to its dates.
    const T = n => new Date(Date.UTC(2026, 11, 1, 12, 0, 0) + n * 2000).toISOString();
    const playlist = ({ seq, from, count, live = from, ads = [], skew = 0 }) => ['#EXTM3U', '#EXT-X-TARGETDURATION:6', '#EXT-X-MEDIA-SEQUENCE:' + seq,
        ...(live === null ? [] : ['#EXT-X-TWITCH-LIVE-SEQUENCE:' + live]),
        ...Array.from({ length: count }, (_, k) => ['#EXT-X-PROGRAM-DATE-TIME:' + new Date(Date.parse(T(from + k)) + skew).toISOString(),
            ads.includes(k) ? '#EXTINF:2.000,Amazon|1' : '#EXTINF:2.000,live', 'https://cdn.example/s' + (seq + k) + '.ts']).flat()].join('\n');

    // The page's playlist numbers moments 500..505 as 1000..1005 and ends with 2 ad segments (a midroll in place of live
    // ones); the backup, read a moment later, numbers moments 501..504 as 990..993 and dates them 1.6 s later (Purple
    // B-054, B-057). The live sequence gives the exact offset: backup moment 501 must get the page's number 1001.
    const page = playlist({ seq: 1000, from: 500, count: 6, ads: [4, 5] });
    const backup = playlist({ seq: 990, from: 501, count: 4, skew: 1600 });
    assert.deepEqual(measure(page, backup), [11, 'live-sequence']);
    // By date with that 1.6 s skew the answer would be one too many (12): the player would get the same segment twice.
    const noTag = text => text.replace(/#EXT-X-TWITCH-LIVE-SEQUENCE:\d+\n/, '');
    assert.deepEqual(measure(noTag(page), noTag(backup)), [12, 'dates']);
    // Without skew the date fallback agrees with the live sequence.
    const plain = playlist({ seq: 990, from: 501, count: 4 });
    assert.deepEqual(measure(noTag(page), noTag(plain)), [11, 'dates']);
    // A break's playlist can list its ad segments first, and the tag then numbers the first live one (B-060: MEDIA-SEQUENCE
    // 0, the tag 5570 at position 24): the live sequence is not used. Nor when there is no live segment at all.
    const adsFirst = playlist({ seq: 0, from: 498, count: 6, live: 500, ads: [0, 1] });
    assert.deepEqual(measure(adsFirst, plain), [-987, 'dates']);
    const onlyAds = playlist({ seq: 0, from: 498, count: 3, live: 501, ads: [0, 1, 2] });
    assert.deepEqual(measure(onlyAds, plain), [0, 'none']);
    // Same numbering: nothing to do; no tag and no date: no change.
    assert.equal(align(page, playlist({ seq: 1001, from: 501, count: 4 })).offset, 0);
    assert.deepEqual(measure('#EXTM3U\n#EXTINF:2.000,live\nhttps://x/a.ts', backup), [0, 'none']);

    // Renumbering: MEDIA-SEQUENCE moves, the live sequence stays (it is already the page's).
    const aligned = shift(backup, 11);
    assert.match(aligned, /#EXT-X-MEDIA-SEQUENCE:1001\n/);
    assert.match(aligned, /#EXT-X-TWITCH-LIVE-SEQUENCE:501\n/);
    assert.equal(aligned.split('\n').filter(l => l.startsWith('https://')).length, 4, 'no segment dropped');
    assert.equal(shift(backup, 0), backup);
    assert.equal(shift('#EXTM3U\n#EXTINF:2.000,live\nhttps://cdn.example/x.ts', 5), '#EXTM3U\n#EXTINF:2.000,live\nhttps://cdn.example/x.ts');

    // A number below 0 is impossible: the oldest segments go, the newest stays; the live sequence and the discontinuity
    // count move by what was dropped.
    const low = playlist({ seq: 2, from: 1, count: 4, live: 41 }).replace('#EXTINF:2.000,live\nhttps://cdn.example/s3.ts', '#EXT-X-DISCONTINUITY\n#EXTINF:2.000,live\nhttps://cdn.example/s3.ts');
    const dropped = shift(low, -5);
    assert.match(dropped, /#EXT-X-MEDIA-SEQUENCE:0\n#EXT-X-DISCONTINUITY-SEQUENCE:1\n#EXT-X-TWITCH-LIVE-SEQUENCE:44\n/);
    assert.deepEqual(dropped.split('\n').filter(l => l.startsWith('https://')), ['https://cdn.example/s5.ts']);
    assert.equal(dropped.split('#EXTINF').length - 1, 1);
    assert.equal(dropped.split('#EXT-X-PROGRAM-DATE-TIME').length - 1, 1);
    // Low-latency parts of a dropped segment go with it.
    const withParts = playlist({ seq: 2, from: 1, count: 2 }).replace('#EXTINF:2.000,live\nhttps://cdn.example/s2.ts', '#EXT-X-PART:DURATION=1.000,URI="https://cdn.example/s2.part1.ts"\n#EXTINF:2.000,live\nhttps://cdn.example/s2.ts');
    assert.doesNotMatch(shift(withParts, -3), /s2\.part1/);

    // Wiring: measured once per backup session, player reload and break, applied to every poll, reset at break end,
    // switchable off.
    assert.ok(legacySource.includes("const sessionKey = backupPlayerType + '@' + (streamInfo.BackupSessionStartedAt[backupPlayerType] || 0) + '@' + (streamInfo.LastPlayerReload || 0);"));
    assert.ok(legacySource.includes('backupM3u8 = shiftMediaSequence(backupM3u8, streamInfo.BackupSequenceOffset);'));
    const breakEnd = legacySource.match(/streamInfo\.IsShowingAd = false;\n[\s\S]*?\/\/ No segments were stripped/)?.[0] || '';
    assert.match(breakEnd, /streamInfo\.BackupSequenceKey = null;/);
    assert.ok(legacySource.includes("if (localStorage.getItem('matteo12sa_alignBackupSequence') === 'false') {"));
});

// 38.1.0: kept backup sessions and no useless reload while every backup carries ads. At work in live-engine.cjs.
test('backup sessions: an ad-laden session is kept for 60 s of ads, no reload while every type carries ads', () => {
    // The kept session leaves the probe loop of its type before the cache is emptied (no new token on this poll).
    assert.match(legacySource, /if \(KeepBackupSessions && Date\.now\(\) - streamInfo\.BackupSessionAdSince\[playerType\] < BackupSessionMaxAdAgeMs\) \{\n\s*break;\n\s*\}\n\s*\}\n\s*\}\n\s*\} else \{/);
    // A new token is a new session: its ad clock starts again; so does every session's at break end.
    assert.match(legacySource, /streamInfo\.BackupSessionStartedAt\[playerType\] = Date\.now\(\);[^\n]*\n\s*delete streamInfo\.BackupSessionAdSince\[playerType\];/);
    // The last resort prefers the active type (type and playlist kept together); right after a reload, an unchecked
    // ad-laden playlist of another type never replaces an active backup, the active type itself is kept with one probe.
    assert.ok(legacySource.includes('const resort = !backupM3u8 && (activeResort || lastResort);'));
    assert.ok(legacySource.includes('if ((isFullyCachedPlayerType || isDoingMinimalRequests) && (!streamInfo.ActiveBackupPlayerType || !backupHasAds || playerType === streamInfo.ActiveBackupPlayerType)) {'));
    // The flag is written behind the stale-commit guard only.
    assert.match(legacySource, /if \(backupM3u8 && streamInfo\.IsShowingAd\) \{\n(\s*\/\/.*\n)+\s*if \(resort\) \{\n\s*streamInfo\.AllBackupsAdLaden = true;/);
    // No early reload and no loading-circle reload while every type carries ads.
    assert.ok(legacySource.includes('if (earlyReloadDue && !streamInfo.AllBackupsAdLaden) {'));
    assert.ok(legacySource.includes('playerBufferState.allBackupsAdLaden = e.data.allBackupsAdLaden === true;'));
    assert.ok(legacySource.includes('playerBufferState.hasHadData && !playerBufferState.allBackupsAdLaden) {'));
    const breakEnd = legacySource.match(/streamInfo\.IsShowingAd = false;\n[\s\S]*?\/\/ No segments were stripped/)?.[0] || '';
    assert.match(breakEnd, /streamInfo\.AllBackupsAdLaden = false;/);
    assert.match(breakEnd, /streamInfo\.BackupSessionAdSince = Object\.create\(null\);/);
    assert.ok(legacySource.includes("if (localStorage.getItem('matteo12sa_keepBackupSessions') === 'false') {"));
});

// 38.1.0: a live playlist the engine does not track passes unfiltered; with ads, the player is reloaded (bounded).
test('untracked playlists: ads get a reload, at most one per 30 s and two per 10 minutes; VOD and mini player left alone', () => {
    const pieces = ['declareOptions', 'hasAdTags', 'planUntrackedAdReload'].map(grab);
    assert.ok(pieces.every(Boolean), 'engine functions not found');
    const context = vm.createContext({});
    vm.runInContext(pieces.join('\n') + '\ndeclareOptions(globalThis);', context);
    const plan = (url, text, now) => vm.runInContext('planUntrackedAdReload', context)(url, text, now);
    const playlist = (ads, extra = '') => '#EXTM3U\n#EXT-X-MEDIA-SEQUENCE:5\n' + (ads ? '#EXT-X-DATERANGE:ID="a",CLASS="twitch-stitched-ad",START-DATE="x"\n' : '') +
        '#EXTINF:2.000,' + (ads ? 'Amazon|1' : 'live') + '\nhttps://cdn.example/a.ts\n' + extra;
    const url = 'https://video-weaver.example/v1/playlist/stray.m3u8';
    const t = 10000000;
    // Worker side: which playlists ask for a reload, and at most one request per 30 s.
    assert.equal(plan(url, playlist(false), t), false, 'no ad: nothing');
    assert.equal(plan(url, playlist(true, '#EXT-X-ENDLIST\n'), t), false, 'a VOD playlist: nothing');
    assert.equal(plan(url, playlist(true).replace('#EXT-X-MEDIA-SEQUENCE', '#EXT-X-PLAYLIST-TYPE:EVENT\n#EXT-X-MEDIA-SEQUENCE'), t), false);
    vm.runInContext('PictureByPicturePlaylists.add("https://video-weaver.example/v1/playlist/pbyp.m3u8")', context);
    assert.equal(plan('https://video-weaver.example/v1/playlist/pbyp.m3u8', playlist(true), t), false, 'the mini player: nothing');
    assert.equal(plan(url, playlist(true), t), true);
    assert.equal(plan(url, playlist(true), t + 10000), false, 'not twice within 30 s');
    assert.equal(plan(url, playlist(true), t + 31000), true);
    vm.runInContext('UntrackedReload = false', context);
    assert.equal(plan(url, playlist(true), t + 100000), false, 'switched off');

    // Page side: the real limits, which a new worker (fresh state after a hard reload) cannot reset.
    const allowFn = grab('allowUntrackedReload');
    assert.ok(allowFn, 'allowUntrackedReload not found');
    const logs = [];
    const page = vm.createContext({ untrackedReloadTimes: [], untrackedReloadWarnedAt: 0, vaftLog: (text, level) => logs.push(level + ': ' + text) });
    vm.runInContext(allowFn, page);
    const allow = now => vm.runInContext('allowUntrackedReload', page)(now);
    assert.equal(allow(t), true);
    assert.deepEqual(logs, ['warn: Pub dans un flux que le script ne suivait pas : rechargement du lecteur (1/2 en 10 min)']);
    assert.equal(allow(t + 10000), false, 'not twice within 30 s, whichever worker asks');
    assert.equal(allow(t + 31000), true);
    assert.equal(allow(t + 62000), false, 'two reloads in 10 minutes, then a warning');
    assert.match(logs.at(-1), /^warn: Une pub passe par un flux que le script ne suit pas, .*recharge l'onglet \(F5\)$/);
    assert.equal(allow(t + 100000), false);
    assert.equal(logs.length, 3, 'the warning is not repeated');
    assert.equal(allow(t + 692000), true, 'ten minutes later, a reload again');

    // Wiring: asked by processM3U8 for a playlist without stream info, checked by the page before the reload;
    // mini-player masters remembered by the fetch hook.
    assert.ok(legacySource.includes("postMessage({ key: 'ReloadPlayer', kind: 'untracked-ads' });"));
    assert.ok(legacySource.includes("if (e.data.kind !== 'untracked-ads' || allowUntrackedReload(Date.now())) {"));
    assert.ok(legacySource.includes("if (line.startsWith('https://')) PictureByPicturePlaylists.add(line.trimEnd());"));
    assert.ok(legacySource.includes("if (localStorage.getItem('matteo12sa_untrackedReload') === 'false') {"));
    // The three new functions travel into the worker with the others.
    for (const name of ['getBackupSequenceOffset', 'shiftMediaSequence', 'planUntrackedAdReload']) {
        assert.ok(legacySource.includes('${' + name + '.toString()}'), name + ' is serialized into the worker');
    }
});