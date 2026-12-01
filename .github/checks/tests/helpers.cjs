'use strict';

const fs = require('node:fs');
const path = require('node:path');
// VAFT_TEST_SCRIPT runs every check on another copy of the script: an older release, or a copy broken on purpose by
// mutants.cjs to prove the checks notice it.
const scriptPath = process.env.VAFT_TEST_SCRIPT || path.join(__dirname, '..', '..', '..', 'vaft.user.js');
const source = fs.readFileSync(scriptPath, 'utf8').replace(/\r\n/g, '\n');
// A broken copy differs from the published file by design: the checks that only guard the exact text (fingerprint,
// version, documented changes) are skipped then, so what is measured is whether a behaviour check notices the bug.
const isMutant = process.env.VAFT_TEST_MUTANT === '1';
const marker = '// VOD pre-roll:';
const markerOffset = source.indexOf(marker);
if (markerOffset === -1) throw new Error('VOD integration marker is missing');
// 38.0.8: the client-side ads module follows the VOD module.
const clientAdsMarker = '// Client-side ads (MATTEO12SA';
const clientAdsOffset = source.indexOf(clientAdsMarker);
if (clientAdsOffset === -1) throw new Error('client-side ads marker is missing');
const vodSource = source.slice(source.indexOf('(() => {', markerOffset), clientAdsOffset).trimEnd() + '\n';
// 38.0.9: the missed-ad alarm module follows the client-side ads module.
const alarmMarker = '// Missed-ad alarm (MATTEO12SA';
const alarmOffset = source.indexOf(alarmMarker);
if (alarmOffset === -1) throw new Error('missed-ad alarm marker is missing');
const clientAdsSource = source.slice(source.indexOf('(() => {', clientAdsOffset), alarmOffset).trimEnd() + '\n';
const alarmSource = source.slice(source.indexOf('(() => {', alarmOffset));
const legacySource = source.slice(0, markerOffset).trim();
const addonSource = fs.readFileSync(path.join(__dirname, 'fixtures', 'vod-addon-0.1.0.js'), 'utf8').replace(/\r\n/g, '\n');

// Fictional, minimal values only; no user identifiers, cookies or tracking links.
function makeAdUrl(patch = {}) {
    const params = new URLSearchParams({
        rt: 'vast3', bp: 'preroll', pbid: 'twitch',
        u: 'https://www.twitch.tv/videos/123456789',
        pj: JSON.stringify({ delivery_type: 'csai', adunit: 'web_csai', v: 'ARCHIVE' }),
        slots: JSON.stringify([{ id: 'twitch-player-ui', mt: 'v' }]),
        ...patch
    });
    return 'https://edge.ads.twitch.tv/2018-01-01/3p/ads?' + params;
}

// Browser tests only: Playwright is loaded on demand, so the Node tests run without it.
function loadChromium() {
    return require(require.resolve('playwright', { paths: [process.env.VAFT_TEST_NODE_MODULES || process.cwd()] })).chromium;
}
// Edge and Chrome at their Windows locations when present, else Playwright's Chromium; VAFT_TEST_EXECUTABLE picks one.
function testBrowsers({ firstOnly = false } = {}) {
    if (process.env.VAFT_TEST_EXECUTABLE) return [['Selected browser', process.env.VAFT_TEST_EXECUTABLE]];
    const installed = [
        ['Edge', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'],
        ['Chrome', 'C:/Program Files/Google/Chrome/Application/chrome.exe']
    ].filter(([, executable]) => fs.existsSync(executable));
    if (!installed.length) return [['Chromium', undefined]];
    // A broken copy only needs to be seen failing once: one browser is enough.
    return firstOnly || isMutant ? installed.slice(0, 1) : installed;
}

module.exports = { source, legacySource, vodSource, clientAdsSource, alarmSource, addonSource, makeAdUrl, loadChromium, testBrowsers, isMutant };
