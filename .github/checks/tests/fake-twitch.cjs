'use strict';

// A fake Twitch served by the tests themselves (no request leaves the machine): usher (master playlists), weaver
// (media playlists), the segment servers and GQL (access tokens). Each scenario switches what the servers answer,
// including the failures real Twitch has: a token refused or slow, a backup stream missing, a playlist that starts
// with ads, fMP4 and HEVC channels. Used by live-engine.cjs (the player's worker) and page-player.cjs (the page).
const assert = require('node:assert/strict');

const CHANNEL = 'fixture_channel';
const WEAVER = 'https://video-weaver.fixture.hls.ttvnw.net/v1/playlist/';
const EDGE = 'https://video-edge.fixture.abs.hls.ttvnw.net/v1/segment/';
const USHER = 'https://usher.ttvnw.net/api/channel/hls/' + CHANNEL + '.m3u8?allow_source=true&token=main&sig=fixture';
// Twitch's newer API (/api/v2/), whose master is taken to carry its session fields as #EXT-X-SESSION-DATA lines.
const USHER_V2 = USHER.replace('/api/channel/', '/api/v2/channel/');

function fakeTwitch() {
    // mainAds / backupAds: the live (page) playlist / every backup playlist carries a stitched ad.
    // maf: Twitch's "stream shrinks" marker. unmarked: ad segments under an ad marker the script does not know.
    // backupBehind: the backups number the same moments this much lower (38.1.0); their EXT-X-TWITCH-LIVE-SEQUENCE stays
    //   the page's (Purple B-054). backupSkewMs: added to the backups' dates (up to 1.6 s after stitched breaks, B-057).
    // mainAdsFrom: index of the first ad segment of the live playlist (a midroll at the end of the playlist).
    // adsFirst: the live playlist opens with 2 ad segments, and its LIVE-SEQUENCE numbers the first live one (B-060).
    // fmp4: fMP4 segments with an init map (1 top channel in 5). enhanced: the master offers HEVC 1440p first.
    // fail: what goes wrong. gql[playerType or '*'] = HTTP status, or 'slow' (answered after 7 s, past the 5 s limit);
    //   backupUsher / backupMedia = status for the backups' master / media playlists.
    // backupDelayMs: the backups' media playlists answer this late (a slow CDN, for races between polls).
    // nextMainBody: the next live media playlist is answered with this body instead (a broken answer, once).
    // gql / gqlAuth: player type and Authorization header of each access-token request, in order.
    // usher: each master request, in order ({ v2, backup, serverTime }). serverTime: the SERVER-TIME of the last master
    //   served, which moves on one second per master, as Twitch's clock does between two requests.
    // sessionData: true / false forces the master's form whatever the address (null: the form the address implies).
    const state = {
        mainAds: false, backupAds: false, maf: false, unmarked: false, backupBehind: 0, backupSkewMs: 0, mainAdsFrom: 0,
        adsFirst: false, fmp4: false, enhanced: false, fail: { gql: {}, backupUsher: 0, backupMedia: 0 }, backupDelayMs: 0, nextMainBody: null,
        seq: 1000, gql: [], gqlAuth: [], usher: [], serverTime: '1795990000.000', sessionData: null, served: {}, unknown: []
    };
    // Moment n of the stream starts at date(n): 2 s segments.
    const date = n => new Date(Date.UTC(2026, 10, 29, 12, 0, 0) + n * 2000).toISOString();
    const variant = (kind, name, resolution, codecs, bandwidth) => [
        '#EXT-X-MEDIA:TYPE=VIDEO,GROUP-ID="' + name + '",NAME="' + name + '",AUTOSELECT=YES,DEFAULT=YES',
        '#EXT-X-STREAM-INF:BANDWIDTH=' + bandwidth + ',RESOLUTION=' + resolution + ',CODECS="' + codecs + '",VIDEO="' + name + '",FRAME-RATE=60.000',
        WEAVER + kind + '-' + name + '.m3u8'];
    // Twitch's session fields, in one of two forms: one #EXT-X-TWITCH-INFO line (what an anonymous request to
    // /api/channel/hls/ got on 2 Dec 2026: observed) or one #EXT-X-SESSION-DATA line per field (captured by ryanbr on
    // 1 Dec 2026, address not said). Which address serves the newer form is assumed: /api/v2/, the address the engine
    // (like ryanbr's) reads it from (V2API). state.sessionData forces a form, for the case not seen yet.
    const master = (kind, v2) => {
        state.serverTime = (Number(state.serverTime) + 1).toFixed(3);
        const fields = [['NODE', 'video-edge-fixture'], ['SERVER-TIME', state.serverTime], ['USER-IP', '0.0.0.0'], ['CLUSTER', 'fixture']];
        return ['#EXTM3U',
            ...((state.sessionData ?? v2) ? fields.map(([id, value]) => '#EXT-X-SESSION-DATA:DATA-ID="' + id + '",VALUE="' + value + '"')
                : ['#EXT-X-TWITCH-INFO:' + fields.map(([id, value]) => id + '="' + value + '"').join(',')]),
            ...(state.enhanced ? variant(kind, '1440p60', '2560x1440', 'hev1.1.6.L150.B0,mp4a.40.2', 9000000) : []),
            ...variant(kind, 'chunked', '1920x1080', 'avc1.64002A,mp4a.40.2', 6000000),
            ...variant(kind, '720p60', '1280x720', 'avc1.4D401F,mp4a.40.2', 3000000), ''].join('\n');
    };
    const media = ({ ads = false, behind = 0, skewMs = 0, adsFrom = 0, adsFirst = false } = {}) => {
        const count = 4;
        const adSegment = k => ads && (adsFirst ? k < 2 : k >= adsFrom) || (state.unmarked && !ads && k >= 2);
        const firstLive = [...Array(count).keys()].find(k => !adSegment(k)) ?? 0;
        const ext = state.fmp4 ? '.mp4' : '.ts';
        // The lines a real live playlist carries (measured 2 Dec 2026 with outils-test-twitch\sondes\probe-master-format.cjs),
        // with fictional values: Twitch's trigger marker is in every playlist and must never be read as an ad.
        const lines = ['#EXTM3U', '#EXT-X-VERSION:' + (state.fmp4 ? 6 : 3), '#EXT-X-TARGETDURATION:6',
            '#EXT-X-MEDIA-SEQUENCE:' + (state.seq - behind),
            '#EXT-X-TWITCH-LIVE-SEQUENCE:' + (state.seq + (adsFirst ? firstLive : 0)),
            '#EXT-X-TWITCH-ELAPSED-SECS:' + (state.seq * 2) + '.000',
            '#EXT-X-DATERANGE:ID="playlist-creation-' + state.seq + '",CLASS="timestamp",START-DATE="' + date(state.seq) + '",END-ON-NEXT=YES,X-SERVER-TIME="1795990000.00"',
            '#EXT-X-DATERANGE:ID="source-' + state.seq + '",CLASS="twitch-stream-source",START-DATE="' + date(state.seq) + '",END-ON-NEXT=YES,X-TV-TWITCH-STREAM-SOURCE="live"',
            '#EXT-X-DATERANGE:ID="trigger-' + state.seq + '",CLASS="twitch-trigger",START-DATE="' + date(state.seq) + '",END-ON-NEXT=YES,X-TV-TWITCH-TRIGGER-URL="https://video-weaver.fixture.hls.ttvnw.net/trigger/fixture"'];
        if (state.fmp4) lines.push('#EXT-X-MAP:URI="' + EDGE + 'init-0.mp4"');
        if (ads) {
            lines.push('#EXT-X-DATERANGE:ID="stitched-ad-' + state.seq + '",CLASS="twitch-stitched-ad",START-DATE="' + date(state.seq) + '",DURATION=30.000,' +
                'X-TV-TWITCH-AD-POD-LENGTH="1",X-TV-TWITCH-AD-POD-POSITION="0",X-TV-TWITCH-AD-ROLL-TYPE="' + (adsFirst ? 'PREROLL' : 'MIDROLL') + '",X-TV-TWITCH-AD-AD-SESSION-ID="fixture"');
        }
        if (state.maf) {
            lines.push('#EXT-X-DATERANGE:ID="maf-ad-' + state.seq + '",CLASS="twitch-maf-ad",START-DATE="' + date(state.seq) + '",PLANNED-DURATION=60.000,END-ON-NEXT=YES,X-TTV-MAF-AD-PRIMARY-POD="6"');
        }
        if (state.unmarked && !ads) {
            lines.push('#EXT-X-DATERANGE:ID="renamed-' + state.seq + '",CLASS="twitch-renamed-ad",START-DATE="' + date(state.seq) + '",DURATION=30.000');
        }
        for (let k = 0; k < count; k++) {
            const ad = adSegment(k);
            lines.push('#EXT-X-PROGRAM-DATE-TIME:' + new Date(Date.parse(date(state.seq + k)) + skewMs).toISOString());
            lines.push(ad ? '#EXTINF:2.000,Amazon|fixture' : '#EXTINF:2.000,live');
            lines.push(EDGE + (ad ? 'ad-' : 'live-') + (state.seq + k) + ext);
        }
        // Low latency: the next two segments, announced ahead. The player fetches them before they are listed, so during
        // a break they are ad segments too.
        for (let k = count; k < count + 2; k++) {
            lines.push('#EXT-X-TWITCH-PREFETCH:' + EDGE + (adSegment(count - 1) ? 'ad-' : 'live-') + (state.seq + k) + ext);
        }
        return lines.join('\n') + '\n';
    };
    // Media playlists the engine never registered (38.1.0): a stray live one and a VOD, both with an ad, and the
    // variants of a mini-player (picture-by-picture) master.
    const untrackedMedia = name => name === 'vod' ? media({ ads: true }) + '#EXT-X-ENDLIST\n' : media({ ads: true });
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    async function handle(route) {
        const request = route.request();
        const url = new URL(request.url());
        const reply = (body, contentType = 'application/vnd.apple.mpegurl', status = 200) =>
            route.fulfill({ status, contentType, body, headers: { 'Access-Control-Allow-Origin': '*' } }).catch(() => {});
        if (request.isNavigationRequest()) return reply(handle.page || '<!doctype html><title>Fake Twitch</title>', 'text/html');
        if (url.hostname === 'usher.ttvnw.net') {
            const v2 = url.pathname.startsWith('/api/v2/');
            if (url.searchParams.get('player_type') === 'picture-by-picture') return reply(master('pbyp', v2));
            const backup = (url.searchParams.get('token') || '').startsWith('backup-');
            const asked = { v2, backup };
            state.usher.push(asked);
            if (backup && state.fail.backupUsher) return reply('', 'text/plain', state.fail.backupUsher);
            const body = master(backup ? 'backup' : 'main', v2);
            asked.serverTime = state.serverTime;
            return reply(body);
        }
        if (url.href.startsWith(WEAVER)) {
            const untracked = url.pathname.match(/\/(stray|vod|pbyp)-/)?.[1];
            if (untracked) return reply(untrackedMedia(untracked));
            const backup = url.pathname.includes('/backup-');
            if (backup && state.fail.backupMedia) return reply('', 'text/plain', state.fail.backupMedia);
            if (!backup && state.nextMainBody !== null) { const body = state.nextMainBody; state.nextMainBody = null; return reply(body); }
            state.seq += 1;
            const body = backup ? media({ ads: state.backupAds, behind: state.backupBehind, skewMs: state.backupSkewMs })
                : media({ ads: state.mainAds, adsFrom: state.mainAdsFrom, adsFirst: state.adsFirst });
            state.served[url.href] = body;
            if (backup && state.backupDelayMs) await wait(state.backupDelayMs);
            return reply(body);
        }
        if (url.hostname === 'gql.twitch.tv') {
            let playerType = '';
            try { playerType = JSON.parse(request.postData() || '{}')?.variables?.playerType || ''; } catch {}
            state.gql.push(playerType);
            state.gqlAuth.push(request.headers()['authorization'] || '');
            const failure = state.fail.gql[playerType] ?? state.fail.gql['*'];
            if (failure === 'slow') await wait(7000);
            else if (failure === 204) return reply('', 'application/json', 204);
            else if (failure) return reply('{"error":"fixture"}', 'application/json', failure);
            return reply(JSON.stringify({ data: { streamPlaybackAccessToken: { value: 'backup-' + playerType, signature: 'fixture' } } }), 'application/json');
        }
        if (url.href.startsWith(EDGE)) return reply('', url.pathname.endsWith('.mp4') ? 'video/mp4' : 'video/mp2t');
        state.unknown.push(url.origin + url.pathname);
        return reply('', 'text/plain', 404);
    }
    return { state, handle };
}

