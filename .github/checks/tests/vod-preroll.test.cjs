'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const vm = require('node:vm');
const { source, legacySource, vodSource, clientAdsSource, addonSource, makeAdUrl } = require('./helpers.cjs');

function realm(href = 'https://www.twitch.tv/videos/123456789', framed = false) {
    const calls = [];
    function Xhr() {}
    Xhr.prototype.open = function (...args) { calls.push({ receiver: this, args }); };
    const nativeOpen = Xhr.prototype.open;
    const window = { location: new URL(href) };
    window.self = window;
    window.top = framed ? {} : window;
    const logs = [];
    const context = vm.createContext({ window, URL, XMLHttpRequest: Xhr, console: { log: (...args) => logs.push(args) } });
    return { context, window, Xhr, calls, logs, nativeOpen, run: code => vm.runInContext(code, context) };
}

test('release metadata keeps the existing installation and main update URLs', () => {
    const metadata = name => source.match(new RegExp('^// @' + name + '\\s+(.+)$', 'm'))?.[1].trim();
    assert.equal(metadata('name'), 'TwitchAD VAFT MATTEO12SA');
    assert.equal(metadata('namespace'), 'https://github.com/MATTEO12SA/twitch-vaft-violentmonkey');
    assert.equal(metadata('version'), '38.0.8');
    // The version printed in the console must follow the published one.
    assert.equal(source.match(/const MATTEO12SA_VERSION = '([^']+)';/)?.[1], metadata('version'));
    assert.equal(metadata('updateURL'), 'https://raw.githubusercontent.com/MATTEO12SA/Twitch-Ad-Block-Directs-VOD/main/vaft.user.js');
    assert.equal(metadata('downloadURL'), metadata('updateURL'));
    assert.equal(metadata('run-at'), 'document-start');
    assert.equal(metadata('inject-into'), 'page');
    assert.equal(metadata('grant'), 'none');
    assert.doesNotMatch(source, /^\/\/ @require\s/m);
    new vm.Script(source);
});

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
//      player input only when nothing else has the focus.
test('live engine is upstream vaft 68.5.7 with only the documented changes', () => {
    const body = legacySource.slice(legacySource.indexOf('// ==/UserScript==') + '// ==/UserScript=='.length).trim();
    assert.equal(crypto.createHash('sha256').update(body).digest('hex'),
        'b1e33f5b97ba603770a798297a7468f5abab8414c4156b62c42871a72ab080ac');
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
});

test('VOD module differs from the tested add-on only by its documented changes', () => {
    const guard = "    // Keep the scope of the validated companion's @match rules.\n" +
        "    if (window.location.origin !== 'https://www.twitch.tv' && window.location.origin !== 'https://twitch.tv') return;\n\n";
    assert.ok(vodSource.includes(guard));
    // Each pair is [add-on text, module text]; every one must apply exactly once.
    const changes = [
        // 37.0.7: mid-roll placement.
        ["params.get('bp') !== 'preroll'", "!['preroll', 'midroll'].includes(params.get('bp'))"],
        // 37.0.8: the request must name the displayed Twitch page instead of a /videos/<id> page.
        ["    function getVodId(url) {\n",
            "    // Twitch page hosting the player: a VOD page, or a channel page replaying a VOD.\n" +
            "    function getTwitchPagePath(url) {\n"],
        ["        return url.pathname.match(/^\\/videos\\/(\\d+)\\/?$/)?.[1] ?? null;\n",
            "        return url.pathname.replace(/\\/$/, '') || '/';\n"],
        ["            const vodId = getVodId(page);\n            if (!vodId) return false;\n",
            "            const pagePath = getTwitchPagePath(page);\n            if (!pagePath) return false;\n"],
        ["            if (getVodId(new URL(params.get('u'))) !== vodId) return false;\n",
            "            if (getTwitchPagePath(new URL(params.get('u'))) !== pagePath) return false;\n"],
        // 37.0.8: highlights carry the same request with another content type.
        ["details?.v === 'ARCHIVE'", "['ARCHIVE', 'HIGHLIGHT'].includes(details?.v)"],
        // 38.0.3: one tagged console line per blocked request. The interception itself is untouched.
        ["    const originalOpen = XMLHttpRequest.prototype.open;\n",
            "    // One console line per blocked request, with the same tag as the live engine.\n" +
            "    let blockedRequests = 0;\n" +
            "    function reportBlocked(url) {\n" +
            "        try {\n" +
            "            const placement = new URL(url, window.location.href).searchParams.get('bp') === 'midroll' ? 'mid-roll' : 'pré-roll';\n" +
            "            console.log('%cMATTEO12SA%c %s', 'background:#9146FF;color:#fff;font-weight:bold;padding:1px 6px;border-radius:3px',\n" +
            "                'color:#22a06b', 'Pub VOD bloquée (' + placement + '), demande n° ' + (++blockedRequests));\n" +
            "        } catch {}\n" +
            "    }\n\n" +
            "    const originalOpen = XMLHttpRequest.prototype.open;\n"],
        ["        args[1] = noAdUrl;\n", "        args[1] = noAdUrl;\n        reportBlocked(url);\n"]
    ];
    let expected = addonSource;
    for (const [original, candidate] of changes) {
        assert.equal(expected.split(original).length, 2, 'add-on text must occur once: ' + original);
        expected = expected.replace(original, () => candidate);
        assert.equal(vodSource.split(candidate).length, 2, 'module text must occur once: ' + candidate);
    }
    assert.equal(vodSource.replace(guard, '').trim(), expected.trim());
});

