'use strict';

const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const SITE_URL = process.env.HUMANITY_SITE_URL || 'https://echoairgroup.github.io/HUMANITY/';
const API_ROOT = (process.env.HUMANITY_API_ROOT || 'https://humanity-api-jyk5.onrender.com/api').replace(/\/$/, '');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function waitForStableApi() {
  let previousUptime = null;
  let stableSince = Date.now();
  let stableIntervals = 0;

  for (let attempt = 1; attempt <= 42; attempt += 1) {
    try {
      const response = await fetch(API_ROOT + '/health', { cache: 'no-store' });
      assert.equal(response.status, 200, 'HUMANITY API health endpoint should return HTTP 200');
      const health = await response.json();
      assert.equal(health.ok, true);
      assert.equal(health.database, true, 'Neon should be connected while testing the browser UI');
      const uptime = Number(health.uptimeSeconds || 0);

      if (previousUptime !== null && uptime > previousUptime && uptime - previousUptime <= 12) {
        stableIntervals += 1;
      } else {
        stableIntervals = 0;
        stableSince = Date.now();
      }
      previousUptime = uptime;

      const stableFor = Date.now() - stableSince;
      console.log('API stability ' + attempt + '/42: uptime=' + uptime +
        's, stable=' + Math.floor(stableFor / 1000) + 's');
      if (uptime >= 20 && stableIntervals >= 5 && stableFor >= 30000) {
        console.log('PASS: API and Neon are stable for browser tests.');
        return;
      }
    } catch (error) {
      previousUptime = null;
      stableIntervals = 0;
      stableSince = Date.now();
      console.log('API is not ready yet: ' + error.message);
    }
    await sleep(5000);
  }
  throw new Error('The HUMANITY API did not become stable in time for browser checks.');
}

async function layoutMetrics(page, viewSelector) {
  return page.evaluate(selector => {
    const view = document.querySelector(selector);
    const footer = document.querySelector('.site-footer');
    const shell = document.querySelector('.site-shell');
    const lobby = document.querySelector('#party-lobby');
    const intro = document.querySelector('#view-party .party-intro');
    const rect = element => {
      if (!element) return null;
      const box = element.getBoundingClientRect();
      return {
        top: box.top + window.scrollY,
        bottom: box.bottom + window.scrollY,
        left: box.left,
        right: box.right,
        width: box.width,
        height: box.height
      };
    };
    return {
      viewportWidth: window.innerWidth,
      documentWidth: document.documentElement.scrollWidth,
      view: rect(view),
      footer: rect(footer),
      shell: rect(shell),
      lobby: rect(lobby),
      intro: rect(intro),
      footerLinks: Array.from(document.querySelectorAll('.footer-links a, .footer-links button'))
        .filter(element => element.getClientRects().length)
        .map(rect),
      lobbyPanels: [
        ['play panel', document.querySelector('#view-party .party-play-panel')],
        ['orbital scene', document.querySelector('#view-party .party-centre-scene')],
        ['open rooms', document.querySelector('#view-party .public-rooms-card')]
      ].filter(([, element]) => element && element.getClientRects().length)
        .map(([name, element]) => ({ name, ...rect(element) })),
      sidebarVisible: Boolean(document.querySelector('#view-party .party-sidebar') &&
        document.querySelector('#view-party .party-sidebar').getClientRects().length),
      lobbyMainDisplay: getComputedStyle(document.querySelector('#view-party .party-lobby-main')).display
    };
  }, viewSelector);
}

async function checkLayout(page, view, width) {
  const metrics = await layoutMetrics(page, view);
  assert.ok(metrics.view && metrics.footer, view + ' and footer should both exist');
  assert.ok(
    metrics.documentWidth <= width + 1,
    view + ' should not create horizontal page overflow at ' + width + 'px (document=' + metrics.documentWidth + ')'
  );
  assert.ok(
    metrics.footer.top >= metrics.view.bottom - 1,
    view + ' must finish before the footer starts at ' + width + 'px'
  );
  if (view === '#view-party' && metrics.lobby) {
    assert.ok(
      metrics.footer.top >= metrics.lobby.bottom - 1,
      'Globe Rush lobby must not overlap the footer at ' + width + 'px'
    );
    if (metrics.intro) {
      assert.ok(
        metrics.lobby.top >= metrics.intro.bottom - 1,
        'Globe Rush intro and lobby must not overlap at ' + width + 'px'
      );
    }
    assert.equal(metrics.sidebarVisible, false,
      'The optional Globe Rush sidebar must stay hidden; the lobby has exactly three main panels.');
    assert.equal(metrics.lobbyMainDisplay, 'contents',
      'The play panel and open rooms must participate directly in the three-column lobby grid.');
    assert.ok(metrics.lobbyPanels.length >= 2,
      'Globe Rush must show its play panel and open-rooms panel at ' + width + 'px.');
    for (let i = 0; i < metrics.lobbyPanels.length; i += 1) {
      for (let j = i + 1; j < metrics.lobbyPanels.length; j += 1) {
        const a = metrics.lobbyPanels[i];
        const b = metrics.lobbyPanels[j];
        const horizontalOverlap = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const verticalOverlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        assert.ok(!(horizontalOverlap > 1 && verticalOverlap > 1),
          a.name + ' must not overlap ' + b.name + ' at ' + width + 'px.');
      }
    }
  }
  for (const link of metrics.footerLinks) {
    assert.ok(link.left >= -1 && link.right <= width + 1,
      'Footer link should remain inside the viewport at ' + width + 'px');
  }
  console.log('PASS: ' + view + ' layout at ' + width + 'px — content width ' +
    metrics.documentWidth + 'px, footer top ' + Math.round(metrics.footer.top) + 'px.');
}

