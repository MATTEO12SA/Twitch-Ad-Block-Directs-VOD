'use strict';
// 39.1.0: exercise the actual functions in the shipped file. No network or real delays.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { legacySource } = require('./helpers.cjs');

const source = [...legacySource.matchAll(/^    (?:async )?function \w+\([^\n]*\) \{\n[\s\S]*?^    \}$/gm)]
    .map(m => m[0]).join('\n');
const media = 'https://fixture.invalid/live.m3u8?version=1';
const master = 'https://fixture.invalid/api/channel/hls/test.m3u8?token=test';
const variant = (resolution, fps, url) => '#EXT-X-STREAM-INF:BANDWIDTH=2000000,RESOLUTION=' +
    resolution + ',FRAME-RATE=' + fps + ',CODECS="avc1.4d"\n' + url + '\n';
const playlist = (n, count = 3) => '#EXTM3U\n#EXT-X-MEDIA-SEQUENCE:' + n + '\n#EXT-X-TWITCH-LIVE-SEQUENCE:' + n +
    '\n' + Array.from({ length: count }, (_, k) => '#EXTINF:2,live\nhttps://fixture.invalid/' + (n + k) + '.ts\n').join('');
function engine() {
    let now = 1800000000000;
    class Clock extends Date { static now() { return now; } }
    const messages = [];
    const scope = vm.createContext({ Date: Clock, Blob, Request, Headers, Response, URL, AbortController, atob,
        setTimeout, clearTimeout, postMessage: m => messages.push(m), messages,
        location: { href: 'https://www.twitch.tv/test' } });
    vm.runInContext(source + '\ndeclareOptions(globalThis);', scope);
    scope.WarmBackupTypes = [];
    scope.vaftLog = () => {};
    scope.postTwitchWorkerMessage = () => {};
    scope.advance = ms => { now += ms; };
    scope.fetch = async () => { throw Error('unplanned request'); };
    scope.window = scope;
    const stream = scope.createStreamInfo('test', '', '');
    scope.StreamInfos.test = scope.StreamInfosByUrl[media] = stream;
    stream.Urls[media] = { Codecs: 'avc1.4d', Resolution: '1920x1080', FrameRate: 60 };
    return { scope, stream, lane: scope.tableLane(stream, media) };
}

test('prefer 720p30 over 360p60 for a 1080p60 player, fps still breaks ties', () => {
    const { scope, stream } = engine();
    const text = '#EXTM3U\n' + variant('640x360', 60, 'low') + variant('1280x720', 30, 'better');
    assert.equal(scope.tablePickVariant(text, stream.Urls[media]).url, 'better');
    assert.equal(scope.tablePickVariant(text + variant('1280x720', 60, 'best'), stream.Urls[media]).url, 'best');
});

test('one in-flight warm-up is shared with the ad search and released afterwards', async () => {
    const { scope, stream, lane } = engine();
    let tokens = 0, masters = 0;
    scope.WarmBackupTypes = ['mobile_feed'];
    scope.getAccessToken = async () => {
        tokens++;
        return Response.json({ streamPlaybackAccessToken: { value: 'sample', signature: 'sample' } });
    };
    const fetch = async () => { masters++; return new Response('#EXTM3U\n' + variant('1920x1080', 60, media)); };
    const opening = scope.tableWarm(stream, fetch);
    stream.IsShowingAd = lane.breakActive = true;
    lane.mainSeenAt = scope.Date.now();
    assert.equal(await scope.tableOpenBackup(stream, lane, fetch, lane.generation), true);
    await opening;
    assert.deepEqual([tokens, masters, stream.BackupOpening.size], [1, 1, 0]);
    assert.equal(lane.backup.url, media);
});

