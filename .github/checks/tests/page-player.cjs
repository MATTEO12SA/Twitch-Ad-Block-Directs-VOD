'use strict';

// The page side of the live engine, end to end: the whole userscript in a real browser, on a fake Twitch page whose
// player is built the way the script finds Twitch's (React fiber under #root, a media player with core.state, a
// player state with setSrc), with a real <video> whose playback the test drives (playing, stalled, paused, empty) and
// real input on the player's buttons. The player's worker is the fake one of fake-twitch.cjs, rebuilt by the script
// with the real engine, so an ad break, its end and the reload request all come from the engine itself.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { source: script, loadChromium, testBrowsers } = require('./helpers.cjs');
const { USHER, fakeWorkerCode, openFakeTwitch, segments } = require('./fake-twitch.cjs');
const chromium = loadChromium();

// The fake player. window.__player holds what the test drives (readyState, stalled, paused, auto quality...) and what
// it reads (setSrc calls, play/pause calls, seeks). setSrc behaves like a reload: the video empties, then plays again
// 400 ms later, muted if reloadMutes (Twitch's silent re-mute after a new player instance).
const playerPage = (content = 'live') => `<!doctype html><title>Fake Twitch</title>
<style>body{margin:0}.video-player{position:relative;width:640px;height:360px}video{width:640px;height:300px;display:block}</style>
<div id="root"><div class="video-player" data-a-target="video-player"><video></video>
<button data-a-target="player-mute-unmute-button">son</button><button data-a-target="player-play-pause-button">pause</button></div></div>
<script>
(() => {
    const video = document.querySelector('video');
    const s = window.__player = { readyState: 4, networkState: 1, time: 100, ahead: 6, paused: false, stalled: false,
        auto: true, group: '720p60', content: ${JSON.stringify(content)}, setSrc: [], plays: 0, pauses: 0, seeks: [],
        reloadMutes: false, videoReads: 0, frames: 0, framesFrozen: false, ranges: null, resumeAt: null, seekTimes: [] };
    Object.defineProperties(video, {
        readyState: { get: () => s.readyState },
        networkState: { get: () => s.networkState },
        paused: { get: () => s.paused },
        ended: { get: () => false },
        videoWidth: { get: () => s.readyState >= 2 ? 1280 : 0 },
        // resumeAt: a player stuck before a hole plays again once the playhead is put at or past this time (38.4.0).
        currentTime: { get: () => s.time, set: v => { s.seeks.push(v); s.seekTimes.push(Date.now()); s.time = v;
            if (s.resumeAt !== null && v >= s.resumeAt) Object.assign(s, { stalled: false, readyState: 4, networkState: 1, ranges: null, resumeAt: null }); } },
        // ranges: [[start, end], ...] set by the test (a buffer with a hole), else one range up to the time played + ahead.
        buffered: { get: () => s.readyState === 0 ? { length: 0, start() { throw new RangeError('empty'); }, end() { throw new RangeError('empty'); } }
            : s.ranges ? { length: s.ranges.length, start: i => s.ranges[i][0], end: i => s.ranges[i][1] }
            : { length: 1, start: () => 0, end: () => s.time + s.ahead } }
    });
    video.play = () => { s.plays++; if (s.paused) { s.paused = false; video.dispatchEvent(new Event('play')); } return Promise.resolve(); };
    video.pause = () => { s.pauses++; if (!s.paused) { s.paused = true; video.dispatchEvent(new Event('pause')); } };
    // 60 frames a second while playing; framesFrozen: the playhead (and the sound) runs on, no new picture is decoded.
    setInterval(() => { if (!s.paused && !s.stalled && s.readyState >= 3) { s.time += 0.1; if (!s.framesFrozen) s.frames += 6; } }, 100);
    video.getVideoPlaybackQuality = () => ({ totalVideoFrames: s.frames, droppedVideoFrames: 0 });
    document.querySelector('[data-a-target="player-mute-unmute-button"]').addEventListener('click', () => { video.muted = !video.muted; });
    document.querySelector('[data-a-target="player-play-pause-button"]').addEventListener('click', () => { s.paused ? video.play() : video.pause(); });
    // Twitch registers no Media Session action (seen on 2 Dec 2026: it sets the metadata only). With no handler, the
    // browser's media controls (media keys, toolbar, lock screen) pause the video themselves: window.__browserPause()
    // does what the browser does then, without going through the page's pause().
    window.__browserPause = () => { if (!s.paused) { s.paused = true; video.dispatchEvent(new Event('pause')); } };
    const worker = new Worker(URL.createObjectURL(new Blob([${JSON.stringify(fakeWorkerCode)}], { type: 'text/javascript' })));
    window.__fixture = { worker, messages: [], times: [] };
    worker.addEventListener('message', e => { window.__fixture.messages.push(e.data); window.__fixture.times.push(Date.now()); });
    const core = { worker, get paused() { return s.paused; }, state: {
        path: ${JSON.stringify(USHER)},
        get position() { return s.time; }, get bufferedPosition() { return s.time + s.ahead; },
        get quality() { return { group: s.group }; }, get autoQualityMode() { return s.auto; },
        get muted() { return video.muted; }, get volume() { return video.volume; } } };
    const mediaPlayer = { core,
        getHTMLVideoElement: () => { s.videoReads++; return video; },
        getBufferDuration: () => s.stalled ? 0.1 : s.ahead,
        // Twitch's player says how far behind live it plays (latency: set by a test, else unknown), and whether it is in
        // low latency (lowLatency: false for the normal mode).
        getLiveLatency: () => s.latency, isLiveLowLatency: () => s.lowLatency !== false,
        isPaused: () => s.paused, play: () => video.play(), pause: () => video.pause(), isAutoQualityMode: () => s.auto,
        getState: () => s.paused ? 'Idle' : s.readyState >= 3 ? 'Playing' : 'Buffering', load() {} };
    const playerState = {
        setSrc(options) {
            s.setSrc.push(Object.assign({}, options, { at: Date.now() }));
            s.readyState = 0;
            setTimeout(() => { s.readyState = 4; s.stalled = false; if (s.reloadMutes) video.muted = true; }, 400);
        },
        setInitialPlaybackSettings() {},
        props: { get content() { return { type: s.content }; } }
    };
    document.getElementById('root').__reactContainer$fixture = { child: {
        stateNode: { setPlayerActive() {}, props: { mediaPlayerInstance: mediaPlayer } },
        sibling: { stateNode: playerState } } };
})();
</script>`;

// The tab's real visibility, switched by the test (a headless browser never hides a tab): installed before the
// userscript, so the script takes it for the browser's own. window.__setHidden(true) hides the tab.
const hiddenTab = `(() => {
    let hidden = false;
    window.__setHidden = value => { hidden = value; document.dispatchEvent(new Event('visibilitychange')); };
    Object.defineProperty(Document.prototype, 'hidden', { configurable: true, get() { return hidden; } });
    Object.defineProperty(Document.prototype, 'visibilityState', { configurable: true, get() { return hidden ? 'hidden' : 'visible'; } });
})();`;