async function checkPrivateRoomLayout(page, width, live) {
  await page.setViewportSize({ width, height: 950 });
  await sleep(120);
  const metrics = await page.evaluate(isLive => {
    const rect = element => {
      if (!element || !element.getClientRects().length) return null;
      const box = element.getBoundingClientRect();
      return {
        top: box.top + window.scrollY,
        bottom: box.bottom + window.scrollY,
        left: box.left,
        right: box.right,
        width: box.width,
        height: box.height
      };
    };
    const selectors = isLive
      ? [
          ['game header', '#room-game-state .rush-game-header'],
          ['category cycle', '#room-game-state .category-cycle'],
          ['orb stage', '#room-game-state .orb-stage'],
          ['answer area', '#room-game-state .rush-answer-area'],
          ['used answers and player list', '#room-game-state .rush-bottom-grid']
        ]
      : [
          ['world arena', '#room-lobby-state .planet-arena'],
          ['room console', '#room-lobby-state .planet-console']
        ];
    const consoleChildren = [
      ['room code card', '#room-lobby-state .planet-room-code-card'],
      ['crew card', '#room-lobby-state .planet-console > .planet-console-card:nth-child(2)'],
      ['mission settings', '#room-lobby-state .planet-rules-card'],
      ['start button', '#room-lobby-state .planet-start-button'],
      ['crew chat', '#room-lobby-state .planet-chat-card']
    ];
    return {
      documentWidth: document.documentElement.scrollWidth,
      room: rect(document.querySelector('#party-room')),
      layout: rect(document.querySelector(isLive ? '#room-game-state' : '#room-lobby-state')),
      panels: selectors.map(([name, selector]) => ({
        name,
        box: rect(document.querySelector(selector))
      })).filter(item => item.box),
      consoleChildren: isLive ? [] : consoleChildren.map(([name, selector]) => ({
        name,
        box: rect(document.querySelector(selector))
      })).filter(item => item.box)
    };
  }, live);

  assert.ok(metrics.room && metrics.layout, 'Globe Rush room state should be visible at ' + width + 'px.');
  assert.ok(metrics.documentWidth <= width + 1,
    'Globe Rush room must not create horizontal overflow at ' + width + 'px.');
  assert.ok(metrics.panels.length >= (live ? 4 : 2),
    'Globe Rush room should display its main panels at ' + width + 'px.');
  const assertNoOverlap = items => {
    for (let i = 0; i < items.length; i += 1) {
      for (let j = i + 1; j < items.length; j += 1) {
        const a = items[i];
        const b = items[j];
        const horizontal = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left);
        const vertical = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top);
        assert.ok(!(horizontal > 1 && vertical > 1),
          a.name + ' overlaps ' + b.name + ' at ' + width + 'px.');
      }
    }
    for (const item of items) {
      assert.ok(item.box.left >= -1 && item.box.right <= width + 1,
        item.name + ' must stay inside the viewport at ' + width + 'px.');
    }
  };
  assertNoOverlap(metrics.panels);
  assertNoOverlap(metrics.consoleChildren);
  console.log('PASS: Globe Rush ' + (live ? 'live match' : 'room lobby') +
    ' has no panel overlap at ' + width + 'px.');
}