for (const placement of ['preroll', 'midroll']) {
test(`matched ${placement} becomes an empty VAST, while this and open arguments are preserved`, () => {
    const r = realm(); r.run(vodSource);
    const xhr = new r.Xhr();
    xhr.open('GET', makeAdUrl({ bp: placement }), false, 'fictional-user', 'fictional-password');
    const call = r.calls[0];
    assert.equal(call.receiver, xhr);
    assert.equal(call.args[0], 'GET');
    assert.deepEqual(call.args.slice(2), [false, 'fictional-user', 'fictional-password']);
    const local = new URL(call.args[1]);
    assert.equal(local.protocol, 'data:');
    assert.equal(decodeURIComponent(call.args[1].split(',')[1]), '<VAST version="3.0"></VAST>');
});
}

const passthroughCases = [
    ['POST', 'POST', makeAdUrl()],
    ['another domain', 'GET', makeAdUrl().replace('edge.ads.twitch.tv', 'other.example')],
    ['HTTP', 'GET', makeAdUrl().replace('https:', 'http:')],
    ['other endpoint', 'GET', makeAdUrl().replace('/2018-01-01/3p/ads?', '/ads?')],
    ['credentials in URL', 'GET', makeAdUrl().replace('https://', 'https://fictional:password@')],
    ['another format', 'GET', makeAdUrl({ rt: 'json' })],
    ['unsupported placement', 'GET', makeAdUrl({ bp: 'postroll' })],
    ['unknown placement', 'GET', makeAdUrl({ bp: 'unknown' })],
    ['missing placement', 'GET', makeAdUrl().replace('bp=preroll&', '')],
    ['duplicate placement', 'GET', makeAdUrl() + '&bp=midroll'],
    ['other publisher', 'GET', makeAdUrl({ pbid: 'other' })],
    ['another VOD', 'GET', makeAdUrl({ u: 'https://www.twitch.tv/videos/987654321' })],
    ['live playback URL', 'GET', makeAdUrl({ u: 'https://www.twitch.tv/fixture_channel' })],
    ['foreign page URL', 'GET', makeAdUrl({ u: 'https://other.example/videos/123456789' })],
    ['invalid page URL', 'GET', makeAdUrl({ u: 'invalid' })],
    ['live content', 'GET', makeAdUrl({ pj: JSON.stringify({ delivery_type: 'csai', adunit: 'web_csai', v: 'LIVE' }) })],
    ['unvalidated content type', 'GET', makeAdUrl({ pj: JSON.stringify({ delivery_type: 'csai', adunit: 'web_csai', v: 'UPLOAD' }) })],
    ['missing content type', 'GET', makeAdUrl({ pj: JSON.stringify({ delivery_type: 'csai', adunit: 'web_csai' }) })],
    ['unknown insertion type', 'GET', makeAdUrl({ pj: JSON.stringify({ delivery_type: 'unknown', adunit: 'web_csai', v: 'ARCHIVE' }) })],
    ['malformed JSON', 'GET', makeAdUrl({ pj: '{' })],
    ['missing JSON object', 'GET', makeAdUrl({ pj: 'null' })],
    ['oversized metadata', 'GET', makeAdUrl({ pj: ' '.repeat(8193) })],
    ['banner slot', 'GET', makeAdUrl({ slots: JSON.stringify([{ id: 'homepage', mt: 'd' }]) })],
    ['multiple slots', 'GET', makeAdUrl({ slots: JSON.stringify([{ id: 'twitch-player-ui', mt: 'v' }, { id: 'other', mt: 'v' }]) })],
    ['malformed slots', 'GET', makeAdUrl({ slots: '[' })],
    ['duplicate field', 'GET', makeAdUrl() + '&rt=json'],
    ['missing field', 'GET', makeAdUrl().replace('pbid=twitch&', '')]
];
for (const placement of ['preroll', 'midroll']) {
for (const [name, method, originalUrl] of passthroughCases) {
    const parsed = new URL(originalUrl);
    if (parsed.searchParams.getAll('bp').length === 1 && parsed.searchParams.get('bp') === 'preroll') {
        parsed.searchParams.set('bp', placement);
    }
    const url = parsed.href;
    test(`${placement}: leaves ${name} untouched`, () => {
        const r = realm(); r.run(vodSource);
        const xhr = new r.Xhr(); xhr.open(method, url);
        assert.equal(r.calls[0].receiver, xhr);
        assert.deepEqual(r.calls[0].args, [method, url]);
    });
}
}