const player = fake => fake.page.evaluate(() => {
    const s = window.__player;
    const video = document.querySelector('video');
    return { setSrc: s.setSrc.map(c => ({ isNewMediaPlayerInstance: c.isNewMediaPlayerInstance, refreshAccessToken: c.refreshAccessToken })),
        plays: s.plays, pauses: s.pauses, seeks: s.seeks.length, paused: s.paused, muted: video.muted, rate: video.playbackRate,
        banner: document.querySelector('.tas-adblock-overlay') ? { text: document.querySelector('.tas-adblock-overlay').textContent.trim(),
            shown: getComputedStyle(document.querySelector('.tas-adblock-overlay')).display !== 'none' } : null };
});
const drive = (fake, values) => fake.page.evaluate(values => Object.assign(window.__player, values), values);
// A player stopped by an error: it looks paused (the pause comes from Twitch, not from the viewer) and shows Twitch's error
// screen, French interface.
const errorScreen = fake => fake.page.evaluate(() => {
    document.querySelector('video').pause();
    const gate = document.createElement('div');
    gate.setAttribute('data-a-target', 'player-overlay-content-gate');
    gate.textContent = 'Une erreur s\'est produite. (Erreur 2000)';
    document.querySelector('.video-player').appendChild(gate);
});
const savedQuality = fake => fake.page.evaluate(() => ({ read: localStorage.getItem('video-quality'), stored: Storage.prototype.getItem.call(localStorage, 'video-quality') }));
// Waits until the fake player satisfies the condition (polled every 100 ms), or fails with its state after ms.
async function until(fake, what, condition, ms = 8000) {
    const end = Date.now() + ms;
    let last;
    while (Date.now() < end) {
        last = await player(fake);
        if (condition(last)) return last;
        await fake.pause(100);
    }
    assert.fail(what + ' — player: ' + JSON.stringify(last) + '\nconsole:\n' + fake.consoleLines.join('\n'));
}
// An ad break the engine detects and blocks, then its end: the fake worker polls every 300 ms like the player.
async function adBreak(fake, { backupAds = false, tokens = null } = {}) {
    if (tokens) fake.twitch.state.fail.gql['*'] = tokens;
    fake.twitch.state.backupAds = backupAds;
    fake.twitch.state.mainAds = true;
    await until(fake, 'the banner shows during the break', p => p.banner && p.banner.shown);
}
async function endBreak(fake) {
    fake.twitch.state.mainAds = false;
    fake.twitch.state.backupAds = false;
    fake.twitch.state.fail.gql = {};
}
async function openPlayer(browser, options = {}) {
    const fake = await openFakeTwitch(browser, script, { ...options, page: playerPage(options.content), worker: false });
    await fake.autoPoll(300);
    // The monitor has found the player and seen it play (hasHadData) before any scenario starts.
    await fake.pause(1500);
    return fake;
}