async function checkTwoPlayerRoomAndLiveGame(browser, hostPage, pageErrors) {
  let guestContext = null;
  let guestPage = null;
  const socketTrace = { host: [], guest: [] };
  const traceSockets = (page, label) => {
    page.on('websocket', socket => {
      socket.on('framereceived', data => {
        let message;
        try { message = JSON.parse(String(data)); } catch (_) { return; }
        socketTrace[label].push({
          direction: 'in',
          type: message.type,
          phase: message.phase,
          round: message.round,
          players: Array.isArray(message.players) ? message.players.length : undefined,
          countdown: message.autoStartInMs,
          startsInMs: message.startsInMs,
          code: message.code,
          message: message.message,
          errorCode: message.code && message.type === 'error' ? message.code : undefined
        });
        socketTrace[label] = socketTrace[label].slice(-40);
      });
      socket.on('framesent', data => {
        let message;
        try { message = JSON.parse(String(data)); } catch (_) { return; }
        socketTrace[label].push({ direction: 'out', type: message.type, code: message.code });
        socketTrace[label] = socketTrace[label].slice(-40);
      });
    });
  };
  traceSockets(hostPage, 'host');
  try {
    await hostPage.setViewportSize({ width: 1440, height: 950 });
    await hostPage.locator('#party-display-name').fill('LayoutHost');
    await hostPage.locator('#view-party .lobby-host-accordion > summary').click();
    await hostPage.locator('#host-visibility').selectOption('private');
    await hostPage.locator('#create-room-form button[type="submit"]').click();
    await hostPage.locator('#party-room:not([hidden])').waitFor({ state: 'visible', timeout: 25000 });
    await hostPage.waitForFunction(() => {
      const code = document.querySelector('#room-code-display');
      return code && /^[A-Z2-9]{6}$/.test(code.textContent.trim());
    }, null, { timeout: 15000 });
    const code = await hostPage.locator('#room-code-display').textContent();

    guestContext = await browser.newContext({
      viewport: { width: 375, height: 900 },
      serviceWorkers: 'block'
    });
    guestPage = await guestContext.newPage();
    guestPage.on('pageerror', error => pageErrors.push('guest: ' + error.message));
    traceSockets(guestPage, 'guest');
    const response = await guestPage.goto(SITE_URL, {
      waitUntil: 'domcontentloaded',
      timeout: 60000
    });
    assert.ok(response && response.ok(), 'The second browser should load HUMANITY.');
    await guestPage.locator('.site-footer').waitFor({ state: 'visible', timeout: 30000 });
    await dismissCookieNotice(guestPage);
    await guestPage.locator('[data-view="party"]').first().click();
    await guestPage.locator('#view-party:not([hidden])').waitFor({ state: 'visible', timeout: 10000 });
    await guestPage.locator('#party-display-name').fill('LayoutGuest');
    await guestPage.locator('#join-code').fill(String(code).trim());
    await guestPage.locator('#join-room-form button[type="submit"]').click();
    await guestPage.locator('#party-room:not([hidden])').waitFor({ state: 'visible', timeout: 25000 });

    // Wait for the host's authoritative room_state before using host-only controls.
    // The guest join acknowledgement may arrive before the host's updated room snapshot.
    const privateSettings = hostPage.locator('#planet-private-settings');
    await hostPage.waitForFunction(() => {
      const details = document.querySelector('#planet-private-settings');
      const room = document.querySelector('#party-room');
      return Boolean(details && !details.hidden && room && !room.hidden);
    }, null, { timeout: 15000 });
    await hostPage.evaluate(() => {
      const details = document.querySelector('#planet-private-settings');
      window.__privateDetailsEvents = [];
      const record = (phase, event) => {
        const target = event.target;
        const summary = details?.querySelector(':scope > summary');
        window.__privateDetailsEvents.push({
          phase,
          type: event.type,
          defaultPrevented: event.defaultPrevented,
          target: target && target.tagName,
          targetId: target && target.id,
          targetClass: target && typeof target.className === 'string' ? target.className.slice(0, 100) : '',
          summaryTarget: Boolean(target && summary && (target === summary || summary.contains(target))),
          detailsOpen: details?.open ?? null,
          clientX: event.clientX,
          clientY: event.clientY
        });
      };
      for (const type of ['pointerdown','pointerup','mousedown','mouseup','click']) {
        document.addEventListener(type, event => record('document-capture-after-app', event), true);
        document.addEventListener(type, event => record('document-bubble-after-app', event), false);
      }
      details?.addEventListener('toggle', event => {
        window.__privateDetailsEvents.push({
          phase: 'details-toggle',
          type: event.type,
          detailsOpen: details.open
        });
      });
    });
    await privateSettings.locator('summary').click();
    try {
      await hostPage.waitForFunction(() => document.querySelector('#planet-private-settings')?.open === true,
        null, { timeout: 5000 });
      await hostPage.locator('#private-capacity').waitFor({ state: 'visible', timeout: 5000 });
    } catch (error) {
      const diagnostic = await hostPage.evaluate(() => {
        const details = document.querySelector('#planet-private-settings');
        const summary = details?.querySelector('summary');
        const select = document.querySelector('#private-capacity');
        const describe = node => {
          if (!node) return null;
          const style = getComputedStyle(node);
          const rect = node.getBoundingClientRect();
          return {
            tag: node.tagName,
            hidden: Boolean(node.hidden),
            display: style.display,
            visibility: style.visibility,
            opacity: style.opacity,
            pointerEvents: style.pointerEvents,
            rect: { x:rect.x, y:rect.y, width:rect.width, height:rect.height },
            parentHidden: node.parentElement ? Boolean(node.parentElement.hidden) : null,
            parentDisplay: node.parentElement ? getComputedStyle(node.parentElement).display : null
          };
        };
        return {
          detailsOpen: details?.open ?? null,
          detailsTrace: window.__privateDetailsEvents || [],
          activeElement: document.activeElement?.tagName || null,
          hitTest: (() => {
            const rect = summary?.getBoundingClientRect();
            const hit = rect && document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
            return {
              tag: hit?.tagName || null,
              id: hit?.id || null,
              className: hit && typeof hit.className === 'string' ? hit.className.slice(0, 100) : '',
              isSummary: Boolean(hit && summary && (hit === summary || summary.contains(hit)))
            };
          })(),
          details: describe(details),
          summary: describe(summary),
          select: describe(select)
        };
      });
      throw new Error('Private lobby settings did not expand: ' + JSON.stringify({
        cause: error.message, diagnostic, pageErrors
      }));
    }

    // Make the private-room browser test an actual 1v1: capacity two, instant manual start.
    await hostPage.locator('#private-capacity').selectOption('2');
    await hostPage.locator('#private-countdown').selectOption('0');
    await hostPage.locator('#private-auto-start').uncheck();
    await hostPage.locator('#private-lobby-settings-form button[type="submit"]').click();
    await hostPage.waitForFunction(() =>
      document.querySelector('#private-settings-feedback')?.textContent.includes('Settings saved')
    , null, { timeout: 10000 });
    await hostPage.waitForFunction(() =>
      document.querySelector('#lobby-seat-count')?.textContent.trim() === '2 / 2 PLAYERS'
    , null, { timeout: 10000 });

    await hostPage.waitForFunction(() => {
      const button = document.querySelector('#room-start');
      return button && !button.disabled && !button.hidden;
    }, null, { timeout: 20000 });

    // Check the actual private-room console before starting the match.
    for (const width of [320, 375, 430, 768, 1024, 1440]) {
      await checkPrivateRoomLayout(hostPage, width, false);
    }

    await hostPage.setViewportSize({ width: 1440, height: 950 });
    await hostPage.evaluate(() => {
      const button = document.querySelector('#room-start');
      const state = window.__humanityStartDiagnostics = { events: [], websocketSends: [] };
      const buttonRect = button?.getBoundingClientRect();
      const record = (event, phase) => {
        const withinButtonBounds = Boolean(buttonRect && event.clientX >= buttonRect.left &&
          event.clientX <= buttonRect.right && event.clientY >= buttonRect.top &&
          event.clientY <= buttonRect.bottom);
        if (event.target !== button && !button?.contains(event.target) && !withinButtonBounds) return;
        state.events.push({
          event: event.type,
          phase,
          target: event.target?.tagName || null,
          targetId: event.target?.id || null,
          defaultPrevented: event.defaultPrevented,
          buttonDisabled: button?.disabled ?? null,
          buttonHidden: button?.hidden ?? null
        });
      };
      for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click']) {
        document.addEventListener(type, event => record(event, 'capture'), true);
        document.addEventListener(type, event => record(event, 'bubble'), false);
      }
      const nativeSend = WebSocket.prototype.send;
      if (!WebSocket.prototype.__humanityDiagnosticsWrapped) {
        WebSocket.prototype.send = function(data) {
          let messageType = 'unparsed';
          try {
            const message = JSON.parse(typeof data === 'string' ? data : String(data));
            messageType = message.type || messageType;
          } catch (_) {}
          state.websocketSends.push({ type: messageType, readyState: this.readyState });
          return nativeSend.apply(this, arguments);
        };
        WebSocket.prototype.__humanityDiagnosticsWrapped = true;
      }
    });
    const startButtonHitTest = await hostPage.evaluate(() => {
      const button = document.querySelector('#room-start');
      const rect = button?.getBoundingClientRect();
      const hit = rect && document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      const style = button && getComputedStyle(button);
      const describe = node => {
        if (!node) return null;
        const computed = getComputedStyle(node);
        const box = node.getBoundingClientRect();
        return {
          tag: node.tagName,
          id: node.id || null,
          className: typeof node.className === 'string' ? node.className.slice(0,140) : '',
          rect: { x:box.x, y:box.y, width:box.width, height:box.height },
          display: computed.display,
          visibility: computed.visibility,
          opacity: computed.opacity,
          pointerEvents: computed.pointerEvents,
          position: computed.position,
          zIndex: computed.zIndex,
          transform: computed.transform,
          transformStyle: computed.transformStyle,
          backfaceVisibility: computed.backfaceVisibility,
          perspective: computed.perspective,
          overflow: computed.overflow,
          clipPath: computed.clipPath,
          contain: computed.contain,
          isolation: computed.isolation
        };
      };
      const layers = rect ? document.elementsFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2) : [];
      const ancestors = [];
      for (let node = button; node && ancestors.length < 8; node = node.parentElement) ancestors.push(describe(node));
      return {
        rect: rect ? { x:rect.x, y:rect.y, width:rect.width, height:rect.height } : null,
        hitTag: hit?.tagName || null,
        hitId: hit?.id || null,
        hitClass: hit && typeof hit.className === 'string' ? hit.className.slice(0,100) : '',
        hitIsButton: Boolean(hit && button && (hit === button || button.contains(hit))),
        pointerEvents: style?.pointerEvents || null,
        zIndex: style?.zIndex || null,
        disabled: button?.disabled ?? null,
        hidden: button?.hidden ?? null,
        buttonStyle: describe(button),
        ancestors,
        hitStack: layers.slice(0,12).map(describe),
        consoleChildren: Array.from(document.querySelector('#party-room .planet-console')?.children || []).map(describe)
      };
    });
    await hostPage.locator('#room-start').click();
    try {
      await hostPage.locator('#room-game-state:not([hidden])').waitFor({ state: 'visible', timeout: 25000 });
      await guestPage.locator('#room-game-state:not([hidden])').waitFor({ state: 'visible', timeout: 25000 });
      await hostPage.waitForFunction(() => {
        const timer = document.querySelector('#rush-timer');
        const seconds = document.querySelector('#rush-seconds');
        const track = timer?.querySelector('.rush-timer-track');
        return timer && seconds && /^\d+$/.test(seconds.textContent.trim()) &&
          Number(seconds.textContent.trim()) > 0 && track &&
          getComputedStyle(track).display !== 'none';
      }, null, { timeout: 12000 });
      const visibleFuse = await hostPage.evaluate(() => ({
        seconds: document.querySelector('#rush-seconds')?.textContent.trim(),
        label: document.querySelector('#rush-timer-label')?.textContent.trim(),
        trackVisible: getComputedStyle(document.querySelector('.rush-timer-track')).display !== 'none'
      }));
      assert.ok(Number(visibleFuse.seconds) > 0, 'Globe Rush should show the exact live seconds remaining.');
      assert.ok(visibleFuse.trackVisible, 'Globe Rush should show the live shared-fuse progress bar.');
      console.log('PASS: Visible shared-fuse countdown shows ' + visibleFuse.seconds + ' seconds with a live progress bar.');

      await hostPage.waitForFunction(() => {
        const track = document.querySelector('#rush-answer-time-track');
        const form = document.querySelector('#rush-answer-form');
        if (!track || !form) return false;
        const trackRect = track.getBoundingClientRect();
        const formRect = form.getBoundingClientRect();
        return getComputedStyle(track).display !== 'none' &&
          trackRect.height >= 5 && trackRect.bottom <= formRect.top + 1;
      }, null, { timeout: 12000 });
      const answerBar = await hostPage.evaluate(() => {
        const track = document.querySelector('#rush-answer-time-track');
        const form = document.querySelector('#rush-answer-form');
        const trackRect = track.getBoundingClientRect();
        const formRect = form.getBoundingClientRect();
        return {
          visible: getComputedStyle(track).display !== 'none',
          height: trackRect.height,
          aboveInput: trackRect.bottom <= formRect.top + 1
        };
      });
      assert.ok(answerBar.visible && answerBar.height >= 5 && answerBar.aboveInput,
        'A visible countdown bar should sit directly above the Globe Rush answer input.');
      console.log('PASS: Answer countdown bar is visible directly above the answer input.');

      await hostPage.waitForFunction(() => {
        const diagnostics = window.HumanityGlobeRush3D &&
          typeof window.HumanityGlobeRush3D.getDiagnostics === 'function' &&
          window.HumanityGlobeRush3D.getDiagnostics();
        return diagnostics && diagnostics.orbMoonTexture &&
          diagnostics.orbCraterRelief &&
          diagnostics.matchEarthTexture && diagnostics.matchEarthRelief &&
          diagnostics.matchEarthClouds;
      }, null, { timeout: 20000 });

      await hostPage.waitForFunction(() => {
        const textureRequest = performance.getEntriesByType('resource')
          .some(entry => /world-countries\.geojson(?:\?|$)/.test(entry.name));
        return window.THREE && window.HumanityGlobeRush3D &&
          typeof window.HumanityGlobeRush3D.pass === 'function' && textureRequest;
      }, null, { timeout: 15000 });
      const globeRuntime = await hostPage.evaluate(() => ({
        three: Boolean(window.THREE && window.THREE.WebGLRenderer),
        runtime: Boolean(window.HumanityGlobeRush3D && typeof window.HumanityGlobeRush3D.pass === 'function'),
        countriesRequested: performance.getEntriesByType('resource')
          .some(entry => /world-countries\.geojson(?:\?|$)/.test(entry.name)),
        lobbyCanvas: Boolean(document.querySelector('#party-room .planet-earth-wrap canvas.humanity-3d-canvas')),
        matchCanvas: Boolean(document.querySelector('#orb-stage canvas.humanity-3d-canvas')),
        previewCanvas: Boolean(document.querySelector('#view-party .centre-earth canvas.humanity-3d-canvas')),
        textureDiagnostics: window.HumanityGlobeRush3D &&
          typeof window.HumanityGlobeRush3D.getDiagnostics === 'function'
          ? window.HumanityGlobeRush3D.getDiagnostics() : null,
        svgEarthNoiseFilters: document.querySelectorAll('[data-earth-globe] svg filter feTurbulence').length
      }));
      assert.ok(globeRuntime.three, 'Three.js should load for the real 3D Globe Rush scene.');
      assert.ok(globeRuntime.previewCanvas,
        'The pre-room Globe Rush lobby should render its own Three.js Earth preview.');
      assert.ok(globeRuntime.textureDiagnostics && globeRuntime.textureDiagnostics.lobbyPreviewEarthTexture &&
        globeRuntime.textureDiagnostics.lobbyPreviewPlanetCount === 4 &&
        globeRuntime.textureDiagnostics.lobbyPreviewSatellite,
        'The lobby preview should include a textured Earth, four orbiting planets and a 3D satellite.');
      assert.ok(globeRuntime.textureDiagnostics && globeRuntime.textureDiagnostics.orbKind === 'moon' &&
        globeRuntime.textureDiagnostics.orbMoonTexture && globeRuntime.textureDiagnostics.orbCraterRelief,
        'The moving Orb should use the cratered Moon surface and crater relief map.');
      assert.ok(globeRuntime.textureDiagnostics.matchEarthTexture &&
        globeRuntime.textureDiagnostics.matchEarthRelief && globeRuntime.textureDiagnostics.matchEarthClouds,
        'The large Earth backdrop should use the textured Earth surface, relief and cloud layers.');
      assert.strictEqual(globeRuntime.svgEarthNoiseFilters, 0,
        'Atlas Daily and Globe Rush join-screen Earth SVGs should not have a speckled turbulence filter.');
      assert.ok(globeRuntime.runtime, 'The HUMANITY 3D Orb runtime should initialise.');
      assert.ok(globeRuntime.countriesRequested, 'The 3D scene should request the real country geometry.');
      console.log('PASS: Three.js and real country geometry loaded; WebGL canvases: ' +
        (globeRuntime.lobbyCanvas ? 'lobby ' : '') + (globeRuntime.matchCanvas ? 'match' : 'fallback active'));
    } catch (error) {
      const hostSnapshot = await hostPage.evaluate(() => ({
        statusLabel: document.querySelector('#room-status-label')?.textContent,
        startHidden: document.querySelector('#room-start')?.hidden,
        startDisabled: document.querySelector('#room-start')?.disabled,
        lobbyHidden: document.querySelector('#room-lobby-state')?.hidden,
        gameHidden: document.querySelector('#room-game-state')?.hidden,
        launchStatus: document.querySelector('#room-status-note')?.textContent,
        toast: document.querySelector('#toast')?.textContent,
        startDiagnostics: window.__humanityStartDiagnostics || null
      }));
      throw new Error('Globe Rush did not enter its live game state. Snapshot=' +
        JSON.stringify({ ...hostSnapshot, startButtonHitTest }) + ' host socket=' + JSON.stringify(socketTrace.host.slice(-25)) +
        ' guest socket=' + JSON.stringify(socketTrace.guest.slice(-25)) +
        ' original=' + error.message);
    }

    // Check the real two-player game view too, not just the lobby/footer.
    for (const width of [320, 375, 430, 768, 1024, 1440]) {
      await checkPrivateRoomLayout(hostPage, width, true);
    }
    await guestPage.setViewportSize({ width: 375, height: 900 });
    await checkPrivateRoomLayout(guestPage, 375, true);
    console.log('PASS: A private two-player room can be created, joined and started.');
  } finally {
    if (guestPage) {
      try { await guestPage.locator('#leave-room').click({ timeout: 2500 }); } catch (_) {}
    }
    try { await hostPage.locator('#leave-room').click({ timeout: 2500 }); } catch (_) {}
    if (guestContext) await guestContext.close();
  }
}


