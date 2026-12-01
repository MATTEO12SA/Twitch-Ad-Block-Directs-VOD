'use strict';

// Live engine, end to end, against a fake Twitch served by the test itself (no request leaves the machine).
// The page creates a player worker from a blob URL as Twitch does; the userscript's Worker hook rebuilds it with the
// engine's code, so everything the real worker carries (serialized functions, options, message relay) runs here.
// The fake worker plays the player's part: it reads the master playlist, then polls the media playlist and posts
// back what it received, and downloads segments on demand. Each phase changes what the fake servers answer: clean
// live, a stitched ad, a backup stream with or without ads, a "stream shrinks" marker.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { source, loadChromium, testBrowsers } = require('./helpers.cjs');
const chromium = loadChromium();
// VAFT_TEST_SCRIPT runs the same checks on another version of the script (e.g. an older release).
const script = process.env.VAFT_TEST_SCRIPT ? fs.readFileSync(process.env.VAFT_TEST_SCRIPT, 'utf8') : source;

const CHANNEL = 'fixture_channel';
const WEAVER = 'https://video-weaver.fixture.hls.ttvnw.net/v1/playlist/';
const EDGE = 'https://video-edge.fixture.abs.hls.ttvnw.net/v1/segment/';

// Fake Twitch: what each server answers, switched by the test between phases.
function fakeTwitch() {
    // served: last body per media playlist URL (the main one the player polls, and the backups the engine reads).
    // unmarked: ad segments in the live playlist without any known ad marker (a marker Twitch would have renamed).
    // backupBehind: the backup playlists number the same moments this much lower than the live one (38.1.0); their
    // EXT-X-TWITCH-LIVE-SEQUENCE stays the same on every token (Purple B-054). backupSkewMs: added to the backups' dates
    // (38.1.1: the page dates a segment up to 1.6 s apart from the backups after stitched breaks, B-057).
    // mainAdsFrom: the ad segments of the live playlist start at this index (a midroll at the end of the playlist).
    const state = { mainAds: false, backupAds: false, maf: false, unmarked: false, backupBehind: 0, backupSkewMs: 0, mainAdsFrom: 0, seq: 1000, gql: [], served: {}, unknown: [] };
    // Segment n of the stream starts at now(n): 2 s segments, the date the playlists give for each one.
    const now = (k = 0) => new Date(Date.UTC(2026, 10, 29, 12, 0, 0) + (state.seq + k) * 2000).toISOString();
    const master = kind => ['#EXTM3U',
        '#EXT-X-TWITCH-INFO:NODE="fixture",SERVER-TIME="1795990000.000",USER-IP="0.0.0.0"',
        '#EXT-X-MEDIA:TYPE=VIDEO,GROUP-ID="chunked",NAME="1080p60 (source)",AUTOSELECT=YES,DEFAULT=YES',
        '#EXT-X-STREAM-INF:BANDWIDTH=6000000,RESOLUTION=1920x1080,CODECS="avc1.64002A,mp4a.40.2",VIDEO="chunked",FRAME-RATE=60.000',
        WEAVER + kind + '-chunked.m3u8',
        '#EXT-X-MEDIA:TYPE=VIDEO,GROUP-ID="720p60",NAME="720p60",AUTOSELECT=YES,DEFAULT=YES',
        '#EXT-X-STREAM-INF:BANDWIDTH=3000000,RESOLUTION=1280x720,CODECS="avc1.4D401F,mp4a.40.2",VIDEO="720p60",FRAME-RATE=60.000',
        WEAVER + kind + '-720p60.m3u8', ''].join('\n');
    const media = (withAds, { behind = 0, skewMs = 0, adsFrom = 0 } = {}) => {
        const lines = ['#EXTM3U', '#EXT-X-VERSION:3', '#EXT-X-TARGETDURATION:6', '#EXT-X-MEDIA-SEQUENCE:' + (state.seq - behind),
            '#EXT-X-TWITCH-LIVE-SEQUENCE:' + state.seq,
            '#EXT-X-DATERANGE:ID="source-' + state.seq + '",CLASS="twitch-stream-source",START-DATE="' + now() + '",END-ON-NEXT=YES,X-TV-TWITCH-STREAM-SOURCE="live"'];
        if (withAds) {
            lines.push('#EXT-X-DATERANGE:ID="stitched-ad-' + state.seq + '",CLASS="twitch-stitched-ad",START-DATE="' + now() + '",DURATION=30.000,' +
                'X-TV-TWITCH-AD-POD-LENGTH="1",X-TV-TWITCH-AD-POD-POSITION="0",X-TV-TWITCH-AD-ROLL-TYPE="PREROLL",X-TV-TWITCH-AD-AD-SESSION-ID="fixture"');
        }
        if (state.maf) {
            lines.push('#EXT-X-DATERANGE:ID="maf-ad-' + state.seq + '",CLASS="twitch-maf-ad",START-DATE="' + now() + '",PLANNED-DURATION=60.000,END-ON-NEXT=YES,X-TTV-MAF-AD-PRIMARY-POD="6"');
        }
        if (state.unmarked && !withAds) {
            lines.push('#EXT-X-DATERANGE:ID="renamed-' + state.seq + '",CLASS="twitch-renamed-ad",START-DATE="' + now() + '",DURATION=30.000');
        }
        for (let k = 0; k < 4; k++) {
            const ad = (withAds && k >= adsFrom) || (state.unmarked && k >= 2);
            lines.push('#EXT-X-PROGRAM-DATE-TIME:' + new Date(Date.parse(now(k)) + skewMs).toISOString());
            lines.push(ad ? '#EXTINF:2.000,Amazon|fixture' : '#EXTINF:2.000,live');
            lines.push(EDGE + (ad ? 'ad-' : 'live-') + (state.seq + k) + '.ts');
        }
        return lines.join('\n') + '\n';
    };
    // Media playlists the engine never registered (38.1.0): a stray live one and a VOD, both with an ad, and the
    // variants of a mini-player (picture-by-picture) master.
    const untrackedMedia = name => name === 'vod' ? media(true) + '#EXT-X-ENDLIST\n' : media(true);
    async function handle(route) {
        const request = route.request();
        const url = new URL(request.url());
        const reply = (body, contentType = 'application/vnd.apple.mpegurl', status = 200) =>
            route.fulfill({ status, contentType, body, headers: { 'Access-Control-Allow-Origin': '*' } });
        if (request.isNavigationRequest()) return reply('<!doctype html><title>Fake Twitch</title>', 'text/html');
        if (url.hostname === 'usher.ttvnw.net') {
            if (url.searchParams.get('player_type') === 'picture-by-picture') return reply(master('pbyp'));
            const backup = (url.searchParams.get('token') || '').startsWith('backup-');
            return reply(master(backup ? 'backup' : 'main'));
        }
        if (url.href.startsWith(WEAVER)) {
            const untracked = url.pathname.match(/\/(stray|vod|pbyp)-/)?.[1];
            if (untracked) return reply(untrackedMedia(untracked));
            const backup = url.pathname.includes('/backup-');
            state.seq += 1;
            const body = backup ? media(state.backupAds, { behind: state.backupBehind, skewMs: state.backupSkewMs })
                : media(state.mainAds, { adsFrom: state.mainAdsFrom });
            state.served[url.href] = body;
            return reply(body);
        }
        if (url.hostname === 'gql.twitch.tv') {
            let playerType = '';
            try { playerType = JSON.parse(request.postData() || '{}')?.variables?.playerType || ''; } catch {}
            state.gql.push(playerType);
            return reply(JSON.stringify({ data: { streamPlaybackAccessToken: { value: 'backup-' + playerType, signature: 'fixture' } } }), 'application/json');
        }
        if (url.href.startsWith(EDGE)) return reply('', 'video/mp2t');
        state.unknown.push(url.origin + url.pathname);
        return reply('', 'text/plain', 404);
    }
    return { state, handle };
}