for (const [name, executablePath] of testBrowsers({ firstOnly: true })) {
    test(`${name}: page side against a fake Twitch player`, { timeout: 480000 }, async t => {
        const browser = await chromium.launch({ executablePath, headless: true });
        t.after(() => browser.close());

        await t.test('end of a break: one reload with a new player and a new token, "Pub bloquée" shown during the break only', async () => {
            const fake = await openPlayer(browser);
            try {
                await adBreak(fake);
                const during = await player(fake);
                assert.deepEqual(during.banner, { text: 'Pub bloquée', shown: true });
                assert.deepEqual(during.setSrc, [], 'no reload during a break a clean backup carries');
                await endBreak(fake);
                const after = await until(fake, 'a reload at the end of the break', p => p.setSrc.length > 0);
                assert.deepEqual(after.setSrc, [{ isNewMediaPlayerInstance: true, refreshAccessToken: true }]);
                await until(fake, 'the banner goes away', p => !p.banner || !p.banner.shown);
                await fake.pause(2500);
                assert.equal((await player(fake)).setSrc.length, 1, 'one reload only');
                assert.deepEqual(fake.pageErrors, []);
            } finally { await fake.close(); }
        });

        await t.test('quality: on "Auto" nothing is saved by the reload, a quality the viewer chose stays saved', async () => {
            // Auto (a fresh profile saves nothing): the reload must not turn the quality playing into a choice (A23).
            const auto = await openPlayer(browser);
            try {
                await adBreak(auto);
                await endBreak(auto);
                await until(auto, 'the end-of-break reload', p => p.setSrc.length > 0);
                await auto.pause(3500);
                assert.deepEqual(await savedQuality(auto), { read: null, stored: null });
            } finally { await auto.close(); }
            // 480p chosen by the viewer: kept as it is.
            const chosen = await openPlayer(browser, { storage: { 'video-quality': '{"default":"480p30"}' } });
            try {
                await drive(chosen, { auto: false, group: '480p30' });
                await adBreak(chosen);
                await endBreak(chosen);
                await until(chosen, 'the end-of-break reload', p => p.setSrc.length > 0);
                await chosen.pause(3500);
                assert.deepEqual(await savedQuality(chosen), { read: '{"default":"480p30"}', stored: '{"default":"480p30"}' });
            } finally { await chosen.close(); }
        });

        await t.test('quality: a choice Twitch removed stays removed after the next reload', async () => {
            const fake = await openPlayer(browser, { storage: { 'video-quality': '{"default":"720p60"}' } });
            try {
                await drive(fake, { auto: true });
                // Twitch drops the saved choice (the viewer went back to Auto).
                await fake.page.evaluate(() => localStorage.removeItem('video-quality'));
                assert.deepEqual(await savedQuality(fake), { read: null, stored: null });
                await adBreak(fake);
                await endBreak(fake);
                await until(fake, 'the end-of-break reload', p => p.setSrc.length > 0);
                await fake.pause(3500);
                assert.deepEqual(await savedQuality(fake), { read: null, stored: null }, 'the old choice must not come back');
            } finally { await fake.close(); }
        });

        await t.test('sound: muted by the viewer stays muted after the reload, muted by Twitch is undone', async () => {
            const viewer = await openPlayer(browser);
            try {
                await viewer.page.click('[data-a-target="player-mute-unmute-button"]');
                assert.equal((await player(viewer)).muted, true);
                await drive(viewer, { reloadMutes: true });
                await adBreak(viewer);
                await endBreak(viewer);
                await until(viewer, 'the end-of-break reload', p => p.setSrc.length > 0);
                await viewer.pause(4000);
                assert.equal((await player(viewer)).muted, true, 'the viewer\'s mute is kept');
            } finally { await viewer.close(); }
            const twitchMute = await openPlayer(browser);
            try {
                await drive(twitchMute, { reloadMutes: true });
                await adBreak(twitchMute);
                await endBreak(twitchMute);
                await until(twitchMute, 'the end-of-break reload', p => p.setSrc.length > 0);
                await until(twitchMute, 'the sound comes back after Twitch\'s silent re-mute', p => p.muted === false, 6000);
            } finally { await twitchMute.close(); }
        });

        await t.test('pause: a player the viewer paused is not restarted, even right after a nudge of the script', async () => {
            const fake = await openPlayer(browser);
            try {
                await fake.page.click('[data-a-target="player-play-pause-button"]');
                const paused = await player(fake);
                assert.equal(paused.paused, true);
                await fake.postAsEngine({ key: 'ReloadPlayer' });
                await fake.pause(2500);
                const after = await player(fake);
                assert.equal(after.paused, true, 'still paused');
                assert.equal(after.plays, paused.plays, 'play() never called');
                assert.deepEqual(after.setSrc, []);
            } finally { await fake.close(); }
            // The script nudged the player (pause/play) a few seconds before the viewer paused: within 10 s of its own
            // nudge, the script retries play on a player it finds paused, unless the viewer paused it.
            const nudged = await openPlayer(browser);
            try {
                await nudged.postAsEngine({ key: 'PauseResumePlayer' });
                await nudged.pause(3000);
                await nudged.page.click('[data-a-target="player-play-pause-button"]');
                const paused = await player(nudged);
                assert.equal(paused.paused, true);
                await nudged.postAsEngine({ key: 'PauseResumePlayer' });
                await nudged.pause(1500);
                const after = await player(nudged);
                assert.equal(after.paused, true, 'still paused after the next request');
                assert.equal(after.plays, paused.plays, 'play() never called');
            } finally { await nudged.close(); }
        });

        await t.test('one monitoring chain: tab returns do not multiply the player checks', async () => {
            const fake = await openPlayer(browser);
            try {
                const rate = async () => {
                    const from = await fake.page.evaluate(() => window.__player.videoReads);
                    await fake.pause(3000);
                    return (await fake.page.evaluate(() => window.__player.videoReads)) - from;
                };
                const before = await rate();
                // Ten returns to the tab, as a viewer switching tabs does.
                await fake.page.evaluate(() => { for (let i = 0; i < 10; i++) document.dispatchEvent(new Event('visibilitychange')); });
                await fake.pause(500);
                const after = await rate();
                assert.ok(before > 0, 'the monitor reads the player');
                assert.ok(after <= before * 1.5 + 3, 'player checks per 3 s: ' + before + ' before, ' + after + ' after 10 tab returns');
            } finally { await fake.close(); }
        });

        await t.test('loading circle during a stripped break: one reload; none while every backup has ads', async () => {
            // No backup token (500): the engine blanks the ad segments; a player stuck loading then gets a reload from the
            // page (the engine may ask one of its own first: the page's is told apart by its journal line, and comes
            // once 15 s have passed since the last reload).
            const stripped = await openPlayer(browser, { storage: { matteo12sa_debug: '1' } });
            try {
                await adBreak(stripped, { tokens: 500 });
                await drive(stripped, { stalled: true, readyState: 2, networkState: 2 });
                // The engine's own reload, if any, plays again for a while: the player is stuck again right after.
                const restall = setInterval(() => drive(stripped, { stalled: true, readyState: 2, networkState: 2 }).catch(() => {}), 1000);
                try {
                    await stripped.expectLine(/Loading circle detected during ad break/, 25000);
                } finally { clearInterval(restall); }
                const after = await player(stripped);
                assert.ok(after.setSrc.length > 0 && after.setSrc[after.setSrc.length - 1].isNewMediaPlayerInstance, 'a full reload: ' + JSON.stringify(after.setSrc));
            } finally { await stripped.close(); }
            // Every backup has ads: a reload would only start another preroll, so the player is left alone.
            const allAds = await openPlayer(browser);
            try {
                await adBreak(allAds, { backupAds: true });
                await drive(allAds, { stalled: true, readyState: 2, networkState: 2 });
                await allAds.pause(6000);
                assert.deepEqual((await player(allAds)).setSrc, [], 'no reload while every backup has ads');
            } finally { await allAds.close(); }
        });

        await t.test('frozen picture after a break (sound runs, no new frame): nudged in a visible tab, left alone in a hidden one that Twitch still sees visible', async () => {
            for (const hide of [false, true]) {
                const fake = await openPlayer(browser, { before: [hiddenTab] });
                try {
                    await adBreak(fake);
                    await endBreak(fake);
                    await until(fake, 'the end-of-break reload', p => p.setSrc.length > 0);
                    await fake.pause(800);
                    if (hide) {
                        await fake.page.evaluate(() => window.__setHidden(true));
                        // Twitch would drop a hidden tab to 360p: it is told the tab is visible.
                        assert.deepEqual(await fake.page.evaluate(() => [document.hidden, document.visibilityState]), [false, 'visible']);
                    }
                    const before = await player(fake);
                    await drive(fake, { framesFrozen: true });
                    if (!hide) {
                        await until(fake, 'a pause/play nudge for the frozen picture', p => p.pauses > before.pauses, 9000);
                    } else {
                        // Long enough for a nudge at the hidden tab's slower checks (one every 1.8 s, six in a row).
                        await fake.pause(12000);
                        const after = await player(fake);
                        assert.equal(after.pauses, before.pauses, 'no nudge in a hidden tab');
                        assert.equal(after.setSrc.length, before.setSrc.length, 'no reload in a hidden tab');
                    }
                } finally { await fake.close(); }
            }
        });

        await t.test('dead player after our reload: replaced with a new instance once the error screen holds 2 s', async () => {
            const fake = await openPlayer(browser);
            try {
                await adBreak(fake);
                await endBreak(fake);
                await until(fake, 'the end-of-break reload', p => p.setSrc.length === 1);
                await errorScreen(fake);
                const after = await until(fake, 'the dead player is replaced', p => p.setSrc.length === 2, 6000);
                assert.deepEqual(after.setSrc[1], { isNewMediaPlayerInstance: true, refreshAccessToken: true });
                await fake.expectLine(/^Le lecteur est bloqué \(erreur 2000\) : nouveau rechargement$/);
            } finally { await fake.close(); }
        });

        await t.test('VOD: a reload request does not touch the playback position or speed', async () => {
            const vod = await openPlayer(browser, { content: 'archive' });
            try {
                await drive(vod, { ahead: 40 });
                await vod.postAsEngine({ key: 'ReloadPlayer', kind: 'early' });
                await vod.pause(4000);
                const after = await player(vod);
                assert.equal(after.seeks, 0, 'no jump on a VOD');
                assert.equal(after.rate, 1, 'normal speed on a VOD');
            } finally { await vod.close(); }
            // The live counterpart: 40 s behind the live edge after a reload, the player is brought back to it.
            const live = await openPlayer(browser);
            try {
                await drive(live, { ahead: 40 });
                await live.postAsEngine({ key: 'ReloadPlayer', kind: 'early' });
                await until(live, 'the live player jumps back to the live edge', p => p.seeks > 0, 6000);
            } finally { await live.close(); }
        });

        await t.test('another vaft already active: this one stands down, and the playlists are left to it', async () => {
            const fake = await openPlayer(browser, { before: ['window.twitchAdSolutionsVersion = 100;'] });
            try {
                await fake.expectLine(/^Un autre script VAFT est déjà actif : ce moteur reste en veille/);
                fake.twitch.state.mainAds = true;
                await fake.pause(1500);
                const leaked = await fake.page.evaluate(() => [...window.__fixture.messages].reverse().find(m => m && m.key === 'fixture-playlist'));
                // The fake worker polls on its own; ask it once more to be sure to read a playlist served during the ad.
                const polled = leaked && /\/ad-/.test(leaked.text) ? leaked : await fake.poll();
                assert.ok(segments(polled.text).some(s => s.includes('/ad-')), 'the engine stayed off');
            } finally { await fake.close(); }
            // And this one stands at a number above every fork's, so a vaft loading after it stands down too.
            const first = await openPlayer(browser);
            try {
                assert.equal(await first.page.evaluate(() => window.twitchAdSolutionsVersion), 9999);
            } finally { await first.close(); }
        });

        await t.test('the page\'s own access token is asked as "popout"; a body that is not JSON goes out as it is', async () => {
            const fake = await openPlayer(browser);
            try {
                const ask = body => fake.page.evaluate(body => fetch('https://gql.twitch.tv/gql', { method: 'POST', headers: { 'Client-ID': 'fixture' }, body })
                    .then(r => r.status, e => 'error: ' + e.message), body);
                const from = fake.twitch.state.gql.length;
                assert.equal(await ask(JSON.stringify({ operationName: 'PlaybackAccessToken', variables: { playerType: 'site', login: 'fixture_channel' } })), 200);
                assert.deepEqual(fake.twitch.state.gql.slice(from), ['popout']);
                assert.equal(await ask('PlaybackAccessToken {not json'), 200);
                assert.deepEqual(fake.pageErrors, []);
            } finally { await fake.close(); }
        });
    });
}