async function checkAtlasResumeAndCompletedLock(browser, pageErrors) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 950 },
    serviceWorkers: 'block'
  });
  let dailyStatus = 'in_progress';
  const today = new Date().toISOString().slice(0, 10);
  try {
    await context.addInitScript(() => {
      localStorage.setItem('humanity-guest-id', 'ci-resume-flow-guest');
    });
    const page = await context.newPage();
    page.on('pageerror', error => pageErrors.push('resume-flow: ' + error.message));
    await page.route('**/api/daily/current', route => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        ok: true, date: today, finalised: false, questionCount: 7, questions: [],
        played: dailyStatus === 'in_progress'
          ? { id: 'ci-resume-run', status: 'in_progress', current_question: 2, provisional_score: 45,
              final_score: null, hint_used: true, awaiting_next: false, question_started_at: new Date().toISOString() }
          : { id: 'ci-resume-run', status: 'completed', current_question: 7, provisional_score: 120,
              final_score: null, hint_used: true, awaiting_next: false, completed_at: new Date().toISOString() },
        history: [{
          question: 'Name a country in Europe.', category: 'European countries', answer: 'France',
          accepted: true, level: 'Known', points: 20, rarity: 1,
          reveal: [{ answer: 'France', level: 'Known', points: 20, rarity: 1 }]
        }]
      })
    }));
    await page.route('**/api/daily/answer', route => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        ok: true, accepted: true, answer: 'Germany', level: 'Known', rarity: 1,
        provisionalPoints: 20, sameAnswerCount: 1, completed: false, nextIndex: 3,
        reveal: [{ answer: 'Germany', level: 'Known', points: 20, rarity: 1 }]
      })
    }));
    let nextQuestionsServed = 0;
    await page.route('**/api/daily/next', route => {
      const nextIndex = nextQuestionsServed++ === 0 ? 3 : 4;
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          ok: true, index: nextIndex,
          question: {
            id: 'ci-resume-next-question-' + nextIndex, category: 'European countries',
            prompt: nextIndex === 3 ? 'Name another country in Europe.' : 'Name one more country in Europe.',
            note: 'Every approved answer counts.',
            type: 'geography', visual: null, hints: ['Spain'], answerCount: 10
          },
          hintUsed: true, seconds: 25
        })
      });
    });
    await page.route('**/api/daily/skip', route => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        ok: true, accepted: false, skipped: true, completed: false, nextIndex: 4,
        reveal: [{ answer: 'Spain', level: 'Known', points: 20, rarity: 1 }]
      })
    }));
    await page.route('**/api/daily/start', route => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        ok: true, runId: 'ci-resume-run', date: today, index: 2,
        question: {
          id: 'ci-resume-question', category: 'European countries',
          prompt: 'Name a country in Europe.', note: 'Every approved answer counts.',
          type: 'geography', visual: null, hints: ['France'], answerCount: 10
        },
        maxPossibleScore: 700, provisionalScore: 45, hintUsed: true, resumed: true, seconds: 19
      })
    }));

    const response = await page.goto(SITE_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
    assert.ok(response && response.ok(), 'Resume test should load the published HUMANITY site.');
    await page.locator('#daily-resume-note:not([hidden])').waitFor({ state: 'visible', timeout: 20000 });
    assert.match(await page.locator('#daily-start').textContent(), /Resume/i);
    await page.locator('#daily-start').click();
    await page.locator('#daily-play:not([hidden])').waitFor({ state: 'visible', timeout: 10000 });
    assert.equal((await page.locator('#question-number').textContent()).trim(), '03',
      'Resuming should return to the saved question, not question one.');
    assert.equal((await page.locator('#hint-counter').textContent()).trim(), '0 / 1',
      'A hint already used in the official run must remain used after a reload.');
    assert.equal(await page.locator('#daily-hint').isDisabled(), true,
      'A resumed official run must not grant an extra hint.');
    await page.locator('#daily-answer').fill('Germany');
    await page.locator('#daily-submit').click();
    await page.locator('#daily-answer-reaction:visible').waitFor({ state: 'visible', timeout: 10000 });
    await page.locator('#daily-next').click();
    await page.waitForFunction(() => document.querySelector('#question-number')?.textContent.trim() === '04');
    assert.equal(await page.locator('#daily-hint').isDisabled(), true,
      'The one-hint-per-run limit must remain in place after advancing to another question.');
    assert.equal((await page.locator('#hint-counter').textContent()).trim(), '0 / 1');

    // An unanswered question can be skipped, then advanced with Continue without losing the saved run.
    await page.locator('#unlimited-skip').click();
    await page.locator('#daily-answer-reaction:visible').waitFor({ state: 'visible', timeout: 10000 });
    assert.match(await page.locator('#daily-reaction-level').textContent(), /TIME UP/i);
    await page.locator('#daily-next').click();
    await page.waitForFunction(() => document.querySelector('#question-number')?.textContent.trim() === '05');
    assert.equal(await page.locator('#daily-hint').isDisabled(), true,
      'Skipping an unanswered question must not reset the one-hint-per-run limit.');
    console.log('PASS: An unanswered Atlas Daily question can be skipped and continued to the next question.');
    console.log('PASS: Interrupted Atlas Daily resumes at the saved question and preserves the one-hint-per-run limit.');

    dailyStatus = 'completed';
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('#daily-locked:not([hidden])').waitFor({ state: 'visible', timeout: 20000 });
    assert.match(await page.locator('#locked-summary').textContent(), /completed today’s official run/i);
    assert.equal(await page.locator('#daily-resume-note').isVisible(), false,
      'A completed official attempt must not show the resume prompt.');
    assert.equal(await page.locator('#open-archive-from-lock').isVisible(), true,
      'The World Archive remains available after the official attempt is completed.');

    // The Practice Lab must remain reachable from the locked state after the official run is complete.
    await page.locator('#daily-locked [data-open-practice]').click();
    await page.locator('#practice-modal[open]').waitFor({ state: 'visible', timeout: 10000 });
    await page.locator('#practice-modal [data-practice-pack]').first().waitFor({ state: 'visible', timeout: 20000 });
    assert.ok(await page.locator('#practice-modal [data-practice-pack]').count() >= 1,
      'Practice Lab should remain playable from the completed-attempt screen.');
    await page.locator('#practice-modal .modal-close').click();
    console.log('PASS: Completed Atlas Daily remains locked while Practice Lab and World Archive stay accessible.');
  } finally {
    await context.close();
  }
}