// The fake player worker, created from a blob URL as Twitch does, so the script's Worker hook rebuilds it with the
// engine. It plays the player's part: reads the master playlist, then fetches the media playlist on each poll (one,
// several at once, or on a timer), downloads segments on demand, and can post a message to the page as the engine would.
const fakeWorkerCode = `
const master = async () => {
    if (!self.mediaUrl) {
        const text = await (await fetch(self.usherUrl || ${JSON.stringify(USHER)})).text();
        self.mediaUrl = text.split('\\n').find(line => line.startsWith('https://') && line.includes(self.variant || '-chunked.'));
    }
    return self.mediaUrl;
};
const pollOnce = async () => {
    const url = await master();
    const text = await (await fetch(url)).text();
    return { key: 'fixture-playlist', url, text };
};
self.addEventListener('message', async (event) => {
    const data = event.data || {};
    // Each answer carries the number of the request it answers: a slow poll the test did not wait for cannot answer the
    // next one.
    const postMessage = message => self.postMessage(Object.assign(message, { id: data.id }));
    if (data.key === 'fixture-segments') {
        const out = [];
        for (const url of data.urls) {
            try {
                const response = await fetch(url);
                const body = await response.blob();
                out.push({ url, type: response.headers.get('content-type') || body.type, size: body.size });
            } catch (err) {
                out.push({ url, type: 'error: ' + String(err && err.message || err), size: 0 });
            }
        }
        postMessage({ key: 'fixture-segments', out });
    } else if (data.key === 'fixture-fetch') {
        try {
            postMessage({ key: 'fixture-fetched', text: await (await fetch(data.url)).text() });
        } catch (err) {
            postMessage({ key: 'fixture-error', text: String(err && err.message || err) });
        }
    } else if (data.key === 'fixture-poll') {
        try { postMessage(await pollOnce()); } catch (err) { postMessage({ key: 'fixture-error', text: String(err && err.message || err) }); }
    } else if (data.key === 'fixture-poll-many') {
        // Polls that overlap, as when a backup search outlasts the player's next poll.
        const settled = await Promise.allSettled(Array.from({ length: data.count }, () => pollOnce()));
        postMessage({ key: 'fixture-polled', results: settled.map(s => s.status === 'fulfilled' ? s.value.text : 'error: ' + s.reason) });
    } else if (data.key === 'fixture-autopoll') {
        clearInterval(self.autoPoll);
        if (data.ms) self.autoPoll = setInterval(() => { pollOnce().catch(() => {}); }, data.ms);
    } else if (data.key === 'fixture-use') {
        // The variant the player plays (e.g. the HEVC one of an enhanced channel) and the master address it asks, read
        // on the next poll. Each one is changed only when given: choosing the address keeps the variant.
        if ('variant' in data) self.variant = data.variant;
        if ('usher' in data) self.usherUrl = data.usher;
        self.mediaUrl = null;
        postMessage({ key: 'fixture-used' });
    } else if (data.key === 'fixture-throw') {
        // Twitch's WASM player throwing inside its worker (field logs: "RuntimeError: index out of bounds"): the page
        // gets an error event on the Worker, while this worker may well keep polling.
        setTimeout(() => { throw new Error('RuntimeError: index out of bounds (fixture)'); }, 0);
    } else if (data.key === 'fixture-post') {
        self.postMessage(data.message);
    }
});`;