// Phase 2 (backlog A4, A15, A33, A34, A35 in the knowledge file). Written before the fixes, each failed on 38.1.2 for the
// reason it names; 38.2.0 brings A4, A15, A33 and A34. A35 is still to come (never seen on Twitch so far): its test stays
// marked "todo", so the battery stays green, and the fix will only have to remove the mark. Beside some, a guard test
// pins what must still hold after the fix.

// Records the Media Session handlers the page registers, at the lowest level (the prototype), installed before the
// userscript: whatever wraps around it, the recorded handler is the one the browser would call for its media controls.
const mediaControls = `(() => {
    const handlers = window.__mediaSessionHandlers = {};
    if (typeof MediaSession === 'undefined') return;
    const original = MediaSession.prototype.setActionHandler;
    MediaSession.prototype.setActionHandler = function (action, handler) { handlers[action] = handler; return original.call(this, action, handler); };
})();`;
// The viewer presses pause with the browser's media controls: the registered handler if the page has one, else the
// browser pauses the video itself (Twitch registers none).
const mediaControlsPause = fake => fake.page.evaluate(() => {
    const handler = window.__mediaSessionHandlers.pause;
    if (handler) handler({ action: 'pause' }); else window.__browserPause();
});
// The access tokens the engine asks while a break starts, after the page made the given GQL-looking request (headers as
// a plain object, or as a Headers object): the Authorization header of each one.
async function backupAuthsAfter(fake, url, authorization, { asHeaders = false } = {}) {
    await fake.page.evaluate(({ url, authorization, asHeaders }) => {
        const headers = { Authorization: authorization, 'Client-ID': 'fixture' };
        return fetch(url, { method: 'POST', headers: asHeaders ? new Headers(headers) : headers,
            body: JSON.stringify({ operationName: 'FixtureQuery', variables: {} }) }).catch(() => {});
    }, { url, authorization, asHeaders });
    const from = fake.twitch.state.gqlAuth.length;
    await adBreak(fake);
    const sent = fake.twitch.state.gqlAuth.slice(from);
    assert.ok(sent.length > 0, 'backup tokens were asked');
    return sent;
}
const hideTab = fake => fake.page.evaluate(() => window.__setHidden(true));
const showTab = fake => fake.page.evaluate(() => window.__setHidden(false));

for (const [name, executablePath] of testBrowsers({ firstOnly: true })) {
    test(`${name}: phase 2 behaviours (38.2.0), and the one still to come`, { timeout: 300000 }, async t => {
        const browser = await chromium.launch({ executablePath, headless: true });
        t.after(() => browser.close());

        await t.test('A15: Twitch\'s player worker reports an error but keeps polling and playing: the stream is left alone', async () => {
            const fake = await openPlayer(browser);
            try {
                await fake.throwInWorker();
                // Longer than the 5 s the script watches the picture before deciding (ryanbr 68.5.19, TTV-AB 28.0.2).
                await fake.pause(7000);
                assert.deepEqual((await player(fake)).setSrc, [], 'a playing stream is not reloaded');
            } finally { await fake.close(); }
        });

        await t.test('A15 guard: a worker that errors, then goes quiet with the picture stuck, is still replaced', async () => {
            const fake = await openPlayer(browser);
            try {
                await fake.autoPoll(0);
                await drive(fake, { stalled: true, readyState: 2 });
                // Without the error, nothing replaces this player within 9 s (checked 2 Dec 2026): the guard rests on
                // the worker-error path alone, not on the page's stall watch.
                await fake.throwInWorker();
                await until(fake, 'the dead player is replaced', p => p.setSrc.length > 0, 9000);
            } finally { await fake.close(); }
        });

        await t.test('A33: identifiers seen on another service\'s GraphQL request are never used for the backup tokens', async () => {
            const fake = await openPlayer(browser);
            try {
                const sent = await backupAuthsAfter(fake, 'https://api.example.com/gql', 'OAuth other-service');
                assert.ok(!sent.includes('OAuth other-service'), 'backup tokens asked with: ' + sent.join(', '));
            } finally { await fake.close(); }
        });

        // Strict on purpose: the viewer's own identifier must stay on the backup tokens (a sub-only stream needs it), with
        // the headers as Twitch writes them (a plain object) or as a Headers object.
        for (const asHeaders of [false, true]) {
            await t.test(`A33 guard: Twitch's own identifiers are used for the backup tokens (headers as ${asHeaders ? 'a Headers object' : 'a plain object'})`, async () => {
                const fake = await openPlayer(browser);
                try {
                    const sent = await backupAuthsAfter(fake, 'https://gql.twitch.tv/gql', 'OAuth fixture-viewer', { asHeaders });
                    assert.ok(sent.every(a => a === 'OAuth fixture-viewer'), 'backup tokens asked with: ' + sent.join(', '));
                } finally { await fake.close(); }
            });
        }

        await t.test('A34: a pause the viewer makes with the browser\'s media controls while the tab is hidden holds when the tab comes back', async () => {
            const fake = await openPlayer(browser, { before: [hiddenTab, mediaControls] });
            try {
                await hideTab(fake);
                await mediaControlsPause(fake);
                assert.equal((await player(fake)).paused, true);
                await showTab(fake);
                await fake.pause(1000);
                assert.equal((await player(fake)).paused, true, 'still paused');
            } finally { await fake.close(); }
        });

        await t.test('A34 guard: a stream Twitch paused while the tab was hidden plays again when the tab comes back', async () => {
            const fake = await openPlayer(browser, { before: [hiddenTab, mediaControls] });
            try {
                await hideTab(fake);
                // Twitch's own pause: neither input nor media controls from the viewer.
                await fake.page.evaluate(() => document.querySelector('video').pause());
                await showTab(fake);
                await until(fake, 'the stream plays again', p => !p.paused, 3000);
            } finally { await fake.close(); }
        });

        await t.test('A34 guard: a stream the browser paused by itself while the tab was hidden plays again when the tab comes back', async () => {
            const fake = await openPlayer(browser, { before: [hiddenTab, mediaControls] });
            try {
                await hideTab(fake);
                // Not through the media controls (a power saving, for example): no handler is called.
                await fake.page.evaluate(() => window.__browserPause());
                await showTab(fake);
                await until(fake, 'the stream plays again', p => !p.paused, 3000);
            } finally { await fake.close(); }
        });

        await t.test('A4: offline, a dead player is not reloaded; once back online, it is', async () => {
            const fake = await openPlayer(browser);
            try {
                await adBreak(fake);
                await endBreak(fake);
                await until(fake, 'the end-of-break reload', p => p.setSrc.length === 1);
                await fake.context.setOffline(true);
                await errorScreen(fake);
                await fake.pause(5000);
                assert.equal((await player(fake)).setSrc.length, 1, 'no reload while the computer is offline');
                await fake.expectLine(/^Ordinateur hors connexion : pas de rechargement du lecteur$/);
                await fake.context.setOffline(false);
                await until(fake, 'the dead player is replaced once back online', p => p.setSrc.length === 2, 6000);
            } finally { await fake.close(); }
        });

        await t.test('A35: during a break, a backup stuck at a hole in its buffer jumps past the hole, without a reload', { todo: 'phase 2 (A35): nothing recovers it before the end of the break today' }, async () => {
            const fake = await openPlayer(browser);
            try {
                await adBreak(fake);
                const { t0, seeksBefore } = await fake.page.evaluate(() => ({ t0: window.__player.time, seeksBefore: window.__player.seeks.length }));
                await drive(fake, { stalled: true, readyState: 2, networkState: 2, ranges: [[0, t0 + 0.2], [t0 + 3, t0 + 12]] });
                await until(fake, 'a jump past the hole', p => p.seeks > seeksBefore, 8000);
                const to = await fake.page.evaluate(() => window.__player.seeks[window.__player.seeks.length - 1]);
                assert.ok(to >= t0 + 3, 'jumped to ' + to + ', the hole ends at ' + (t0 + 3));
                assert.deepEqual((await player(fake)).setSrc, [], 'no reload needed');
            } finally { await fake.close(); }
        });
    });
}