async function checkAdminResponsiveLayout(browser, pageErrors) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 950 },
    serviceWorkers: 'block'
  });
  try {
    await context.addInitScript(() => {
      localStorage.setItem('humanity-session-token', 'ci-admin-layout-session');
    });
    const page = await context.newPage();
    page.on('pageerror', error => pageErrors.push('admin: ' + error.message));
    const json = payload => ({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(payload)
    });
    await page.route('**/api/auth/me', route => route.fulfill(json({
      ok: true, player: { id: 'ci-admin', username: 'Release QA', role: 'admin' }
    })));
    await page.route('**/api/admin/overview', route => route.fulfill(json({
      ok: true, stats: {
        players: 42, activePlayers: 40, suspendedPlayers: 2, newPlayers7d: 5,
        dailyEditions: 20, pendingAnswers: 3, finishedMatches: 18, admins: 1, moderators: 2
      }
    })));
    await page.route('**/api/health', route => route.fulfill(json({
      ok: true, service: 'Online', database: true, uptimeSeconds: 4200, activeRooms: 2
    })));
    await page.route('**/api/admin/review-queue', route => route.fulfill(json({ ok: true, entries: [] })));
    await page.route('**/api/admin/users*', route => route.fulfill(json({ ok: true, players: [], total: 0 })));
    await page.route('**/api/admin/audit*', route => route.fulfill(json({ ok: true, entries: [] })));

    const response = await page.goto(new URL('admin.html', SITE_URL).toString(), {
      waitUntil: 'domcontentloaded', timeout: 60000
    });
    assert.ok(response && response.ok(), 'Admin page should load successfully.');
    await page.locator('#admin-dashboard:not([hidden])').waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForFunction(() => Boolean(document.querySelector('link[href*="humanity-admin-unified.css"]')?.sheet), null, { timeout: 10000 });
    assert.ok(await page.locator('link[href*="humanity-admin-unified.css"]').evaluate(link => Boolean(link.sheet)),
      'The unified admin stylesheet must load on the private admin page.');
    assert.ok(await page.locator('link[href*="humanity-finish.css"]').evaluate(link => Boolean(link.sheet)),
      'The shared HUMANITY visual finish stylesheet must load in the admin dashboard.');
    assert.ok(await page.locator('link[href*="humanity-experience.css"]').evaluate(link => Boolean(link.sheet)),
      'The final HUMANITY experience stylesheet must load in the admin dashboard.');
    assert.equal(await page.locator('.skip-link[href="#main-content"]').count(), 1,
      'The admin page must provide a keyboard-accessible skip link.');
    assert.equal(await page.locator('#main-content[tabindex="-1"]').count(), 1,
      'The admin dashboard main region must be a programmatic skip-link target.');

    for (const width of [320, 375, 430, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 950 });
      await sleep(100);
      const metrics = await page.evaluate(() => ({
        documentWidth: document.documentElement.scrollWidth,
        main: document.querySelector('.admin-main')?.getBoundingClientRect(),
        footer: document.querySelector('.admin-footer')?.getBoundingClientRect()
      }));
      assert.ok(metrics.documentWidth <= width + 1,
        'Admin page must not create horizontal overflow at ' + width + 'px.');
      assert.ok(metrics.main && metrics.footer && metrics.footer.top >= metrics.main.bottom - 1,
        'Admin footer must remain below the main content at ' + width + 'px.');
    }

    await page.locator('[data-admin-tab="players"]').click();
    await page.locator('#admin-view-players:not([hidden])').waitFor({ state: 'visible', timeout: 10000 });
    await page.locator('[data-admin-tab="answers"]').click();
    await page.locator('#admin-view-answers:not([hidden])').waitFor({ state: 'visible', timeout: 10000 });
    await page.locator('[data-admin-tab="audit"]').click();
    await page.locator('#admin-view-audit:not([hidden])').waitFor({ state: 'visible', timeout: 10000 });
    assert.deepEqual(pageErrors.filter(message => message.startsWith('admin:')), [],
      'Admin page should not throw uncaught JavaScript errors.');
    console.log('PASS: Admin dashboard, all tabs and six responsive viewport widths.');
  } finally {
    await context.close();
  }
}