const segments = text => text.split('\n').filter(l => l.startsWith('https://'));
// The segments announced ahead (#EXT-X-TWITCH-PREFETCH), which the player fetches too.
const prefetches = text => text.split('\n').filter(l => l.startsWith('#EXT-X-TWITCH-PREFETCH:')).map(l => l.slice('#EXT-X-TWITCH-PREFETCH:'.length).trim());
const allLive = text => segments(text).length > 0 && segments(text).every(s => s.includes('/live-'));
const sequenceOf = (text, tag = 'MEDIA-SEQUENCE') => Number(text.match(new RegExp('#EXT-X-' + tag + ':(\\d+)'))?.[1]);
// The backup body the fake served for a playlist the player received (same segments).
const servedBackupFor = (twitch, text) => Object.entries(twitch.state.served)
    .find(([url, body]) => url.includes('/backup-') && segments(body).join() === segments(text).join())?.[1];

// A page of the fake Twitch with the userscript. before: scripts run before it (another vaft, a hidden tab...);
// page: the HTML of the channel page (default: empty), whose own script may build a fake player; worker: create the
// fake player worker from the test (live-engine) instead of the page (page-player).
async function openFakeTwitch(browser, script, { storage = {}, before = [], page: html = null, worker = true } = {}) {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const twitch = fakeTwitch();
    twitch.handle.page = html;
    await context.route('**/*', twitch.handle);
    await context.addInitScript(values => { for (const [k, v] of Object.entries(values)) localStorage.setItem(k, v); }, storage);
    for (const content of before) await context.addInitScript({ content });
    await context.addInitScript({ content: script });
    const page = await context.newPage();
    // Console text is "%cMATTEO12SA%c %s <tag style> <line style> <text>": the text is the last argument.
    const consoleLines = [];
    const waiters = [];
    page.on('console', async m => {
        if (!m.text().startsWith('%cMATTEO12SA%c %s')) return;
        const args = m.args();
        let line;
        try { line = String(await args[args.length - 1].jsonValue()); } catch { return; }
        consoleLines.push(line);
        for (const w of [...waiters]) if (w.pattern.test(line)) { waiters.splice(waiters.indexOf(w), 1); w.resolve(true); }
    });
    const pageErrors = [];
    page.on('pageerror', e => pageErrors.push(e.message));
    await page.goto('https://www.twitch.tv/' + CHANNEL);
    if (worker) {
        await page.evaluate(code => {
            const w = new Worker(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
            window.__fixture = { worker: w, messages: [] };
            w.addEventListener('message', e => window.__fixture.messages.push(e.data));
        }, fakeWorkerCode);
    }
    await page.waitForFunction(() => window.__fixture && window.__fixture.worker);
    const ask = (message, answers, ms = 15000) => page.evaluate(({ message, answers, ms }) => new Promise(resolve => {
        const { worker } = window.__fixture;
        // Only the answer to this request: one the test did not wait for (a slow poll) may arrive meanwhile.
        const id = window.__fixture.asked = (window.__fixture.asked || 0) + 1;
        const done = e => {
            if (!answers.includes(e.data?.key) || e.data.id !== id) return;
            worker.removeEventListener('message', done);
            resolve(e.data);
        };
        worker.addEventListener('message', done);
        worker.postMessage(Object.assign({}, message, { id }));
        // A worker the engine broke never answers: give up with an answer the checks can report.
        setTimeout(() => { worker.removeEventListener('message', done); resolve({ key: 'fixture-timeout', text: 'no answer from the player worker in ' + ms / 1000 + ' s', out: [] }); }, ms);
    }), { message, answers, ms });
    const fake = {
        twitch, page, context, consoleLines, pageErrors, ask,
        poll: (ms) => ask({ key: 'fixture-poll' }, ['fixture-playlist', 'fixture-error'], ms),
        pollMany: count => ask({ key: 'fixture-poll-many', count }, ['fixture-polled']),
        useVariant: variant => ask({ key: 'fixture-use', variant }, ['fixture-used']),
        // The master address the player asks from the next poll on (USHER_V2: Twitch's newer API).
        useMaster: usher => ask({ key: 'fixture-use', usher }, ['fixture-used']),
        autoPoll: ms => page.evaluate(ms => window.__fixture.worker.postMessage({ key: 'fixture-autopoll', ms }), ms),
        // Twitch's WASM player throwing inside its worker: the page gets an error event, the worker keeps running.
        throwInWorker: () => page.evaluate(() => window.__fixture.worker.postMessage({ key: 'fixture-throw' })),
        // As if the engine had sent this message to the page.
        postAsEngine: message => page.evaluate(message => window.__fixture.worker.postMessage({ key: 'fixture-post', message }), message),
        // A request of the player worker for any URL (38.1.0: playlists the engine never registered).
        fetchText: url => ask({ key: 'fixture-fetch', url }, ['fixture-fetched', 'fixture-error']),
        // What the player gets for each segment: the server's answer, or the engine's blank video for an ad segment.
        download: async urls => (await ask({ key: 'fixture-segments', urls }, ['fixture-segments'])).out,
        // Messages the engine sent to the page, from the given index on (each phase looks at its own).
        messages: (from = 0) => page.evaluate(from => window.__fixture.messages.slice(from)
            .filter(m => !String(m?.key).startsWith('fixture-')).map(m => ({ key: m.key, hasAds: m.hasAds, kind: m.kind, allBackupsAdLaden: m.allBackupsAdLaden, isStrippingAdSegments: m.isStrippingAdSegments })), from),
        messageCount: () => page.evaluate(() => window.__fixture.messages.length),
        pause: ms => page.waitForTimeout(ms),
        // Console lines arrive asynchronously: resolves true when one matches, false after the delay.
        waitForLine: (pattern, ms = 3000) => consoleLines.some(l => pattern.test(l)) ? Promise.resolve(true) : new Promise(resolve => {
            const waiter = { pattern, resolve };
            waiters.push(waiter);
            setTimeout(() => { const i = waiters.indexOf(waiter); if (i !== -1) { waiters.splice(i, 1); resolve(false); } }, ms);
        }),
        expectLine: async (pattern, ms) => assert.ok(await fake.waitForLine(pattern, ms), 'console line ' + pattern + ' expected; console:\n' + consoleLines.join('\n')),
        // Polls like the player until the engine asks for the end-of-break reload (null after 20 polls).
        pollUntilBreakEnds: async () => {
            const from = await fake.messageCount();
            for (let i = 0; i < 20; i++) {
                await fake.pause(400);
                await fake.poll();
                if ((await fake.messages(from)).some(m => m.key === 'ReloadPlayer')) return from;
            }
            return null;
        },
        // The engine's own state in the player's worker (its top-level names), for the memory checks.
        inWorker: async fn => {
            const worker = page.workers().find(w => w.url().startsWith('blob:'));
            return worker ? worker.evaluate(fn) : undefined;
        },
        close: () => context.close()
    };
    return fake;
}

module.exports = { CHANNEL, WEAVER, USHER, USHER_V2, fakeWorkerCode, openFakeTwitch, segments, prefetches, allLive, sequenceOf, servedBackupFor };