// 38.3.0: the end of a break a clean backup carried whole, without a reload (study of 4 to 7 Dec 2026). Each test that
// names what 38.2.0 did failed on 38.2.0; the guards pin the cases that keep the reload of 38.2.0.
const FULL_RELOAD = { isNewMediaPlayerInstance: true, refreshAccessToken: true };
const reloadKinds = async (fake, from) => (await fake.messages(from)).filter(m => m.key === 'ReloadPlayer').map(m => m.kind ?? null);
// A break a clean backup carries (unless told otherwise), then its end, the player `latency` s behind live (undefined:
// unknown). Returns the engine's reload requests from the end of the break on (their kind), the player, the journal
// lines and the playback positions set (moves in the video).
async function breakThenEnd(fake, { latency, set = {}, backupAds = false, tokens = null, beforeEnd = null, afterEnd = null, settle = 4500 } = {}) {
    await drive(fake, { latency, ...set });
    await adBreak(fake, { backupAds, tokens });
    await fake.pause(2500);
    if (beforeEnd) await beforeEnd();
    return endAndCollect(fake, { afterEnd, settle });
}
// Ends the break, waits for the engine's first reload request (15 s at most), then `settle` ms more for what follows.
async function endAndCollect(fake, { afterEnd = null, settle = 4500 } = {}) {
    const from = await fake.messageCount();
    const lines = fake.consoleLines.length;
    await endBreak(fake);
    if (afterEnd) await afterEnd();
    const end = Date.now() + 15000;
    while (Date.now() < end && !(await reloadKinds(fake, from)).length) await fake.pause(200);
    await fake.pause(settle);
    return { kinds: await reloadKinds(fake, from), player: await player(fake), lines: fake.consoleLines.slice(lines),
        seeks: await fake.page.evaluate(() => window.__player.seeks.slice()) };
}
const logged = (r, pattern) => r.lines.some(l => pattern.test(l));