async function checkPublicGuidePages(browser, pageErrors) {
  const routes = [
    ['atlas-daily.html','Atlas Daily'],
    ['globe-rush.html','Globe Rush'],
    ['about.html',null]
  ];
  for (const [path,activeLabel] of routes) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
    page.on('pageerror', error => pageErrors.push(path + ': ' + error.message));
    try {
      const response = await page.goto(new URL(path, SITE_URL).toString(), {
        waitUntil: 'domcontentloaded', timeout: 60000
      });
      assert.ok(response && response.ok(), path + ' should load successfully.');
      await page.locator('.growth-header').waitFor({ state: 'visible', timeout: 15000 });
      await page.waitForFunction(() => Boolean(document.querySelector('link[href*="humanity-growth.css"]')?.sheet),
        null, { timeout: 15000 });
      assert.ok(await page.locator('link[href*="humanity-growth.css"]').evaluate(link => Boolean(link.sheet)),
        path + ' should load the combined HUMANITY guide stylesheet.');
      const growthCssResponse = await fetch(new URL('humanity-growth.css?v=1', SITE_URL));
      assert.ok(growthCssResponse.ok, path + ' should serve the combined guide stylesheet.');
      const growthCss = await growthCssResponse.text();
      for (const selector of ['.growth-header', '.growth-section', '.skip-link:focus', '.account-data-actions']) {
        assert.ok(growthCss.includes(selector), path + ' guide stylesheet should include ' + selector + '.');
      }
      await page.waitForFunction(() => document.documentElement.dataset.earthGlobesReady === 'true',
        null, { timeout: 20000 });
      assert.equal(await page.locator('.skip-link[href="#main-content"]').count(), 1,
        path + ' should provide a keyboard-accessible skip link.');
      assert.equal(await page.locator('#main-content[tabindex="-1"]').count(), 1,
        path + ' should expose a focusable main content target.');
      assert.equal(await page.locator('.growth-orbit [data-earth-globe][data-globe-ready="true"] svg').count(), 1,
        path + ' should render its guide-page Earth from the real country-boundary data.');
      const labels = (await page.locator('.growth-nav .nav-item').allTextContents())
        .map(value => value.trim()).filter(Boolean);
      for (const label of ['Atlas Daily','Globe Rush','Practice Lab','World Archive','Rankings']) {
        assert.ok(labels.includes(label), path + ' navigation should include ' + label + '.');
      }
      assert.equal(await page.locator('.growth-nav a[href="./index.html#practice"]').count(), 1,
        path + ' should link directly to Practice Lab.');
      assert.equal(await page.locator('.growth-nav a[href="./index.html#archive"]').count(), 1,
        path + ' should link directly to World Archive.');
      if (activeLabel) {
        assert.equal(await page.locator('.growth-nav .nav-item.active').textContent().then(value => value.trim()), activeLabel,
          path + ' should mark its current game guide as active.');
      }
      for (const width of [320,375,430,768,1024,1440]) {
        await page.setViewportSize({ width, height: 950 });
        await sleep(100);
        const metrics = await page.evaluate(() => ({
          documentWidth: document.documentElement.scrollWidth,
          headerWidth: document.querySelector('.growth-header')?.getBoundingClientRect().width
        }));
        assert.ok(metrics.documentWidth <= width + 1,
          path + ' should not create horizontal page overflow at ' + width + 'px.');
        assert.ok(metrics.headerWidth && metrics.headerWidth <= width + 1,
          path + ' header should stay inside the viewport at ' + width + 'px.');
      }
      console.log('PASS: ' + path + ' shared navigation, stylesheet and six responsive widths.');
    } finally {
      await page.close();
    }
  }
}

async function dismissCookieNotice(page) {
  const essentialButton = page.locator('#cookie-notice-essential');
  if (await essentialButton.isVisible().catch(() => false)) {
    await essentialButton.click();
    await page.locator('#cookie-banner').waitFor({ state: 'hidden', timeout: 5000 });
  }
}