for (const href of ['https://www.twitch.tv/fixture_channel', 'https://www.twitch.tv/', 'https://www.twitch.tv/videos/987654321']) {
    test(`does not intercept the captured VOD request on ${new URL(href).pathname}`, () => {
        const r = realm(href); r.run(vodSource);
        new r.Xhr().open('GET', makeAdUrl());
        assert.equal(r.calls[0].args[1], makeAdUrl());
    });
}

// 38.0.3: console output.
test('a blocked VOD request prints one tagged line, an untouched request prints nothing', () => {
    const r = realm(); r.run(vodSource);
    new r.Xhr().open('GET', makeAdUrl({ rt: 'json' }));
    assert.equal(r.logs.length, 0);
    new r.Xhr().open('GET', makeAdUrl());
    new r.Xhr().open('GET', makeAdUrl({ bp: 'midroll' }));
    assert.deepEqual(r.logs.map(args => [args[0], args[3]]), [
        ['%cMATTEO12SA%c %s', 'Pub VOD bloquée (pré-roll), demande n° 1'],
        ['%cMATTEO12SA%c %s', 'Pub VOD bloquée (mid-roll), demande n° 2']
    ]);
});

test('a console that cannot log never prevents the VOD interception', () => {
    const r = realm();
    r.context.console = { log() { throw new Error('console unavailable'); } };
    r.run(vodSource);
    new r.Xhr().open('GET', makeAdUrl());
    assert.ok(r.calls[0].args[1].startsWith('data:'));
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
    const grab = name => legacySource.match(new RegExp('\\n    function ' + name + '\\([^)]*\\) \\{\\n[\\s\\S]*?\\n    \\}\\n'))?.[0];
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
    const breakEnd = legacySource.match(/streamInfo\.IsShowingAd = false;\n[\s\S]*?\/\/ CSAI-only ad break/)?.[0] || '';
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
    assert.ok(legacySource.includes("if (isReload && reloadKind !== 'worker-recovery' && reloadKind !== 'error-recovery') {"));
    assert.match(legacySource, /const hardReload = \(reloadKind === 'early' \|\| reloadKind === 'worker-recovery' \|\| reloadKind === 'error-recovery'\) && !iosSoftReload;/);
    assert.match(legacySource, /const refreshToken = reloadKind === 'early' \|\| reloadKind === 'worker-recovery' \|\| reloadKind === 'error-recovery';/);
    assert.match(legacySource, /playerBufferState\.lastReloadAt = Date\.now\(\);\n\s*playerBufferState\.lastReloadPath = location\.pathname;/);
    assert.equal(legacySource.split('checkDeadPlayer(playerAndState.player,').length, 2);

    // Right after a reload, the single probe starts at the head of the order, never at a fixed index.
    assert.doesNotMatch(legacySource, /PlayerReloadMinimalRequestsPlayerIndex\s*=|startIndex = PlayerReloadMinimalRequestsPlayerIndex/);
    assert.match(legacySource, /const startIndex = 0;/);
    assert.match(legacySource, /if \(isDoingMinimalRequests && streamInfo\.ActiveBackupPlayerType\) \{/);
    // A backup committed with ads is never pinned and does not reset the fast-autoplay state.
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
    const grab = name => legacySource.match(new RegExp('\\n    function ' + name + '\\([^)]*\\) \\{\\n[\\s\\S]*?\\n    \\}\\n'))?.[0];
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
    // Wired on the worker's media playlist answer, for tracked (live) streams only, and switchable.
    assert.match(legacySource, /resolve\(new Response\(removeClientAdSlotMarkers\(await processM3U8\(url, await response\.text\(\), realFetch\), StreamInfosByUrl\[url\]\)\)\);/);
    // An untracked playlist (no stream info) is returned as is.
    assert.equal(make(true).run(playlist('\n'), undefined), playlist('\n'));
    assert.match(legacySource, /RemovedClientAdSlots: new Set\(\),/);
    assert.ok(legacySource.includes('${removeClientAdSlotMarkers.toString()}'));
    assert.ok(legacySource.includes('RemoveClientAdSlotMarkers = ${RemoveClientAdSlotMarkers};'));
    assert.ok(legacySource.includes("localStorage.getItem('matteo12sa_blockShrinkAds') === 'false'"));
});

// 38.0.7: a mute or a pause the user made is theirs; Twitch's own changes and the script's pre-mute are not.
test('user input: a mute set by the user survives the next reload, a Twitch mute does not count', () => {
    const grab = name => legacySource.match(new RegExp('\\n    function ' + name + '\\(\\) \\{\\n[\\s\\S]*?\\n    \\}\\n'))?.[0];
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

// 37.0.8: shapes observed on Twitch on 12 November 2026 that 37.0.7 let through.
const channelPage = 'https://www.twitch.tv/fixture_channel';
const withContent = v => JSON.stringify({ delivery_type: 'csai', adunit: 'web_csai', v });
for (const placement of ['preroll', 'midroll']) {
    test(`${placement}: a highlight is handled like an archive`, () => {
        const r = realm(); r.run(vodSource);
        new r.Xhr().open('GET', makeAdUrl({ bp: placement, pj: withContent('HIGHLIGHT') }));
        assert.ok(r.calls[0].args[1].startsWith('data:'));
    });

    for (const content of ['ARCHIVE', 'HIGHLIGHT']) {
        test(`${placement}: ${content} replayed on a channel page is handled`, () => {
            const r = realm(channelPage); r.run(vodSource);
            new r.Xhr().open('GET', makeAdUrl({ bp: placement, u: channelPage, pj: withContent(content) }));
            assert.ok(r.calls[0].args[1].startsWith('data:'));
        });
    }

    test(`${placement}: live content on a channel page is left untouched`, () => {
        const r = realm(channelPage); r.run(vodSource);
        const url = makeAdUrl({ bp: placement, u: channelPage, pj: withContent('LIVE') });
        new r.Xhr().open('GET', url);
        assert.equal(r.calls[0].args[1], url);
    });

    test(`${placement}: a request naming another channel page is left untouched`, () => {
        const r = realm(channelPage); r.run(vodSource);
        const url = makeAdUrl({ bp: placement, u: 'https://www.twitch.tv/another_channel' });
        new r.Xhr().open('GET', url);
        assert.equal(r.calls[0].args[1], url);
    });
}

test('page and request may differ by a trailing slash, a query string or the www prefix', () => {
    const r = realm('https://www.twitch.tv/videos/123456789/?filter=archives&sort=time'); r.run(vodSource);
    new r.Xhr().open('GET', makeAdUrl({ u: 'https://twitch.tv/videos/123456789?t=1h' }));
    assert.ok(r.calls[0].args[1].startsWith('data:'));
});

for (const href of ['http://www.twitch.tv/videos/123456789', 'https://clips.twitch.tv/videos/123456789', 'https://player.twitch.tv/videos/123456789']) {
    test(`does not install VOD hooks at ${new URL(href).origin}`, () => {
        const r = realm(href); r.run(vodSource);
        assert.equal(r.Xhr.prototype.open, r.nativeOpen);
    });
}

test('does not install VOD hooks in an iframe', () => {
    const r = realm(undefined, true); r.run(vodSource);
    assert.equal(r.Xhr.prototype.open, r.nativeOpen);
});

for (const placement of ['preroll', 'midroll']) {
test(`${placement}: SPA navigation reads the current VOD on each call`, () => {
    const r = realm(); r.run(vodSource);
    const url = makeAdUrl({ bp: placement });
    const xhr = new r.Xhr(); xhr.open('GET', url);
    r.window.location = new URL('https://www.twitch.tv/fixture_channel');
    xhr.open('GET', url);
    r.window.location = new URL('https://www.twitch.tv/videos/123456789');
    xhr.open('GET', url);
    assert.deepEqual(r.calls.map(c => c.args[1].startsWith('data:')), [true, false, true]);
});
}

test('legacy companion loaded first still owns the guard and must be disabled for mid-roll support', () => {
    const r = realm(); r.run(addonSource); r.run(vodSource);
    const url = makeAdUrl({ bp: 'midroll' });
    new r.Xhr().open('GET', url);
    assert.equal(r.calls[0].args[1], url);
});

test('candidate loaded first keeps mid-roll support when the legacy companion starts later', () => {
    const r = realm(); r.run(vodSource); r.run(addonSource);
    new r.Xhr().open('GET', makeAdUrl({ bp: 'midroll' }));
    assert.ok(r.calls[0].args[1].startsWith('data:'));
});

test('the VOD module alone leaves page fetch untouched (pause ads belong to the client-side ads module)', () => {
    const r = realm();
    const fetch = () => {};
    r.window.fetch = fetch;
    r.run(vodSource);
    assert.equal(r.window.fetch, fetch);
});

for (const [label, first, second] of [
    ['old add-on then integrated module', addonSource, vodSource],
    ['integrated module then old add-on', vodSource, addonSource],
    ['integrated module twice', vodSource, vodSource]
]) {
    test(`only one XHR wrapper with ${label}`, () => {
        const r = realm(); r.run(first);
        const installed = r.Xhr.prototype.open;
        r.run(second);
        assert.equal(r.Xhr.prototype.open, installed);
        new r.Xhr().open('GET', makeAdUrl());
        assert.equal(r.calls.length, 1);
        assert.ok(r.calls[0].args[1].startsWith('data:'));
    });
}

test('pass-through preserves native arity and unusual arguments', () => {
    const r = realm(); r.run(vodSource);
    new r.Xhr().open('GET');
    assert.deepEqual(r.calls[0].args, ['GET']);
    const unusual = { toString() { throw new Error('should be left to native XHR'); } };
    new r.Xhr().open('GET', unusual);
    assert.equal(r.calls[1].args[1], unusual);
});

// 38.0.8: client-side ads module. Twitch's ad manager is declined, and a pause-ad fetch gets Twitch's "no ad" 204.
function clientAdsRealm({ href = 'https://www.twitch.tv/fixture_channel', framed = false, storage = {} } = {}) {
    const timers = [];
    const logs = [];
    const fetchCalls = [];
    const window = { location: new URL(href) };
    window.self = window;
    window.top = framed ? {} : window;
    const pageFetch = function (...args) { fetchCalls.push({ receiver: this, args }); return Promise.resolve('network'); };
    window.fetch = pageFetch;
    const context = vm.createContext({
        window, URL, Request, Response, localStorage: { getItem: key => (key in storage ? storage[key] : null) },
        console: { log: (...args) => logs.push(args[3]) },
        setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; }
    });
    const run = code => vm.runInContext(code, context);
    // Runs the pending tick of the module's search loop and returns the delay of the next one.
    const tick = () => { const next = timers.shift(); assert.ok(next, 'a tick is pending'); next.fn(); return timers[0]?.ms; };
    return { window, pageFetch, fetchCalls, logs, timers, run, tick };
}
// A webpack registry as Twitch's bundle exposes it, with made-up modules: 381494 holds the manager class and needs
// module 12; 500 only names startProcessingRequests (a component that calls it), like Twitch's.
function fakeWebpack(modules) {
    const cache = {};
    const req = id => {
        if (!cache[id]) {
            cache[id] = { exports: {} };
            modules[id](cache[id], cache[id].exports, req);
        }
        return cache[id].exports;
    };
    req.m = modules;
    const queue = [];
    const takeOver = () => { queue.push = entry => { entry[2](req); return queue.length; }; };
    return { req, queue, takeOver, ran: () => Object.keys(cache) };
}
function managerModules({ needs = '12' } = {}) {
    return {
        '12': (e, t, n) => { t.helper = 1; },
        '500': (e, t, n) => { t.Comp = () => 'startProcessingRequests'; },
        '381494': new Function('e', 't', 'n', `n(${needs});
            class F { static startProcessingRequests() {} static decline(reason, options) { F.calls.push([reason, JSON.stringify(options)]); if (F.takes) F.declineReason = reason; } }
            F.calls = []; F.takes = true; F.declineReason = null; t.F = F;`)
    };
}

test('client-side ads: a pause-ad fetch gets an empty 204 without a request, other fetches pass through', async () => {
    const r = clientAdsRealm();
    r.run(clientAdsSource);
    const pause = 'https://edge.ads.twitch.tv/ads?dur=0&afmt=PAUSE_ADS&bp=midroll&pbid=twitch';
    for (const input of [pause, new URL(pause), new Request(pause)]) {
        const response = await r.window.fetch(input);
        assert.equal(response.status, 204);
        assert.equal(await response.text(), '');
    }
    assert.equal(r.fetchCalls.length, 0);
    assert.deepEqual(r.logs, ['Pub à la pause bloquée, demande n° 1', 'Pub à la pause bloquée, demande n° 2', 'Pub à la pause bloquée, demande n° 3']);
    const untouched = [
        ['https://edge.ads.twitch.tv/ads?afmt=PAUSE_ADS', { method: 'POST' }],
        [new Request(pause, { method: 'POST' })],
        ['https://edge.ads.twitch.tv/ads?afmt=VIDEO_ADS'],
        ['https://edge.ads.twitch.tv/ads?afmt=PAUSE_ADS&afmt=PAUSE_ADS'],
        ['https://edge.ads.twitch.tv/ads/format?afmt=PAUSE_ADS'],
        ['https://edge.ads.twitch.tv/2018-01-01/3p/ads?afmt=PAUSE_ADS'],
        ['https://example.test/ads?afmt=PAUSE_ADS'],
        ['https://user:pw@edge.ads.twitch.tv/ads?afmt=PAUSE_ADS'],
        ['https://gql.twitch.tv/gql', { method: 'POST', body: '{}' }],
        [{ toString() { throw new Error('left to the page fetch'); } }]
    ];
    for (const args of untouched) {
        assert.equal(await r.window.fetch.apply(r.window, args), 'network');
        const call = r.fetchCalls.at(-1);
        assert.equal(call.receiver, r.window);
        assert.deepEqual(call.args, args);
    }
    assert.equal(r.fetchCalls.length, untouched.length);
    assert.equal(r.window.fetch.toString(), 'function fetch() { [native code] }');
});

test('client-side ads: the manager is declined once its dependencies are there, and again if Twitch resets it', () => {
    const r = clientAdsRealm();
    const pack = fakeWebpack(managerModules());
    r.window.webpackChunktwitch_twilight = pack.queue;
    r.run(clientAdsSource);
    // Before webpack owns the array, the probe entry is taken back out.
    assert.equal(pack.queue.length, 0);
    assert.equal(r.timers[0].ms, 500);
    pack.takeOver();
    delete pack.req.m['12'];
    // The manager's module needs module 12, which is not registered yet: it is not run (it would throw half-way).
    assert.equal(r.tick(), 500);
    assert.deepEqual(pack.ran(), []);
    pack.req.m['12'] = managerModules()['12'];
    assert.equal(r.tick(), 5000);
    const F = pack.req('381494').F;
    assert.deepEqual(F.calls, [['player_size', '{"sendEvent":false}']]);
    assert.equal(F.declineReason, 'player_size');
    assert.ok(!pack.ran().includes('500'), 'a module without both names is never run');
    assert.deepEqual(r.logs, ['Pubs fixes refusées à la source (dont la pub à la pause)']);
    // Checked every 5 s: nothing while it holds, declined again (journal only) after a reset.
    r.tick(); assert.equal(F.calls.length, 1);
    F.declineReason = null;
    assert.equal(r.tick(), 5000);
    assert.equal(F.calls.length, 2);
    assert.equal(r.logs.length, 1);
});

test('client-side ads: a decline by Twitch is kept, a decline that does not take is not retried', () => {
    const turbo = clientAdsRealm();
    const pack = fakeWebpack(managerModules());
    pack.takeOver();
    turbo.window.webpackChunktwitch_twilight = pack.queue;
    pack.req('381494').F.declineReason = 'turbo';
    turbo.run(clientAdsSource);
    turbo.tick();
    assert.deepEqual(pack.req('381494').F.calls, []);
    assert.equal(pack.req('381494').F.declineReason, 'turbo');

    const stuck = clientAdsRealm();
    const other = fakeWebpack(managerModules());
    other.takeOver();
    stuck.window.webpackChunktwitch_twilight = other.queue;
    other.req('381494').F.takes = false;
    stuck.run(clientAdsSource);
    stuck.tick(); stuck.tick();
    assert.equal(other.req('381494').F.calls.length, 1);
    assert.deepEqual(stuck.logs, []);
});

test('client-side ads: an extension registry that throws does not stop the search, the delay slows down after 2 min', () => {
    const r = clientAdsRealm();
    r.window.webpackChunkbroken = { push() { throw new Error('wrapped push'); } };
    // A registry whose push runs the callback without a usable require is tried once, not on every attempt.
    let oddPushes = 0;
    r.window.webpackChunkodd = { push(entry) { oddPushes++; entry[2](() => {}); } };
    const pack = fakeWebpack(managerModules({ needs: '77' }));
    pack.takeOver();
    r.window.webpackChunktwitch_twilight = pack.queue;
    r.run(clientAdsSource);
    let delay;
    for (let i = 0; i < 239; i++) delay = r.tick();
    assert.equal(delay, 10000, 'every 10 s after 240 attempts');
    assert.deepEqual(pack.ran(), []);
    assert.equal(oddPushes, 1);
    pack.req.m['77'] = (e, t, n) => {};
    assert.equal(r.tick(), 5000);
    assert.equal(pack.req('381494').F.declineReason, 'player_size');
});

test('client-side ads: opt-out, other origins, frames and a second copy install nothing more', () => {
    for (const options of [{ storage: { matteo12sa_blockDisplayAds: 'false' } }, { href: 'https://player.twitch.tv/?channel=x' }, { framed: true }]) {
        const r = clientAdsRealm(options);
        r.run(clientAdsSource);
        assert.equal(r.window.fetch, r.pageFetch);
        assert.equal(r.timers.length, 0);
    }
    const twice = clientAdsRealm();
    twice.run(clientAdsSource);
    const installed = twice.window.fetch;
    twice.run(clientAdsSource);
    assert.equal(twice.window.fetch, installed);
    assert.equal(twice.timers.length, 1);
});