// The fake player worker: reads the master playlist once, then fetches the media playlist on each 'poll', and
// downloads segments on demand to see what the player would really get for each one.
const fakeWorkerCode = `
self.addEventListener('message', async (event) => {
    if (event.data && event.data.key === 'fixture-segments') {
        const out = [];
        for (const url of event.data.urls) {
            try {
                const response = await fetch(url);
                const body = await response.blob();
                out.push({ url, type: response.headers.get('content-type') || body.type, size: body.size });
            } catch (err) {
                out.push({ url, type: 'error: ' + String(err && err.message || err), size: 0 });
            }
        }
        postMessage({ key: 'fixture-segments', out });
        return;
    }
    if (event.data && event.data.key === 'fixture-fetch') {
        try {
            postMessage({ key: 'fixture-fetched', text: await (await fetch(event.data.url)).text() });
        } catch (err) {
            postMessage({ key: 'fixture-error', text: String(err && err.message || err) });
        }
        return;
    }
    if (!event.data || event.data.key !== 'fixture-poll') return;
    try {
        if (!self.mediaUrl) {
            const master = await (await fetch('https://usher.ttvnw.net/api/channel/hls/${CHANNEL}.m3u8?allow_source=true&token=main&sig=fixture')).text();
            self.mediaUrl = master.split('\\n').find(line => line.startsWith('https://'));
        }
        const text = await (await fetch(self.mediaUrl)).text();
        postMessage({ key: 'fixture-playlist', url: self.mediaUrl, text });
    } catch (err) {
        postMessage({ key: 'fixture-error', text: String(err && err.message || err) });
    }
});`;