async function main() {
  await waitForStableApi();

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 950 },
    serviceWorkers: 'block'
  });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));

  try {
    const response = await page.goto(SITE_URL, {
      waitUntil: 'domcontentloaded',
      timeout: 60000
    });
    assert.ok(response && response.ok(), 'GitHub Pages homepage should return a successful response');
    await page.locator('.site-footer').waitFor({ state: 'visible', timeout: 30000 });
    await dismissCookieNotice(page);
    await page.locator('#daily-start').waitFor({ state: 'attached', timeout: 30000 });
    await sleep(1500);
    await page.waitForFunction(() => Boolean(document.querySelector('link[href*="humanity-app.css"]')?.sheet),
      null, { timeout: 15000 });
    assert.ok(await page.locator('link[href*="humanity-app.css"]').evaluate(link => Boolean(link.sheet)),
      'The combined HUMANITY application stylesheet must load on the main game page.');
    const appCssResponse = await fetch(new URL('humanity-app.css?v=4', SITE_URL));
    assert.ok(appCssResponse.ok, 'The combined application stylesheet should be publicly available.');
    const appCss = await appCssResponse.text();
    for (const selector of ['.daily-panel', '#view-party', '#view-daily .atlas-space-backdrop',
      '.growth-planet svg', '.skip-link:focus', '#view-daily .daily-sidebar', '.account-data-actions',
      '#party-room .planet-console-card', '#party-room.game-panel',
      'backface-visibility: visible !important', 'transform-style: flat !important',
      '#party-room #room-start',
      'pointer-events: auto !important', 'z-index: 40 !important']) {
      assert.ok(appCss.includes(selector), 'The combined application stylesheet must include ' + selector + '.');
    }
    await page.waitForFunction(() => document.documentElement.dataset.earthGlobesReady === 'true',
      null, { timeout: 20000 });
    assert.equal(await page.evaluate(() => Boolean(window.THREE)), false,
      'The heavy Three.js runtime must not load before the visitor opens Globe Rush.');
    assert.equal(await page.locator('.skip-link[href="#main-content"]').count(), 1,
      'The homepage must expose a skip link before normal navigation.');
    await page.locator('.skip-link').focus();
    await page.waitForFunction(() => {
      const link = document.querySelector('.skip-link');
      if (!link || !link.matches(':focus')) return false;
      const box = link.getBoundingClientRect();
      return box.y >= 0 && box.y < 30;
    }, null, { timeout: 3000 });
    const skipLinkBox = await page.locator('.skip-link').boundingBox();
    assert.ok(skipLinkBox && skipLinkBox.y >= 0 && skipLinkBox.y < 30,
      'The skip link must become visible after its focus transition.');
    await page.locator('.skip-link').blur();
    assert.equal(await page.locator('#main-content[tabindex="-1"]').count(), 1,
      'The homepage must expose a focusable main content target.');
    const atlasScene = await page.evaluate(() => {
      const backdrop = document.querySelector('#view-daily .atlas-space-backdrop');
      return {
        opacity: backdrop ? getComputedStyle(backdrop).opacity : null,
        display: backdrop ? getComputedStyle(backdrop).display : null,
        planets: document.querySelectorAll('#view-daily .atlas-space-world .atlas-planet').length,
        realEarths: document.querySelectorAll('#view-daily [data-earth-globe][data-globe-ready="true"]').length
      };
    });
    assert.equal(atlasScene.opacity, '1', 'Atlas Daily should show its full planetary background again.');
    assert.notEqual(atlasScene.display, 'none', 'Atlas Daily starfield and planets must remain visible.');
    assert.ok(atlasScene.planets >= 10, 'Atlas Daily should retain the full planetary flight scene.');
    assert.ok(atlasScene.realEarths >= 1, 'Atlas Daily should render its real Earth map.');
    const mainNavLabels = (await page.locator('.main-nav .nav-item').allTextContents())
      .map(value => value.trim()).filter(Boolean);
    for (const label of ['Atlas Daily','Globe Rush','Practice Lab','World Archive','Rankings']) {
      assert.ok(mainNavLabels.includes(label), 'The shared primary navigation must include ' + label + '.');
    }

    // World Archive is a first-class navigation destination and reports its active state.
    try {
      await page.waitForFunction(() => document.documentElement.dataset.humanityEventsReady === 'true',
        null, { timeout: 10000 });
    } catch (error) {
      const diagnostic = await page.evaluate(() => ({
        readyState: document.readyState,
        scripts: Array.from(document.scripts).map(script => ({
          src: script.src,
          loaded: script.readyState || 'module/defer execution state unavailable'
        })),
        appLoaded: Array.from(document.scripts).some(script => /(?:^|\/)app\.js(?:\?|$)/.test(script.src)),
        accountExportExists: Boolean(document.getElementById('account-export')),
        accountDeleteExists: Boolean(document.getElementById('account-delete-form')),
        cookieControls: ['cookie-notice-essential','cookie-notice-accept','cookie-notice-details',
          'footer-cookie-policy','footer-privacy-policy','footer-cookie-preferences','cookie-preferences-open']
          .map(id => ({ id, exists: Boolean(document.getElementById(id)) })),
        dialogCount: document.querySelectorAll('dialog.modal').length,
        readyMarker: document.documentElement.dataset.humanityEventsReady || null
      }));
      throw new Error('HUMANITY event initialisation did not finish: ' + JSON.stringify({
        cause: error.message, diagnostic, pageErrors
      }));
    }
    await page.locator('#atlas-archive-open').click();
    try {
      await page.waitForFunction(() => {
        const dialog = document.getElementById('archive-modal');
        return Boolean(dialog && dialog.open);
      }, null, { timeout: 10000 });
    } catch (error) {
      const diagnostic = await page.evaluate(() => {
        const button = document.getElementById('atlas-archive-open');
        const dialog = document.getElementById('archive-modal');
        const rect = dialog && dialog.getBoundingClientRect();
        const style = dialog && getComputedStyle(dialog);
        return {
          eventsReady: document.documentElement.dataset.humanityEventsReady || null,
          buttonExists: Boolean(button),
          buttonDisabled: button ? button.disabled : null,
          buttonRect: button ? (() => { const r = button.getBoundingClientRect(); return { x:r.x,y:r.y,width:r.width,height:r.height }; })() : null,
          dialogExists: Boolean(dialog),
          dialogOpen: dialog ? dialog.open : null,
          dialogParent: dialog && dialog.parentElement ? dialog.parentElement.tagName : null,
          dialogDisplay: style ? style.display : null,
          dialogVisibility: style ? style.visibility : null,
          dialogOpacity: style ? style.opacity : null,
          dialogRect: rect ? { x:rect.x,y:rect.y,width:rect.width,height:rect.height } : null,
          activeElement: document.activeElement ? document.activeElement.id || document.activeElement.tagName : null
        };
      });
      throw new Error('World Archive did not open: ' + JSON.stringify({
        cause: error.message, diagnostic, pageErrors
      }));
    }
    await page.locator('#archive-modal[open]').waitFor({ state: 'visible', timeout: 3000 });
    assert.equal(await page.locator('.main-nav #atlas-archive-open').evaluate(button => button.classList.contains('active')), true,
      'World Archive should be marked active while its dialog is open.');
    await page.locator('#archive-modal .modal-close').click();
    await page.waitForFunction(() => !document.querySelector('#archive-modal')?.open);
    assert.equal(await page.locator('.main-nav [data-view="daily"]').evaluate(button => button.classList.contains('active')), true,
      'Closing World Archive should restore the active Atlas Daily navigation state.');

    // Practice Lab must open from the normal Daily view, even before the Daily is completed.
    await page.locator('button[data-open-practice]:visible').first().click();
    await page.locator('#practice-modal[open]').waitFor({ state: 'visible', timeout: 10000 });
    await page.locator('#practice-modal [data-practice-pack]').first().waitFor({ state: 'visible', timeout: 20000 });
    assert.equal(await page.locator('.main-nav [data-open-practice]').first().evaluate(button => button.classList.contains('active')), true,
      'Practice Lab should be marked active while its dialog is open.');
    const packs = await page.locator('#practice-modal [data-practice-pack]').count();
    assert.ok(packs >= 1, 'Practice Lab should load at least one playable pack');
    console.log('PASS: Practice Lab opens and loads ' + packs + ' playable question packs.');
    await page.locator('#practice-modal .modal-close').click();

    // The saved-session/account dialog must always offer a usable sign-in state in a fresh browser.
    await page.locator('#account-open').click();
    await page.locator('#account-modal[open]').waitFor({ state: 'visible', timeout: 10000 });
    assert.equal(await page.locator('#account-signed-out').isVisible(), true,
      'A fresh visitor should see the sign-in/create-account panel');
    assert.equal(await page.locator('#account-export').count(), 1,
      'Signed-in users should have an account data export control.');
    assert.equal(await page.locator('#account-delete-open').count(), 1,
      'Signed-in users should have a self-service account deletion control.');
    await page.locator('#account-modal .modal-close').click();

    // Globe Rush selectors are interactive and each mode remains selectable.
    await page.locator('[data-view="party"]').first().click();
    await page.locator('#view-party:not([hidden])').waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForFunction(() => Boolean(window.HumanityGlobeRush3D &&
      typeof window.HumanityGlobeRush3D.getDiagnostics === 'function'), null, { timeout: 30000 });
    await page.locator('#quick-variant').selectOption('team-rush');
    await page.locator('#quick-variant').selectOption('survival');
    await page.locator('#quick-variant').selectOption('classic');
    await page.locator('#quick-group').selectOption('large');
    assert.equal(
      await page.locator('#lobby-group-size [data-group-value="large"]').getAttribute('aria-pressed'),
      'true',
      'Changing Quick Play should update the shared visible group-size selector.'
    );
    assert.equal(await page.locator('#ranked-group').inputValue(), 'large',
      'Changing the shared player size should update the Rated matchmaking value too.');
    await page.locator('#lobby-group-size [data-group-value="duel"]').click();
    assert.equal(await page.locator('#quick-group').inputValue(), 'duel');
    assert.equal(await page.locator('#ranked-group').inputValue(), 'duel',
      'Clicking the shared size selector should update both matchmaking queues.');
    await page.locator('#ranked-group').selectOption('three');
    assert.equal(
      await page.locator('#lobby-group-size [data-group-value="three"]').getAttribute('aria-pressed'),
      'true',
      'Changing Rated should update the shared visible group-size selector.'
    );
    assert.equal(await page.locator('#queue-player-label').textContent(), '3 PLAYERS');
    await page.locator('#lobby-group-size [data-group-value="small"]').click();
    assert.equal(await page.locator('#quick-group').inputValue(), 'small');
    assert.equal(await page.locator('#ranked-group').inputValue(), 'small');
    assert.equal(await page.locator('#queue-player-label').textContent(), '4–6 PLAYERS');
    assert.ok(await page.locator('#view-party .party-centre-scene').isVisible(),
      'The 3D orbital showcase should be visible in the pre-room lobby.');
    console.log('PASS: Shared player size, Quick Play, Rated, Host, Join by Code and public rooms are interactive.');

    const widths = [320, 375, 430, 768, 1024, 1440];
    for (const width of widths) {
      await page.setViewportSize({ width, height: 950 });
      await sleep(100);
      await checkLayout(page, '#view-party', width);
    }

    // Create a private room with a second browser and inspect both room and live-game layouts.
    await checkTwoPlayerRoomAndLiveGame(browser, page, pageErrors);

    // Check the Daily page and its footer separately at the same responsive widths.
    await page.locator('[data-view="daily"]').first().click();
    await page.locator('#view-daily:not([hidden])').waitFor({ state: 'visible', timeout: 10000 });
    for (const width of widths) {
      await page.setViewportSize({ width, height: 950 });
      await sleep(100);
      await checkLayout(page, '#view-daily', width);
    }

    await checkAtlasResumeAndCompletedLock(browser, pageErrors);
    await checkPublicGuidePages(browser, pageErrors);
    const notFoundResponse = await page.goto(SITE_URL + 'humanity-smoke-route-that-does-not-exist', {
      waitUntil: 'domcontentloaded', timeout: 30000
    });
    assert.ok(notFoundResponse && notFoundResponse.status() === 404,
      'Unknown public routes should return the branded HTTP 404 page.');
    assert.ok(/isn't on the map/i.test(await page.locator('h1').textContent()),
      'Unknown public routes should display the HUMANITY 404 heading.');
    const statusResponse = await page.goto(SITE_URL + 'status.html', { waitUntil: 'domcontentloaded', timeout: 30000 });
    assert.ok(statusResponse && statusResponse.ok(), 'The public system status page should load.');
    await page.waitForFunction(() => document.querySelector('#status-api')?.dataset.state === 'up', null, { timeout: 20000 });
    assert.ok(await page.locator('#status-database').count() === 1, 'The status page should report database health.');
    assert.ok(await page.locator('link[href*="humanity-growth.css"]').evaluate(link => Boolean(link.sheet)),
      'The status page should load the combined public stylesheet.');
    assert.ok(await page.locator('link[href*="humanity-status.css"]').evaluate(link => Boolean(link.sheet)),
      'The status page should load its service-status component stylesheet.');
    const privacyResponse = await page.goto(SITE_URL + 'privacy.html', { waitUntil: 'domcontentloaded', timeout: 30000 });
    assert.ok(privacyResponse && privacyResponse.ok(), 'The public privacy page should load.');
    assert.ok(/privacy/i.test(await page.locator('h1').textContent()),
      'The public privacy page should have a clear privacy heading.');
    assert.ok(await page.locator('link[href*="humanity-growth.css"]').evaluate(link => Boolean(link.sheet)),
      'The privacy page should load the combined public stylesheet.');
    await checkAdminResponsiveLayout(browser, pageErrors);

    assert.deepEqual(pageErrors, [], 'The page should not throw uncaught JavaScript errors.');
    console.log('PASS: No uncaught browser JavaScript errors.');
  } finally {
    await context.close();
    await browser.close();
  }
}

main().catch(error => {
  console.error('HUMANITY browser layout smoke test failed:', error);
  process.exitCode = 1;
});