for (const [name, executablePath] of testBrowsers({ firstOnly: true })) {
    test(`${name}: end of a break without reload (38.3.0)`, { timeout: 600000 }, async t => {
        const browser = await chromium.launch({ executablePath, headless: true });
        t.after(() => browser.close());
        const debug = { storage: { matteo12sa_debug: '1' } };

        await t.test('a clean backup carried the break, the player plays 2.5 s behind live: it goes on with the live stream, no reload (38.2.0: a reload)', async () => {
            const fake = await openPlayer(browser, debug);
            try {
                const r = await breakThenEnd(fake, { latency: 2.5 });
                assert.deepEqual(r.kinds, ['post-ad']);
                assert.deepEqual(r.player.setSrc, [], 'no reload');
                assert.deepEqual(r.seeks, [], 'no move in the video: it is close enough to live');
                assert.ok(logged(r, /^Retour au direct sans rechargement \(retard 2\.5 s\)$/), r.lines.join('\n'));
                assert.equal(r.player.banner?.shown ?? false, false, 'the banner is gone');
                assert.equal(r.player.paused, false);
                assert.deepEqual(fake.pageErrors, []);
            } finally { await fake.close(); }
        });

        await t.test('two breaks in a row: each ends without a reload (38.2.0: two reloads)', async () => {
            const fake = await openPlayer(browser, debug);
            try {
                const first = await breakThenEnd(fake, { latency: 2.5 });
                await fake.pause(3000);
                const second = await breakThenEnd(fake, { latency: 2.5 });
                assert.deepEqual([first.kinds, second.kinds], [['post-ad'], ['post-ad']]);
                assert.deepEqual(second.player.setSrc, []);
            } finally { await fake.close(); }
        });

        // A player opened with the page plays further behind live than a new one: it moves ahead in its downloaded
        // video, keeping ahead what a new player keeps (1.1 s in low latency, 3.6 s otherwise).
        for (const [latency, ahead, lowLatency, step] of [[3, 2.5, true, 1.4], [9, 6, true, 4.9], [8, 6.3, false, 2.7]]) {
            const mode = lowLatency ? 'low latency' : 'normal latency';
            await t.test(`${mode}, ${latency} s behind live with ${ahead} s downloaded ahead: moves ${step} s ahead, no reload (38.2.0: a reload)`, async () => {
                const fake = await openPlayer(browser, debug);
                try {
                    const r = await breakThenEnd(fake, { latency, set: { ahead, lowLatency } });
                    const after = (latency - step).toFixed(1);
                    assert.deepEqual(r.player.setSrc, [], 'no reload');
                    assert.equal(r.seeks.length, 1, 'one move: ' + JSON.stringify(r.seeks));
                    assert.ok(r.lines.includes(`Moving ${step.toFixed(1)}s ahead in the downloaded video (${latency.toFixed(1)}s → ${after}s behind live)`), r.lines.join('\n'));
                    assert.ok(r.lines.includes(`Retour au direct sans rechargement (retard ${after} s)`), r.lines.join('\n'));
                    assert.equal(r.player.paused, false);
                    assert.deepEqual(fake.pageErrors, []);
                } finally { await fake.close(); }
            });
        }

        await t.test('too little downloaded ahead to move (1.3 s): no move, and no reload at 2.5 s behind live (38.2.0: a reload)', async () => {
            const fake = await openPlayer(browser, debug);
            try {
                const r = await breakThenEnd(fake, { latency: 2.5, set: { ahead: 1.3 } });
                assert.deepEqual(r.kinds, ['post-ad']);
                assert.deepEqual(r.seeks, []);
                assert.deepEqual(r.player.setSrc, []);
            } finally { await fake.close(); }
        });

        // Guards: the reload of 38.2.0 is kept for every end of break the player cannot take as it is.
        for (const [what, latency, ahead] of [['9 s behind live, 1 s downloaded ahead', 9, 1], ['12 s behind live, moving 0.9 s ahead would not be enough', 12, 2]]) {
            await t.test(`${what}: a full reload, no move (38.2.0 reloaded too, without knowing the delay)`, async () => {
                const fake = await openPlayer(browser, debug);
                try {
                    const r = await breakThenEnd(fake, { latency, set: { ahead } });
                    assert.deepEqual(r.player.setSrc, [FULL_RELOAD], JSON.stringify(r.kinds) + '\n' + r.lines.join('\n') + '\n' + fake.pageErrors.join('\n'));
                    assert.ok(r.lines.some(l => l.includes(latency.toFixed(1) + 's behind live — proceeding with reload')), r.lines.join('\n'));
                    assert.ok(!logged(r, /ahead in the downloaded video/), r.lines.join('\n'));
                } finally { await fake.close(); }
            });
        }

        await t.test('guard: delay behind live unknown or absurd (none, -1, 5000, not a number): a full reload', async () => {
            for (const latency of [undefined, -1, 5000, 'x']) {
                const fake = await openPlayer(browser, debug);
                try {
                    const r = await breakThenEnd(fake, { latency });
                    assert.deepEqual(r.player.setSrc, [FULL_RELOAD], 'delay ' + latency);
                } finally { await fake.close(); }
            }
        });

        await t.test('guard: player loading at the end of the break: a full reload', async () => {
            const fake = await openPlayer(browser, debug);
            try {
                const r = await breakThenEnd(fake, { latency: 2.5, beforeEnd: () => drive(fake, { readyState: 2, stalled: true }) });
                assert.ok(r.player.setSrc.length >= 1 && r.player.setSrc[0].isNewMediaPlayerInstance, JSON.stringify(r.player.setSrc));
            } finally { await fake.close(); }
        });

        await t.test('guard: paused by the viewer during the break: still paused, no reload', async () => {
            const fake = await openPlayer(browser, debug);
            try {
                let plays;
                const r = await breakThenEnd(fake, { latency: 2.5, beforeEnd: async () => {
                    await fake.page.click('[data-a-target="player-play-pause-button"]');
                    plays = (await player(fake)).plays;
                } });
                assert.equal(r.player.paused, true);
                assert.equal(r.player.plays, plays, 'play() never called');
                assert.deepEqual(r.player.setSrc, []);
            } finally { await fake.close(); }
        });

        await t.test('guard: no backup (tokens refused, ad segments blanked): a full reload as before', async () => {
            const fake = await openPlayer(browser, debug);
            try {
                const r = await breakThenEnd(fake, { latency: 2.5, tokens: 500 });
                assert.ok(r.kinds.includes('early') && !r.kinds.includes('post-ad'), JSON.stringify(r.kinds));
                assert.ok(r.player.setSrc.some(c => c.isNewMediaPlayerInstance), JSON.stringify(r.player.setSrc));
            } finally { await fake.close(); }
        });

        await t.test('guard: every backup has ads (frozen picture during the break): no end without reload', async () => {
            const fake = await openPlayer(browser, debug);
            try {
                const r = await breakThenEnd(fake, { latency: 2.5, backupAds: true });
                assert.ok(!r.kinds.includes('post-ad'), JSON.stringify(r.kinds));
            } finally { await fake.close(); }
        });

        // One clean backup for the whole break. Measured on Twitch (7 Dec 2026): a break that started without a clean
        // backup ended 5 s behind live, and both times the large move ahead (3.3 and 3.5 s) made Twitch's player send part
        // of its video again and stop 0.2 and 1.0 s; such a break keeps the reload of 38.2.0. Driven by the script's own simulation
        // (window.simulateAds, as the battery on Twitch drives it): the live playlist counts as ad-laden while its segments
        // stay live, so nothing is stripped or blanked, and depth d passes over the first d - 1 backup types (9: all). The
        // type chosen goes first in the list, so depth 1 keeps one type, as a real break does, and depth 2 changes it at every poll.
        const simulatedBreak = async (fake, depths) => {
            for (const depth of depths) {
                await fake.page.evaluate(d => window.simulateAds(d), depth);
                await fake.pause(2500);
            }
            return endAndCollect(fake, { afterEnd: () => fake.page.evaluate(() => window.simulateAds(0)) });
        };
        for (const [what, depths, native] of [
            ['no clean backup at the start of the break, one at its end', [9, 1], false],
            ['the backup changes type during the break', [1, 2], false],
            ['the same backup type for the whole break', [1, 1], true]]) {
            await t.test(`guard: ${what}: ${native ? 'no reload' : 'a full reload, as in 38.2.0; the next break, carried by one backup, ends without one'}`, async () => {
                const fake = await openPlayer(browser, debug);
                try {
                    await drive(fake, { latency: 2.5 });
                    const r = await simulatedBreak(fake, depths);
                    // On failure: the whole journal of the case (what each poll of the break gave the player).
                    const detail = run => JSON.stringify(run.kinds) + '\n' + fake.consoleLines.join('\n');
                    if (native) {
                        assert.deepEqual(r.kinds, ['post-ad'], detail(r));
                        assert.deepEqual(r.player.setSrc, [], detail(r));
                    } else {
                        assert.ok(r.kinds.includes('early') && !r.kinds.includes('post-ad'), detail(r));
                        assert.deepEqual(r.player.setSrc, [FULL_RELOAD], detail(r));
                        assert.ok(r.lines.includes('No single clean backup carried the whole break — reload kept'), detail(r));
                        await fake.pause(3000);
                        const next = await simulatedBreak(fake, [1, 1]);
                        assert.deepEqual(next.kinds, ['post-ad'], detail(next));
                    }
                    assert.deepEqual(fake.pageErrors, []);
                } finally { await fake.close(); }
            });
        }

        // The end of an ad still listed after its marker left (A41): its segments are blanked; a player that downloaded
        // them has holes in its video and keeps the reload.
        for (const download of [true, false]) {
            await t.test(`the end of the ad stays listed, its blank segments ${download ? 'downloaded: the reload is kept, and the next clean break ends without one (38.2.0: a reload each time)' : 'never downloaded: no reload (38.2.0: a reload)'}`, async () => {
                const fake = await openPlayer(browser, debug);
                try {
                    const served = [];
                    const r = await breakThenEnd(fake, { latency: 2.5, afterEnd: async () => {
                        for (let i = 1; i <= 3; i++) {
                            fake.twitch.state.heldAds = i === 1 ? 'all' : true;
                            const p = await fake.poll();
                            const ads = segments(p.text || '').filter(s => s.includes('/ad-'));
                            if (download && ads.length) served.push(...await fake.download(ads));
                            await fake.pause(700);
                        }
                        fake.twitch.state.heldAds = false;
                    } });
                    if (download) {
                        assert.ok(served.length > 0, 'blank segments were downloaded');
                        assert.ok(r.kinds.includes('early') && !r.kinds.includes('post-ad'), JSON.stringify(r.kinds));
                        assert.equal(r.player.setSrc.length, 1);
                        assert.ok(logged(r, /blank segment\(s\) given to the player this break — reload kept/), r.lines.join('\n'));
                        // Only this break's blank segments count: the next clean break ends without a reload.
                        await fake.pause(3000);
                        const next = await breakThenEnd(fake, { latency: 2.5 });
                        assert.deepEqual(next.kinds, ['post-ad'], next.lines.join('\n'));
                    } else {
                        assert.deepEqual(r.kinds, ['post-ad']);
                        assert.deepEqual(r.player.setSrc, []);
                    }
                } finally { await fake.close(); }
            });
        }

        await t.test('HEVC stream moved to AVC for the break: one reload during the break (38.2.0: two), and one at its end to bring HEVC back', async () => {
            // The stream is HEVC from the player's first request (the engine keeps the first master).
            const fake = await openFakeTwitch(browser, script, { ...debug, page: playerPage(), worker: false });
            try {
                fake.twitch.state.enhanced = true;
                await fake.useVariant('-1440p60.');
                await fake.autoPoll(300);
                await fake.pause(1500);
                await drive(fake, { latency: 2.5 });
                fake.twitch.state.mainAds = true;
                await until(fake, 'the reload to AVC at the start of the break', p => p.setSrc.length >= 1, 10000);
                // The reloaded player now plays the AVC variant the modified master puts in place of the HEVC one.
                await fake.useVariant('-chunked.');
                await fake.pause(4000);
                const during = (await player(fake)).setSrc;
                // 38.2.0: the poll that asked the AVC reload also stripped the whole HEVC playlist with nothing cached, and
                // a full early reload followed at once (a new session, often a new ad).
                assert.equal(during.length, 1, 'one reload during the break: ' + JSON.stringify(during));
                await fake.expectLine(/Early reload held — the player was reloaded less than 3 s ago/);
                const r = await endAndCollect(fake);
                assert.ok(!r.kinds.includes('post-ad'), 'no end without reload on a player moved to AVC: ' + JSON.stringify(r.kinds));
                assert.ok(r.player.setSrc.length > during.length, 'a reload at the end of the break');
            } finally { await fake.close(); }
        });

        await t.test('guard: matteo12sa_nativeAdEnd = false: a full reload at the end of every break, as in 38.2.0', async () => {
            const fake = await openPlayer(browser, { storage: { matteo12sa_debug: '1', matteo12sa_nativeAdEnd: 'false' } });
            try {
                const r = await breakThenEnd(fake, { latency: 2.5 });
                assert.deepEqual(r.kinds, ['early']);
                assert.deepEqual(r.player.setSrc, [FULL_RELOAD]);
            } finally { await fake.close(); }
        });

        await t.test('guard: after an end without reload, a frozen picture is still nudged and a stuck player still restarted', async () => {
            const frozen = await openPlayer(browser, debug);
            try {
                await breakThenEnd(frozen, { latency: 2.5, settle: 800 });
                const before = await player(frozen);
                await drive(frozen, { framesFrozen: true });
                await until(frozen, 'a nudge for the frozen picture', p => p.pauses > before.pauses || p.setSrc.length > before.setSrc.length, 12000);
            } finally { await frozen.close(); }
            const stuck = await openPlayer(browser, debug);
            try {
                await breakThenEnd(stuck, { latency: 2.5, settle: 1000 });
                const before = await player(stuck);
                const stall = setInterval(() => drive(stuck, { stalled: true, readyState: 2, networkState: 2 }).catch(() => {}), 300);
                try {
                    await until(stuck, 'a restart of the stuck player', p => p.pauses > before.pauses || p.setSrc.length > before.setSrc.length, 30000);
                } finally { clearInterval(stall); }
            } finally { await stuck.close(); }
        });

        // Picture in picture: a reload would close it, so the script only pauses and plays; a player that needs nothing
        // gets nothing (38.2.0: a pause and play at the end of every break).
        for (const latency of [2.5, 9]) {
            await t.test(`picture in picture, ${latency} s behind live: ${latency > 7 ? 'a pause and play, no reload (guard)' : 'nothing at all (38.2.0: a pause and play)'}`, async () => {
                const fake = await openPlayer(browser, debug);
                try {
                    await fake.page.evaluate(() => Object.defineProperty(Document.prototype, 'pictureInPictureElement', { configurable: true, get() { return document.querySelector('video'); } }));
                    const pausesBefore = (await player(fake)).pauses;
                    const r = await breakThenEnd(fake, { latency, set: { ahead: 1 } });
                    assert.deepEqual(r.player.setSrc, []);
                    assert.equal(r.player.pauses > pausesBefore, latency > 7, 'pauses: ' + pausesBefore + ' → ' + r.player.pauses);
                    assert.equal(r.player.paused, false);
                } finally { await fake.close(); }
            });
        }

        await t.test('guard: the 360p backup (autoplay) carried the break: a full reload brings the quality back', async () => {
            const fake = await openPlayer(browser, debug);
            try {
                // Every Source type is refused: the engine falls back to the 360p one.
                fake.twitch.state.fail.gql = { site: 500, popout: 500, mobile_web: 500, embed: 500 };
                const r = await breakThenEnd(fake, { latency: 2.5 });
                assert.ok(logged(r, /End-of-break reload: autoplay \(360p\)/), r.lines.join('\n'));
                assert.deepEqual(r.kinds, ['early']);
                assert.deepEqual(r.player.setSrc, [FULL_RELOAD]);
            } finally { await fake.close(); }
        });
    });
}