for (const fault of ['stale', 'stale at startup', 'html', 'expired', 'ended', 'missing numbers', 'invalid numbers']) {
    test('an unusable backup yields to the next type: ' + fault, async () => {
        const { scope, stream, lane } = engine();
        stream.IsShowingAd = lane.breakActive = true;
        lane.mainSeenAt = scope.Date.now();
        lane.mainEdge = fault === 'stale at startup' ? null : 100;
        scope.BackupPlayerTypes = ['mobile_feed', 'site'];
        for (const type of scope.BackupPlayerTypes) {
            stream.BackupEncodingsM3U8Cache[type] = '#EXTM3U\n' + variant('1920x1080', 60, type);
            stream.BackupSessionStartedAt[type] = scope.Date.now();
        }
        let polls = 0, firstTypePolls = 0;
        scope.setTimeout = (fn, ms) => {
            if (ms === 1000 || ms === 500) {
                scope.advance(ms);
                queueMicrotask(fn);
            }
        };
        await scope.tablePollBackup(stream, lane, async url => {
            polls++;
            if (url === 'site') return new Response(playlist(100));
            firstTypePolls++;
            if (fault === 'invalid numbers') return new Response(playlist(1).replace('LIVE-SEQUENCE:1', 'LIVE-SEQUENCE:1x'));
            if (fault === 'expired') return new Response('', { status: 403 });
            if (fault === 'html') return new Response('<html>error</html>');
            if (fault === 'ended') return new Response(playlist(1) + '#EXT-X-ENDLIST\n');
            if (fault === 'missing numbers') return new Response(playlist(1).replace(/^#EXT-X-TWITCH-LIVE-SEQUENCE:.*\n/m, ''));
            return new Response(playlist(1));
        });
        assert.ok(polls <= 13);
        assert.equal(firstTypePolls, fault.startsWith('stale') ? 7 : 1);
        assert.equal(lane.backup.playerType, 'site');
        assert.ok(lane.rows.get(100).backup);
    });
}

test('no backup reads after a continuous return, and only the active backup may fill a gap', async () => {
    const { scope, lane, stream } = engine();
    lane.mainSeenAt = lane.breakEndedAt = scope.Date.now();
    lane.backup = { playerType: 'mobile_feed' };
    let count = 0;
    await scope.tablePollBackup(stream, lane, async () => { count++; });
    assert.equal(count, 0);
    lane.tailGap = true;
    assert.equal(scope.tableWantsBackup(lane, scope.Date.now()), true);
    scope.advance(20001);
    lane.mainSeenAt = scope.Date.now();
    assert.equal(scope.tableWantsBackup(lane, scope.Date.now()), false);
    assert.deepEqual(scope.messages, []);
});

test('an existing backup gets time to fill one missing number at the end of a break', () => {
    const { scope, stream, lane } = engine();
    scope.tableObserve(media, playlist(10), stream);
    lane.tailGap = true;
    lane.breakEndedAt = scope.Date.now();
    lane.backup = { playerType: 'mobile_feed' };
    lane.backupFirst = 10;
    scope.tableAbsorb(lane, scope.tableParse(playlist(14)), 'main');
    const before = scope.tableServe(stream, lane, scope.Date.now(), false);
    assert.equal(before.hi, 12);
    scope.advance(1000);
    scope.tableAbsorb(lane, scope.tableParse(playlist(13, 1)), 'backup');
    const after = scope.tableServe(stream, lane, scope.Date.now(), false);
    assert.equal(after.hi, 16);
    assert.equal(after.used.newBackup, 1);
});

test('a late opening poll cannot announce blank video after the break is over', async () => {
    const { scope, lane } = engine();
    let release;
    scope.tablePollBackup = () => { lane.backupPolling = true; };
    scope.setTimeout = fn => { release = fn; };
    scope.SimulatedAdsDepth = 1;
    const pending = scope.processPlaylist(media, playlist(11), scope.fetch);
    scope.SimulatedAdsDepth = 0;
    const current = await scope.processPlaylist(media, playlist(14), scope.fetch);
    const count = scope.messages.length;
    lane.backupPolling = false;
    release();
    assert.equal(await pending, current);
    assert.equal(scope.messages.length, count);
});

test('a missing media sequence cannot leave ad files unfiltered', () => {
    const { scope, lane } = engine();
    const parsed = scope.tableParse('#EXTM3U\n#EXTINF:2,ad\nhttps://fixture.invalid/ad.ts\n');
    scope.tableAbsorbBlanks(lane, parsed, scope.Date.now());
    assert.ok(scope.AdSegmentCache.has('https://fixture.invalid/ad.ts'));
    assert.equal(lane.mainEdge, null);
});

test('per-quality media offsets and MAP discontinuities survive a sliding window', async () => {
    const { scope, stream } = engine();
    const low = media + '&low=1';
    scope.StreamInfosByUrl[low] = stream;
    scope.tableObserve(media, playlist(10), stream);
    const second = playlist(10).replace('MEDIA-SEQUENCE:10', 'MEDIA-SEQUENCE:110');
    scope.tableObserve(low, second, stream);
    stream.TableActive = true;
    assert.match(await scope.processPlaylist(low, second, scope.fetch), /MEDIA-SEQUENCE:110\n/);
    const { scope: b, stream: s } = engine();
    s.TableActive = true;
    const first = playlist(1, 15).replace('#EXTINF', '#EXT-X-DISCONTINUITY-SEQUENCE:7\n#EXT-X-MAP:URI="a"\n#EXTINF')
        .replace('1.ts\n', '1.ts\n#EXT-X-MAP:URI="b"\n');
    const before = await b.processPlaylist(media, first, b.fetch);
    assert.match(before, /DISCONTINUITY-SEQUENCE:7\n/);
    assert.match(before, /#EXT-X-DISCONTINUITY\n#EXT-X-MAP:URI="b"/);
    const after = await b.processPlaylist(media, playlist(2, 15).replace('#EXTINF', '#EXT-X-MAP:URI="b"\n#EXTINF'), b.fetch);
    assert.match(after, /DISCONTINUITY-SEQUENCE:8\n/);
});

test('URL and Request, query strings, and a failed cached-variant check do not break a good master', async () => {
    const { scope, stream } = engine();
    stream.EncodingsM3U8 = '#EXTM3U\n' + variant('1920x1080', 60, media);
    const old = 'https://fixture.invalid/audio.m3u8';
    scope.StreamInfosByUrl[old] = stream;
    let reads = 0;
    scope.fetch = async input => {
        if (String(input) === master) return new Response(stream.EncodingsM3U8);
        if (++reads === 1) throw new TypeError('simulated network error');
        assert.equal(input.headers.get('X-Fixture'), 'test');
        return new Response(playlist(20) + '#EXT-X-DATERANGE:ID="slot",CLASS="twitch-maf-ad"\n');
    };
    scope.hookWorkerFetch();
    assert.match(await (await scope.fetch(new URL(master))).text(), /EXT-X-STREAM-INF/);
    assert.equal(scope.StreamInfosByUrl[old], undefined);
    assert.equal(stream.Retired, true);
    const response = await scope.fetch(new Request(media, { headers: { 'X-Fixture': 'test' } }));
    assert.doesNotMatch(await response.text(), /twitch-maf-ad/);
    scope.AdSegmentCache.set(media, 1);
    for (const url of [new URL(media), new Request(media)]) await scope.fetch(url);
    assert.equal(scope.BlankSegmentsServed, 2);
    assert.equal(reads, 2);
});

test('GraphQL Request and case-insensitive headers, isolated batch edits and untouched caller objects', async () => {
    const { scope } = engine();
    const sent = [];
    scope.fetch = async (input, init) => sent.push(await new Request(input, init).text());
    scope.hookFetch();
    const gql = 'https://gql.twitch.tv/gql';
    const ops = ['PlaybackAccessToken', 'OtherOperation', 'PlaybackAccessToken'].map((operationName, i) =>
        ({ operationName, variables: { playerType: i === 2 ? 'picture-by-picture' : 'site' } }));
    const init = { method: 'POST', headers: { authorization: 'fixture' }, body: JSON.stringify(ops) };
    await scope.fetch(gql, init);
    assert.equal(scope.AuthorizationHeader, 'fixture');
    assert.equal(init.body, JSON.stringify(ops));
    await scope.fetch(new Request(gql, { ...init, headers: { authorization: 'fixture2' } }));
    assert.equal(scope.AuthorizationHeader, 'fixture2');
    for (const body of sent) assert.deepEqual(JSON.parse(body).map(op => op.variables.playerType), ['popout', 'site', 'picture-by-picture']);
    await scope.fetch('https://example.invalid/gql', init);
    assert.equal(scope.AuthorizationHeader, 'fixture2');
    assert.equal(sent.at(-1), init.body);
});