const segments = text => text.split('\n').filter(l => l.startsWith('https://'));
const allLive = text => segments(text).length > 0 && segments(text).every(s => s.includes('/live-'));
const sequenceOf = (text, tag = 'MEDIA-SEQUENCE') => Number(text.match(new RegExp('#EXT-X-' + tag + ':(\\d+)'))?.[1]);
// The backup body the fake served for a playlist the player received (same segments).
const servedBackupFor = (twitch, text) => Object.entries(twitch.state.served)
    .find(([url, body]) => url.includes('/backup-') && segments(body).join() === segments(text).join())?.[1];

// A page of the fake Twitch with the userscript, its fake player worker, and helpers to drive and read it.
async function openFakeTwitch(browser, storage = {}) {
    const context = await browser.newContext({ serviceWorkers: 'block' });
    const twitch = fakeTwitch();
    await context.route('**/*', twitch.handle);
    await context.addInitScript(values => { for (const [k, v] of Object.entries(values)) localStorage.setItem(k, v); }, storage);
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
    await page.evaluate(code => {
        const worker = new Worker(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
        window.__fixture = { worker, messages: [] };
        worker.addEventListener('message', e => window.__fixture.messages.push(e.data));
    }, fakeWorkerCode);
    const ask = (message, answers) => page.evaluate(({ message, answers }) => new Promise(resolve => {
        const { worker } = window.__fixture;
        const done = e => {
            if (!answers.includes(e.data?.key)) return;
            worker.removeEventListener('message', done);
            resolve(e.data);
        };
        worker.addEventListener('message', done);
        worker.postMessage(message);
        // A worker the engine broke never answers: give up after 15 s with an answer the checks can report.
        setTimeout(() => { worker.removeEventListener('message', done); resolve({ key: 'fixture-timeout', text: 'no answer from the player worker in 15 s', out: [] }); }, 15000);
    }), { message, answers });
    const fake = {
        twitch, page, context, consoleLines, pageErrors,
        poll: () => ask({ key: 'fixture-poll' }, ['fixture-playlist', 'fixture-error']),
        // A request of the player worker for any URL (38.1.0: playlists the engine never registered).
        fetchText: url => ask({ key: 'fixture-fetch', url }, ['fixture-fetched', 'fixture-error']),
        // What the player gets for each segment: the server's answer, or the engine's blank video for an ad segment.
        download: async urls => (await ask({ key: 'fixture-segments', urls }, ['fixture-segments'])).out,
        // Messages the engine sent to the page, from the given index on (each phase looks at its own).
        messages: (from = 0) => page.evaluate(from => window.__fixture.messages.slice(from)
            .filter(m => !String(m?.key).startsWith('fixture-')).map(m => ({ key: m.key, hasAds: m.hasAds, kind: m.kind, allBackupsAdLaden: m.allBackupsAdLaden })), from),
        messageCount: () => page.evaluate(() => window.__fixture.messages.length),
        pause: ms => page.waitForTimeout(ms),
        // Console lines arrive asynchronously: resolves true when one matches, false after the delay.
        waitForLine: (pattern, ms = 3000) => consoleLines.some(l => pattern.test(l)) ? Promise.resolve(true) : new Promise(resolve => {
            const waiter = { pattern, resolve };
            waiters.push(waiter);
            setTimeout(() => { const i = waiters.indexOf(waiter); if (i !== -1) { waiters.splice(i, 1); resolve(false); } }, ms);
        }),
        expectLine: async pattern => assert.ok(await fake.waitForLine(pattern), 'console line ' + pattern + ' expected; console:\n' + consoleLines.join('\n')),
        // Polls like the player until the engine asks for the end-of-break reload (null after 20 polls).
        pollUntilBreakEnds: async () => {
            const from = await fake.messageCount();
            for (let i = 0; i < 20; i++) {
                await fake.pause(400);
                await fake.poll();
                if ((await fake.messages(from)).some(m => m.key === 'ReloadPlayer')) return from;
            }
            return null;
        }
    };
    return fake;
}

for (const [name, executablePath] of testBrowsers({ firstOnly: true })) {
    test(`${name}: live engine against a fake Twitch`, { timeout: 180000 }, async t => {
        const browser = await chromium.launch({ executablePath, headless: true });
        t.after(() => browser.close());
        const fake = await openFakeTwitch(browser);
        const { twitch } = fake;

        await t.test('the worker is rebuilt with the engine, and a clean live playlist reaches the player as served', async () => {
            const first = await fake.poll();
            assert.equal(first.key, 'fixture-playlist', first.text);
            assert.equal(first.text, twitch.state.served[first.url]);
            assert.ok(allLive(first.text));
            const second = await fake.poll();
            assert.equal(second.text, twitch.state.served[second.url]);
            // Nothing says ad, nothing reloads the player.
            const sent = await fake.messages();
            assert.ok(!sent.some(m => m.hasAds === true || m.key === 'ReloadPlayer'), JSON.stringify(sent));
            assert.ok((await fake.download(segments(second.text))).every(s => s.type === 'video/mp2t'), 'live segments come from the server');
            assert.deepEqual(fake.pageErrors, []);
        });

        await t.test('a stitched ad is replaced by a clean backup stream, with the banner and the console lines', async () => {
            twitch.state.mainAds = true;
            const during = await fake.poll();
            assert.equal(during.key, 'fixture-playlist', during.text);
            assert.ok(allLive(during.text), 'no ad segment reaches the player:\n' + during.text);
            assert.doesNotMatch(during.text, /twitch-stitched-ad/);
            assert.ok(twitch.state.gql.length > 0, 'a backup access token was asked through the page');
            assert.ok((await fake.messages()).some(m => m.key === 'UpdateAdBlockBanner' && m.hasAds === true));
            await fake.expectLine(/^Pub détectée sur fixture_channel/);
            await fake.expectLine(/^Pub bloquée, flux de secours : /);
            // The player keeps polling during the break (every 2 s on Twitch; quicker here).
            for (let i = 0; i < 3; i++) {
                await fake.pause(300);
                assert.ok(allLive((await fake.poll()).text), 'still no ad segment on poll ' + (i + 2));
            }
        });

        await t.test('the end of the ad is noticed: player reload asked, banner off, console line', async () => {
            twitch.state.mainAds = false;
            const from = await fake.pollUntilBreakEnds();
            assert.notEqual(from, null, 'a player reload is asked at break end');
            assert.ok((await fake.messages(from)).some(m => m.key === 'UpdateAdBlockBanner' && m.hasAds === false), 'banner switched off');
            await fake.expectLine(/^Fin de la pub/);
        });

        await t.test('a backup numbered below the live stream is renumbered onto it by the live sequence, the same way on every poll', async () => {
            await fake.pause(1600);
            // A midroll that starts after 2 live segments; the backups number the stream 10 lower and date it 1.6 s later
            // (by date, 38.1.0 gave them one number too many).
            twitch.state.backupBehind = 10;
            twitch.state.backupSkewMs = 1600;
            twitch.state.mainAdsFrom = 2;
            twitch.state.mainAds = true;
            try {
                for (let i = 0; i < 3; i++) {
                    if (i) await fake.pause(300);
                    const during = await fake.poll();
                    assert.ok(allLive(during.text), 'still the clean backup:\n' + during.text);
                    const served = servedBackupFor(twitch, during.text);
                    assert.ok(served, 'the backup the player got was served by the fake');
                    // The fake numbers the backup 10 lower for the same moments: the player gets the live numbering back.
                    assert.equal(sequenceOf(during.text), sequenceOf(served) + 10, 'poll ' + (i + 1) + ':\n' + during.text);
                    // Twitch's live sequence is already the page's: it stays as served (38.1.0 moved it too).
                    assert.equal(sequenceOf(during.text, 'TWITCH-LIVE-SEQUENCE'), sequenceOf(served, 'TWITCH-LIVE-SEQUENCE'));
                }
            } finally {
                twitch.state.mainAds = false;
                twitch.state.backupBehind = 0;
                twitch.state.backupSkewMs = 0;
                twitch.state.mainAdsFrom = 0;
                await fake.pollUntilBreakEnds();
            }
        });

        await t.test('when every backup also has ads: blank video for each ad segment, sessions kept, no reload mid-break', async () => {
            // Past the 1.5 s that follow a player reload, when the engine only probes one backup type.
            await fake.pause(1600);
            const from = await fake.messageCount();
            twitch.state.mainAds = true;
            twitch.state.backupAds = true;
            try {
                // The first polls may still try backups; the check is on what the player downloads.
                let withAds = null;
                for (let i = 0; i < 6 && !withAds; i++) {
                    const during = await fake.poll();
                    if (segments(during.text).some(s => s.includes('/ad-'))) withAds = during;
                    else await fake.pause(400);
                }
                assert.ok(withAds, 'the playlist lists the ad segments once no backup is clean');
                const got = await fake.download(segments(withAds.text));
                const ads = got.filter(s => s.url.includes('/ad-'));
                assert.ok(ads.every(s => s.type === 'video/mp4' && s.size > 0), 'every ad segment is replaced:\n' + JSON.stringify(ads));
                assert.ok(got.filter(s => s.url.includes('/live-')).every(s => s.type === 'video/mp2t'), 'live segments still come from the server');
                await fake.expectLine(/^Aucun flux de secours sans pub/);
                // 38.1.0: the ad-laden sessions are kept, so the next polls ask for no new access token (each new
                // one would start its own preroll), and no reload is asked while every type carries ads.
                const tokensAfterFirstPolls = twitch.state.gql.length;
                for (let i = 0; i < 3; i++) {
                    await fake.pause(300);
                    assert.ok(segments((await fake.poll()).text).length > 0);
                }
                assert.equal(twitch.state.gql.length, tokensAfterFirstPolls, 'no new token: ' + JSON.stringify(twitch.state.gql.slice(tokensAfterFirstPolls)));
                const sent = await fake.messages(from);
                assert.ok(!sent.some(m => m.key === 'ReloadPlayer'), 'no reload while every backup has ads: ' + JSON.stringify(sent.filter(m => m.key === 'ReloadPlayer')));
                assert.ok(sent.some(m => m.key === 'UpdateAdBlockBanner' && m.allBackupsAdLaden === true), 'the page is told, so it skips its loading-circle reload');
            } finally {
                // Back to a clean live stream, polled until the break is over, whatever happened above.
                twitch.state.mainAds = false;
                twitch.state.backupAds = false;
                await fake.pollUntilBreakEnds();
            }
        });

        await t.test('the "stream shrinks" marker is removed from a live playlist, segments untouched', async () => {
            twitch.state.maf = true;
            try {
                const withMarker = await fake.poll();
                assert.match(twitch.state.served[withMarker.url], /twitch-maf-ad/);
                assert.doesNotMatch(withMarker.text, /twitch-maf-ad/);
                assert.deepEqual(segments(withMarker.text), segments(twitch.state.served[withMarker.url]));
                await fake.expectLine(/^Pub en incrustation empêchée sur fixture_channel/);
            } finally {
                twitch.state.maf = false;
            }
        });

        await t.test('untracked playlists: one with ads gets one reload, a VOD and the mini player get none', async () => {
            const from = await fake.messageCount();
            // The mini player's master goes through as served; its variants are remembered.
            const pbypMaster = await fake.fetchText('https://usher.ttvnw.net/api/channel/hls/' + CHANNEL + '.m3u8?player_type=picture-by-picture&token=pbyp&sig=fixture');
            assert.equal(pbypMaster.key, 'fixture-fetched', pbypMaster.text);
            assert.match(pbypMaster.text, /pbyp-chunked\.m3u8/);
            for (const name of ['pbyp', 'vod']) {
                const left = await fake.fetchText(WEAVER + name + '-chunked.m3u8');
                assert.match(left.text, /twitch-stitched-ad/, name + ': passed as served');
            }
            assert.ok(!(await fake.messages(from)).some(m => m.key === 'ReloadPlayer'), 'no reload for the mini player or a VOD');
            // A stray live playlist with an ad: the player is reloaded (the playlist itself is not changed).
            const stray = await fake.fetchText(WEAVER + 'stray-chunked.m3u8');
            assert.match(stray.text, /twitch-stitched-ad/);
            await fake.expectLine(/^Pub dans un flux que le script ne suivait pas : rechargement du lecteur \(1\/2 en 10 min\)$/);
            await fake.fetchText(WEAVER + 'stray-chunked.m3u8');
            const reloads = (await fake.messages(from)).filter(m => m.key === 'ReloadPlayer');
            assert.deepEqual(reloads.map(m => m.kind), ['untracked-ads'], 'one reload, not a second one within 30 s');
        });

        await t.test('a player setting the page removes reads as removed, through the script\'s copy of those settings (38.1.1)', async () => {
            // The script keeps a copy of video-quality and the like for player reloads: before 38.1.1 a removed quality
            // still read as the old one, and the next reload saved it back.
            const read = await fake.page.evaluate(() => {
                localStorage.setItem('video-quality', '{"default":"720p60"}');
                const written = localStorage.getItem('video-quality');
                localStorage.removeItem('video-quality');
                return {
                    copied: localStorage.getItem !== Storage.prototype.getItem,
                    written,
                    afterRemove: localStorage.getItem('video-quality'),
                    stored: Storage.prototype.getItem.call(localStorage, 'video-quality')
                };
            });
            assert.deepEqual(read, { copied: true, written: '{"default":"720p60"}', afterRemove: null, stored: null });
        });

        await t.test('no page error, no request outside the fake Twitch, and no missed-ad alarm so far', async () => {
            assert.deepEqual(fake.pageErrors, []);
            assert.deepEqual(twitch.state.unknown, []);
            assert.ok(!fake.consoleLines.some(l => /^Une pub semble passer/.test(l)), 'no false alarm:\n' + fake.consoleLines.join('\n'));
        });

        await t.test('missed-ad alarm: ad segments with an unknown marker are reported, and left as they are', async () => {
            twitch.state.unmarked = true;
            try {
                const leaked = await fake.poll();
                assert.equal(leaked.text, twitch.state.served[leaked.url], 'detection only: the playlist reaches the player as served');
                // The worker's clue reaches the page's alarm, which writes the whole report.
                await fake.expectLine(/^Une pub semble passer sans être bloquée : copie ces lignes pour la signaler$/);
                await fake.expectLine(/^Indice : la playlist de fixture_channel a des segments qui ne sont pas du direct, sans annonce de pub connue du script \(titres : Amazon\|… ; annonces inconnues : twitch-renamed-ad\)$/);
                await fake.expectLine(/^Page : direct \/fixture_channel — script \d+\.\d+\.\d+ — coupure pub gérée par le script : non — pubs fixes : /);
            } finally {
                twitch.state.unmarked = false;
            }
        });

        await t.test('missed-ad alarm: Twitch\'s ad label on the page is reported with the details', async () => {
            // Twitch's player box (the alarm only watches a page with a player), with its ad label inside.
            await fake.page.evaluate(() => {
                const player = document.createElement('div');
                player.className = 'video-player';
                player.style.cssText = 'width:640px;height:360px';
                const label = document.createElement('div');
                label.setAttribute('data-a-target', 'video-ad-label');
                label.textContent = 'Pub';
                player.appendChild(label);
                document.body.appendChild(player);
            });
            // Shown after the label has held 2 s (checked once a second, so up to 3 s); each line of the report arrives on its own.
            const label = /^Indice : étiquette de pub de Twitch affichée \(video-ad-label : « Pub »\)$/;
            assert.ok(await fake.waitForLine(label, 6000), 'console line ' + label + ' expected; console:\n' + fake.consoleLines.join('\n'));
            await fake.expectLine(/^Page : direct \/fixture_channel — script \S+ — coupure pub gérée par le script : non — pubs fixes : /);
            await fake.expectLine(/^Vidéos sur la page : /);
            await fake.expectLine(/^Demandes de pub parties ces 2 dernières minutes : /);
        });

        await t.test('opt-out: with matteo12sa_blockShrinkAds = false the marker reaches the player', async () => {
            const optOut = await openFakeTwitch(browser, { matteo12sa_blockShrinkAds: 'false' });
            try {
                optOut.twitch.state.maf = true;
                const kept = await optOut.poll();
                assert.equal(kept.key, 'fixture-playlist', kept.text);
                assert.match(kept.text, /twitch-maf-ad/);
                assert.equal(await optOut.waitForLine(/^Pub en incrustation empêchée/, 500), false);
            } finally {
                await optOut.context.close();
            }
        });

        await t.test('opt-out: the backup renumbering and the untracked-playlist reload can be switched off', async () => {
            const optOut = await openFakeTwitch(browser, { matteo12sa_alignBackupSequence: 'false', matteo12sa_untrackedReload: 'false' });
            try {
                await optOut.poll();
                optOut.twitch.state.backupBehind = 10;
                optOut.twitch.state.mainAds = true;
                const during = await optOut.poll();
                const served = servedBackupFor(optOut.twitch, during.text);
                assert.ok(served, during.text);
                assert.equal(sequenceOf(during.text), sequenceOf(served), 'numbered as served');
                const from = await optOut.messageCount();
                await optOut.fetchText(WEAVER + 'stray-chunked.m3u8');
                assert.ok(!(await optOut.messages(from)).some(m => m.key === 'ReloadPlayer'), 'no untracked reload');
            } finally {
                await optOut.context.close();
            }
        });
    });
}