// 38.4.0: an ad break as Twitch ends it since December 2026 (the fake's heldBreak, see held-break.cjs), with every backup
// carrying the ad unless told otherwise. hole: { gap, ahead }: at the start of the break the player is stuck before a hole
// (the ad's blank video has no picture), with `ahead` s of live video downloaded `gap` s past the playhead (gap 0: none);
// put inside that video it plays again, unless stuckAfterJump; next: [from, to], more video downloaded further on, past a
// second hole (s from the playhead). Returns as endAndCollect, plus the moment the engine
// ended the break (its first request to reload, or to check, the player: the reload to AVC at the start of an HEVC
// break does not count), the moves in the video and their moments, and the moves made before the first reload.
async function heldBreakOnPage(fake, { latency = 2.5, set = {}, backups = true, ads = [[4, 8]], hold = 12, hole = null, stuckAfterJump = false, beforeEnd = null, settle = 4500 } = {}) {
    await drive(fake, { latency, ...set });
    const state = fake.twitch.state;
    const from = await fake.messageCount();
    const lines = fake.consoleLines.length;
    const base = state.seq + 1;
    state.heldBreak = { ads: ads.map(([at, length]) => [base + at, length]), hold, backups };
    try {
        await until(fake, 'the banner shows during the break', p => p.banner && p.banner.shown, 20000);
        let t0 = null;
        if (hole) {
            t0 = await fake.page.evaluate(() => window.__player.time);
            await drive(fake, { stalled: true, readyState: 1, networkState: 2, resumeAt: hole.gap && !stuckAfterJump ? t0 + hole.gap : null,
                ranges: [[0, t0 + 0.2], ...(hole.gap ? [[t0 + hole.gap, t0 + hole.gap + hole.ahead]] : []), ...(hole.next ? [[t0 + hole.next[0], t0 + hole.next[1]]] : [])] });
        }
        if (beforeEnd) await beforeEnd();
        const end = Date.now() + 60000;
        while (Date.now() < end && !(await reloadKinds(fake, from)).some(k => k === 'post-ad' || k === 'early')) await fake.pause(100);
        const endAt = Date.now();
        await fake.pause(settle);
        const kinds = await reloadKinds(fake, from);
        // endMessageAt: when the page got the engine's end of the break (page clock, as seekTimes).
        const { seeks, seekTimes, reloadAt, endMessageAt } = await fake.page.evaluate(from => {
            const f = window.__fixture;
            const k = f.messages.findIndex((m, i) => i >= from && m?.key === 'ReloadPlayer' && (m.kind === 'post-ad' || m.kind === 'early'));
            return { seeks: window.__player.seeks.slice(), seekTimes: window.__player.seekTimes.slice(), reloadAt: window.__player.setSrc.at(-1)?.at ?? Infinity,
                endMessageAt: k === -1 ? Infinity : f.times[k] };
        }, from);
        // A reload is followed by the script's own move to the live edge: only the moves before it are the hole's.
        const movesBeforeReload = seeks.filter((v, k) => seekTimes[k] < reloadAt);
        const r = { kinds, endAt, endMessageAt, t0, seeks, seekTimes, reloadAt, movesBeforeReload, player: await player(fake), lines: fake.consoleLines.slice(lines) };
        r.detail = 'reloads ' + JSON.stringify(kinds) + ', moves ' + JSON.stringify(seeks) + ' (hole at ' + t0 + '), ' + JSON.stringify(r.player.setSrc) + '\n' + r.lines.join('\n');
        return r;
    } finally {
        state.heldBreak = null;
    }
}

for (const [name, executablePath] of testBrowsers({ firstOnly: true })) {
    test(`${name}: end of a break on Twitch's live mark, page side (38.4.0)`, { timeout: 600000 }, async t => {
        const browser = await chromium.launch({ executablePath, headless: true });
        t.after(() => browser.close());
        const debug = { storage: { matteo12sa_debug: '1' } };

        await t.test('every backup carries the ad, the player plays 2.5 s behind live when the break ends: no reload (38.3.0: a full reload, a new session that Twitch can give its own ad)', async () => {
            const fake = await openPlayer(browser, debug);
            try {
                const r = await heldBreakOnPage(fake);
                assert.deepEqual(r.kinds, ['post-ad'], r.detail);
                assert.deepEqual(r.player.setSrc, [], r.detail);
                assert.ok(logged(r, /^Retour au direct sans rechargement/), r.detail);
                assert.equal(r.player.banner?.shown ?? false, false, 'the banner is gone');
                assert.deepEqual(fake.pageErrors, []);
            } finally { await fake.close(); }
        });

        await t.test('every backup carries the ad (blank video), 5 s behind live with 4.5 s downloaded ahead when the break ends: no move ahead, no reload (38.4.0 before 8 Dec: a 3.4 s move, after which Twitch\'s player started again from the first segment after the ad, 9.3 s behind live; 38.3.0: a full reload)', async () => {
            const fake = await openPlayer(browser, debug);
            try {
                const r = await heldBreakOnPage(fake, { latency: 5, set: { ahead: 4.5 } });
                assert.deepEqual(r.seeks, [], r.detail);
                assert.deepEqual(r.kinds, ['post-ad'], r.detail);
                assert.deepEqual(r.player.setSrc, [], r.detail);
                assert.ok(logged(r, /^Retour au direct sans rechargement \(retard 5\.0 s\)$/), r.detail);
            } finally { await fake.close(); }
        });

        await t.test('guard: a clean backup carried the break, 5 s behind live with 4.5 s downloaded ahead: the move ahead of 38.3.0 is kept (no blank video, no hole)', async () => {
            const fake = await openPlayer(browser, debug);
            try {
                const r = await heldBreakOnPage(fake, { backups: false, latency: 5, set: { ahead: 4.5 } });
                assert.equal(r.seeks.length, 1, r.detail);
                assert.ok(r.lines.includes('Moving 3.4s ahead in the downloaded video (5.0s → 1.6s behind live)'), r.detail);
                assert.deepEqual(r.kinds, ['post-ad'], r.detail);
                assert.deepEqual(r.player.setSrc, [], r.detail);
            } finally { await fake.close(); }
        });

        await t.test('every backup carries the ad, the player is stuck in the hole the ad left: 3 s after Twitch\'s mark it moves into the live video downloaded past the hole, before the end of the break, and no reload follows (38.3.0: stuck until a full reload)', async () => {
            const fake = await openPlayer(browser, debug);
            try {
                // Twitch's pace (a poll every 2 s): the end of the break comes 4 s after the mark, after the check.
                await fake.autoPoll(2000);
                const r = await heldBreakOnPage(fake, { ads: [[3, 3]], hold: 8, hole: { gap: 6, ahead: 8 } });
                assert.equal(r.seeks.length, 1, r.detail);
                assert.ok(r.seeks[0] >= r.t0 + 6 && r.seeks[0] < r.t0 + 7, r.detail);
                // At Twitch's pace the check 3 s after the release comes about 1 s before the end of the break, whose own check
                // would move past the hole too, at once.
                assert.ok(r.endMessageAt - r.seekTimes[0] >= 300, 'the move came ' + (r.endMessageAt - r.seekTimes[0]) + ' ms before the end of the break\n' + r.detail);
                assert.ok(logged(r, /^Image figée après la pub : saut de [\d.]+ s dans la vidéo déjà chargée$/), r.detail);
                assert.deepEqual(r.kinds, ['post-ad'], r.detail);
                assert.deepEqual(r.player.setSrc, [], r.detail);
            } finally { await fake.close(); }
        });

        await t.test('the same with Twitch\'s mark and the end of the break close together: the end-of-break check moves past the hole, no reload (38.3.0: a full reload)', async () => {
            const fake = await openPlayer(browser, debug);
            try {
                const r = await heldBreakOnPage(fake, { hole: { gap: 10, ahead: 8 } });
                assert.equal(r.seeks.length, 1, r.detail);
                assert.ok(r.seeks[0] >= r.t0 + 10, r.detail);
                assert.deepEqual(r.kinds, ['post-ad'], r.detail);
                assert.deepEqual(r.player.setSrc, [], r.detail);
            } finally { await fake.close(); }
        });

        await t.test('guard: stuck with nothing downloaded past the hole: no move, a full reload at the end of the break', async () => {
            const fake = await openPlayer(browser, debug);
            try {
                const r = await heldBreakOnPage(fake, { hole: { gap: 0 } });
                assert.deepEqual(r.movesBeforeReload, [], r.detail);
                assert.deepEqual(r.player.setSrc, [FULL_RELOAD], r.detail);
            } finally { await fake.close(); }
        });

        await t.test('guard: moved past the hole but still stuck: a full reload 3 s later, not a second move into the video further on', async () => {
            const fake = await openPlayer(browser, debug);
            try {
                const r = await heldBreakOnPage(fake, { hole: { gap: 10, ahead: 2, next: [14, 20] }, stuckAfterJump: true, settle: 6000 });
                assert.equal(r.movesBeforeReload.length, 1, r.detail);
                assert.ok(r.movesBeforeReload[0] >= r.t0 + 10, r.detail);
                assert.deepEqual(r.player.setSrc, [FULL_RELOAD], r.detail);
                assert.ok(r.reloadAt - r.seekTimes[0] >= 2500, 'the reload came ' + (r.reloadAt - r.seekTimes[0]) + ' ms after the move\n' + r.detail);
            } finally { await fake.close(); }
        });

        await t.test('guard: paused by the viewer during the break, a hole in the video: no move, no reload, still paused', async () => {
            const fake = await openPlayer(browser, debug);
            try {
                let plays;
                const r = await heldBreakOnPage(fake, { hole: { gap: 10, ahead: 8 }, beforeEnd: async () => {
                    await fake.page.click('[data-a-target="player-play-pause-button"]');
                    plays = (await player(fake)).plays;
                } });
                assert.deepEqual(r.seeks, [], r.detail);
                assert.deepEqual(r.player.setSrc, [], r.detail);
                assert.equal(r.player.paused, true);
                assert.equal(r.player.plays, plays, 'play() never called');
            } finally { await fake.close(); }
        });

        await t.test('guard: a clean backup carried the break: it ends without a reload, as in 38.3.0, and sooner', async () => {
            const fake = await openPlayer(browser, debug);
            try {
                const r = await heldBreakOnPage(fake, { backups: false });
                assert.deepEqual(r.kinds, ['post-ad'], r.detail);
                assert.deepEqual(r.player.setSrc, [], r.detail);
            } finally { await fake.close(); }
        });

        await t.test('guard: HEVC stream moved to AVC for the break: the reload at its end is kept, to bring HEVC back', async () => {
            const fake = await openFakeTwitch(browser, script, { ...debug, page: playerPage(), worker: false });
            try {
                fake.twitch.state.enhanced = true;
                await fake.useVariant('-1440p60.');
                await fake.autoPoll(300);
                await fake.pause(1500);
                const r = await heldBreakOnPage(fake, { beforeEnd: () => fake.useVariant('-chunked.') });
                assert.ok(!r.kinds.includes('post-ad'), r.detail);
                assert.ok(r.player.setSrc.length >= 2, 'the reload to AVC, then the one back: ' + r.detail);
            } finally { await fake.close(); }
        });

        await t.test('opt-out: with matteo12sa_releaseGapSeek = false no move; the end-of-break check reloads the stuck player', async () => {
            const fake = await openPlayer(browser, { storage: { matteo12sa_debug: '1', matteo12sa_releaseGapSeek: 'false' } });
            try {
                const r = await heldBreakOnPage(fake, { hole: { gap: 10, ahead: 8 } });
                assert.deepEqual(r.movesBeforeReload, [], r.detail);
                assert.deepEqual(r.player.setSrc, [FULL_RELOAD], r.detail);
            } finally { await fake.close(); }
        });
    });
}
