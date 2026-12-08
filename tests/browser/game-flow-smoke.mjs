import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { cp, mkdir, readFile, readdir, utimes, writeFile } from 'node:fs/promises';
import net from 'node:net';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

// Real production frontend, browser, HTTP account saves, and WebSocket room service.
// All accounts and saves belong to a separate local database. No production writes.
const geometry = JSON.parse(await readFile('src/config/formal-campus.json', 'utf8'));
const directory = resolve(
  process.env.BROWSER_TEST_ARTIFACT_DIR ?? 'artifacts',
  `game-flow-${Date.now()}`,
);
await mkdir(directory, { recursive: true });
// Serve an isolated release copy so the cache upgrade test never edits the build under review.
const contentRoot = join(directory, 'server');
const frontendRoot = join(directory, 'dist');
await mkdir(contentRoot);
await cp(resolve('dist'), frontendRoot, { recursive: true });
const executable = [
  process.env.BROWSER_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find((path) => path && existsSync(path));
assert(executable, 'Install Chrome/Edge or set BROWSER_PATH to a Chromium browser');
const listener = net.createServer();
await new Promise((done) => listener.listen(0, '127.0.0.1', done));
const port = listener.address().port;
await new Promise((done) => listener.close(done));
const origin = `http://127.0.0.1:${port}`;
let logs = '';
const server = spawn(
  'dotnet',
  [
    resolve(process.env.BROWSER_TEST_SERVER_DLL ?? 'server/bin/Debug/net8.0/OnlineHost.dll'),
    '--contentRoot',
    contentRoot,
    '--urls',
    origin,
  ],
  {
    windowsHide: true,
    env: { ...process.env, Auth__DataDirectory: join(directory, 'data') },
    stdio: ['ignore', 'pipe', 'pipe'],
  },
);
server.stdout.on('data', (data) => (logs += data));
server.stderr.on('data', (data) => (logs += data));
let browser;
let socket;
let nextId = 0;
const pending = new Map();
const pages = new Map();
const passed = [];
const stamp = Date.now().toString(36);
const chestsOnly = process.argv.includes('--chests-only');
const roomsOnly = process.argv.includes('--rooms-only');
const lobbySkinOnly = process.argv.includes('--lobby-skin-only');
const immersiveOnly = process.argv.includes('--immersive-only');
const controlsOnly = process.argv.includes('--controls-only');
const mapNavigationOnly = process.argv.includes('--map-navigation-only');
const steleOnly = process.argv.includes('--stele-only');
const investigationsOnly = process.argv.includes('--investigations-only');
const healingOnly = process.argv.includes('--healing-only');
const hotbarOnly = process.argv.includes('--hotbar-only');
const inventoryDragOnly = process.argv.includes('--inventory-drag-only');
const durabilityOnly = process.argv.includes('--durability-only');
const utilityEffectsOnly = process.argv.includes('--utility-effects-only');
const detectorOnly = process.argv.includes('--detector-only');
const compassOnly = process.argv.includes('--compass-only');
const quickNoteOnly = process.argv.includes('--quick-note-only');
const rulerOnly = process.argv.includes('--ruler-only');
const broomOnly = process.argv.includes('--broom-only');
const silentCloakOnly = process.argv.includes('--silent-cloak-only');
const helmetOnly = process.argv.includes('--helmet-only');
const medkitOnly = process.argv.includes('--medkit-only');
const reflectiveFilterOnly = process.argv.includes('--reflective-filter-only');
const catOnly = process.argv.includes('--cat-only');
const spawningOnly = process.argv.includes('--spawning-only');
const mallOnly = process.argv.includes('--mall-only');
const teachingSportsOnly = process.argv.includes('--teaching-sports-only');
const teachingSportsRecoveryOnly = process.argv.includes('--teaching-sports-recovery-only');
const eastOnly = process.argv.includes('--east-only');
const eastRecoveryOnly = process.argv.includes('--east-recovery-only');

function command(method, params = {}, sessionId) {
  const id = ++nextId;
  return new Promise((done, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`Browser command timed out: ${method}`));
    }, 15000);
    pending.set(id, { done, reject, timer });
    socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
}
async function evaluate(page, expression) {
  const reply = await command(
    'Runtime.evaluate',
    { expression, awaitPromise: true, returnByValue: true },
    page.id,
  );
  if (reply.exceptionDetails) throw new Error(JSON.stringify(reply.exceptionDetails));
  return reply.result.value;
}
async function until(page, expression, attempts = 150) {
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      if (await evaluate(page, expression)) return;
    } catch (error) {
      if (
        !/Inspected target navigated|Cannot find context|Execution context was destroyed/.test(
          String(error),
        )
      )
        throw error;
    }
    await delay(100);
  }
  throw new Error(
    `Timed out: ${expression}\n${await evaluate(page, 'document.body.innerText.slice(-2500)')}\n${JSON.stringify(await evaluate(page, 'globalThis.testScene && ({phase:testScene.services.controller.getView(), disposed:testScene.disposed, network:testScene.services.network.getStatus(), roomHidden:document.querySelector("#room-page").hidden, modal:document.querySelector("dialog[open]")?.id,consent:document.querySelector("#risk-consent").checked})'))}`,
  );
}
async function click(page, selector) {
  // Release capture for HUD clicks in the harness; closing settings with Esc now recaptures it.
  if (
    selector !== '#game-canvas canvas' &&
    (await evaluate(page, '!!document.pointerLockElement'))
  ) {
    await attachScene(page);
    await evaluate(page, 'testScene.releaseMouse()');
    await until(page, '!document.pointerLockElement');
  }
  if (selector === '#mode-room') selector = '.v19-teammate-one';
  if (selector === '#mode-solo' && (await evaluate(page, '!testScene.services.network.isInRoom()')))
    return;
  if (
    selector === '#next' &&
    (await evaluate(page, 'document.querySelector("#app").dataset.phase === "preparing"'))
  ) {
    if (
      await evaluate(
        page,
        'testScene.services.network.isInRoom() && document.querySelector("#room-page").hidden',
      )
    )
      await click(page, '#start');
    return;
  }
  if (selector.startsWith('#inventory ')) {
    if (await evaluate(page, 'document.querySelector("#inventory-panel").hidden'))
      await click(page, '#toggle-inventory');
    const liSelector = selector.replace(/ (?:button|\[data-hotbar-assign\]).*$/, '');
    const id = await evaluate(
      page,
      `document.querySelector(${JSON.stringify(liSelector)})?.dataset.instanceId`,
    );
    if (id) await click(page, `.item-slot[data-item-id="${id}"]`);
  }
  await until(
    page,
    `(() => { const element = document.querySelector(${JSON.stringify(selector)}); return element?.checkVisibility() && !element.disabled; })()`,
  );
  let point;
  for (let attempt = 0; attempt < 20; attempt++) {
    point = await evaluate(
      page,
      `(() => {
      const element = document.querySelector(${JSON.stringify(selector)});
      if (!element || !element.checkVisibility() || element.disabled) throw Error('Cannot click ' + ${JSON.stringify(selector)});
      if (!element.matches('#game-canvas canvas'))
        element.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
      const box = element.getBoundingClientRect();
      return {x: box.x + box.width / 2, y: box.y + box.height / 2};
    })()`,
    );
    await delay(80);
    const stable = await evaluate(
      page,
      `(() => {const el=document.querySelector(${JSON.stringify(selector)});const b=el.getBoundingClientRect(); const hit=document.elementFromPoint(${point.x},${point.y}); return Math.abs(b.x+b.width/2-${point.x})<0.5 && Math.abs(b.y+b.height/2-${point.y})<0.5 && (el===hit || el.contains(hit));})()`,
    );
    if (stable) break;
    if (attempt === 19) throw Error('Click target is obscured or moving: ' + selector);
  }
  await command(
    'Input.dispatchMouseEvent',
    { type: 'mousePressed', ...point, button: 'left', clickCount: 1 },
    page.id,
  );
  await command(
    'Input.dispatchMouseEvent',
    { type: 'mouseReleased', ...point, button: 'left', clickCount: 1 },
    page.id,
  );
}
async function screenshot(page, name) {
  const shot = await command('Page.captureScreenshot', { format: 'png' }, page.id);
  await writeFile(join(directory, `${name}.png`), Buffer.from(shot.data, 'base64'));
}
async function press(page, key, code, windowsVirtualKeyCode) {
  await command(
    'Input.dispatchKeyEvent',
    { type: 'keyDown', key, code, windowsVirtualKeyCode },
    page.id,
  );
  await command(
    'Input.dispatchKeyEvent',
    { type: 'keyUp', key, code, windowsVirtualKeyCode },
    page.id,
  );
}
async function touchDrag(page, selector, dx, dy) {
  const point = await evaluate(
    page,
    `(() => {const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2};})()`,
  );
  await command(
    'Input.dispatchTouchEvent',
    { type: 'touchStart', touchPoints: [{ ...point, id: 1 }] },
    page.id,
  );
  await command(
    'Input.dispatchTouchEvent',
    { type: 'touchMove', touchPoints: [{ x: point.x + dx, y: point.y + dy, id: 1 }] },
    page.id,
  );
  await delay(250);
  await command('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }, page.id);
  await delay(250);
}
function pass(message) {
  passed.push(message);
  console.log(`PASS ${message}`);
}

// Inspect the real production scene through Chrome's heap API. This needs no
// production debug globals or alternative gameplay implementation.
async function attachScene(page) {
  const sceneAsset = (await readdir(join(frontendRoot, 'assets'))).find((file) =>
    /^formal-world-.*\.js$/.test(file),
  );
  assert(sceneAsset);
  const prototype = await command(
    'Runtime.evaluate',
    {
      expression: `import('/assets/${sceneAsset}').then(m => Object.values(m).find(v => typeof v === 'function' && v.prototype?.start && v.prototype?.destroy)?.prototype)`,
      awaitPromise: true,
    },
    page.id,
  );
  const objects = await command(
    'Runtime.queryObjects',
    { prototypeObjectId: prototype.result.objectId },
    page.id,
  );
  await command(
    'Runtime.callFunctionOn',
    {
      objectId: objects.objects.objectId,
      functionDeclaration: `function() { globalThis.testScene = this.find(s => s.view?.renderer?.domElement?.isConnected && !s.disposed); }`,
    },
    page.id,
  );
  await until(page, '!!globalThis.testScene');
}

async function interact(page, heldMs = 150) {
  await command(
    'Input.dispatchKeyEvent',
    { type: 'keyDown', key: 'e', code: 'KeyE', windowsVirtualKeyCode: 69 },
    page.id,
  );
  await delay(heldMs);
  await command(
    'Input.dispatchKeyEvent',
    { type: 'keyUp', key: 'e', code: 'KeyE', windowsVirtualKeyCode: 69 },
    page.id,
  );
}

async function standAt(page, point, offsetY = 35) {
  if (await evaluate(page, '!!document.querySelector("#story-dialog[open]")'))
    await click(page, '#story-skip');
  await evaluate(
    page,
    `(() => {
    const target = ${JSON.stringify(point)};
    testScene.position = { x: target.x, y: target.y + ${offsetY} };
    testScene.clearInteractions();
    testScene.aim = -Math.PI / 2;
    testScene.view.resetCamera();
    testScene.lighting.enabled = true;
    testScene.services.controller.activateInvulnerability(60000);
    // Keep this story/shop integration scenario independent of timed combat
    // spawns and hug requests, which have their own scene regression tests.
    testScene.combat.enemies = testScene.combat.enemies.filter(e => e.id === 'story-garden-help');
    testScene.combat.updateSpawns = () => [];
  })()`,
  );
  await delay(200);
  if (await evaluate(page, '!!document.querySelector("#story-dialog[open]")'))
    await click(page, '#story-skip');
  // Desktop flashlight aim follows the camera, including without pointer lock.
  // Teleporting through the test seam needs two render frames: cameraAim reads
  // the last rendered avatar, then the following input frame uses its new position.
  await until(
    page,
    `!testScene.services.controller.isPaused() &&
    !document.querySelector('dialog[open]') && Math.abs(testScene.aim + Math.PI / 2) < 0.01`,
  );
}

async function searchEvidence(page, itemId, screenshotName) {
  await until(page, 'testScene.lastRaidId === testScene.services.controller.getView().raidId');
  const authored = {
    'marked-campus-map': geometry.chapterTwoPoints.campusMap,
    'siyuan-key': geometry.chapterTwoPoints.siyuanKey,
    'soothe-charm': geometry.chapterThreePoints.help,
    'complete-record': geometry.chapterThreePoints.record,
  }[itemId];
  if (authored) {
    await standAt(page, authored, itemId === 'soothe-charm' ? 20 : 35);
    if (itemId === 'soothe-charm') {
      await command(
        'Input.dispatchKeyEvent',
        { type: 'keyDown', key: 'q', code: 'KeyQ', windowsVirtualKeyCode: 81 },
        page.id,
      );
      await delay(1800);
      await command(
        'Input.dispatchKeyEvent',
        { type: 'keyUp', key: 'q', code: 'KeyQ', windowsVirtualKeyCode: 81 },
        page.id,
      );
    } else await interact(page);
    await until(
      page,
      `testScene.services.inventory.getCarriedItems().some(i => i.itemId === ${JSON.stringify(itemId)})`,
    );
    await until(page, 'document.querySelector("#story-dialog").open');
    if (screenshotName) await screenshot(page, screenshotName);
    await click(page, '#story-skip');
    return;
  }
  const point = await evaluate(
    page,
    `testScene.searchPoints.find(p => p.itemId === ${JSON.stringify(itemId)})`,
  );
  assert(point, `${itemId} search point exists`);
  await standAt(page, point);
  assert(
    await evaluate(page, `testScene.frame().visibleChests.includes(${JSON.stringify(point.id)})`),
    `flashlight reveals ${itemId}: ${JSON.stringify(await evaluate(page, '({position:testScene.position,aim:testScene.aim,interaction:testScene.interaction})'))}`,
  );
  assert(
    await evaluate(
      page,
      `testScene.view.chests.get(${JSON.stringify(point.id)}).mesh.material.depthWrite`,
    ),
    'chest cutout participates in 3D depth testing',
  );
  await interact(page, 1000);
  if (screenshotName) await screenshot(page, screenshotName);
  await interact(page, 2500);
  await until(page, 'document.querySelector("#story-dialog").open');
  await click(page, '#story-skip');
  await delay(150);
}
async function newPage(
  name,
  {
    mobile = false,
    touchLandscape = false,
    failAsset = false,
    legacyCache = false,
    currency = 0,
    warehouse = [],
    chapters = [],
  } = {},
) {
  const { browserContextId } = await command('Target.createBrowserContext', {
    disposeOnDetach: true,
  });
  const { targetId } = await command('Target.createTarget', {
    url: 'about:blank',
    browserContextId,
  });
  const { sessionId } = await command('Target.attachToTarget', { targetId, flatten: true });
  const page = { id: sessionId, browserContextId, name, errors: [], frames: [], failAsset };
  pages.set(sessionId, page);
  await command('Runtime.enable', {}, sessionId);
  await command('Page.enable', {}, sessionId);
  await command('Network.enable', {}, sessionId);
  await command('Emulation.setFocusEmulationEnabled', { enabled: true }, sessionId);
  await command(
    'Emulation.setDeviceMetricsOverride',
    {
      width: mobile ? 844 : 1440,
      height: mobile ? 390 : 900,
      deviceScaleFactor: 1,
      mobile,
    },
    sessionId,
  );
  if (mobile)
    await command(
      'Network.setUserAgentOverride',
      {
        userAgent:
          'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
        platform: 'Linux armv8l',
      },
      sessionId,
    );
  if (mobile)
    await command(
      'Emulation.setTouchEmulationEnabled',
      { enabled: true, maxTouchPoints: 1 },
      sessionId,
    );
  if (failAsset)
    await command('Fetch.enable', { patterns: [{ urlPattern: '*player-idle.png*' }] }, sessionId);
  await command('Page.navigate', { url: origin }, sessionId);
  await until(page, '!!document.querySelector("#auth-form")');
  if (legacyCache) await primeLegacySpriteCache(page);
  const username = `flow_${stamp}_${name}`;
  const displayName = `测试${name}`;
  const password = randomBytes(24).toString('base64url');
  if (name === 'host') {
    for (const [width, height] of [
      [1280, 720],
      [1024, 576],
      [1440, 900],
    ]) {
      await command(
        'Emulation.setDeviceMetricsOverride',
        { width, height, deviceScaleFactor: 1, mobile: false },
        page.id,
      );
      assert(
        await evaluate(
          page,
          '(() => { const box = document.querySelector("#auth-submit").getBoundingClientRect(); return box.top >= 0 && box.bottom <= innerHeight; })()',
        ),
        'login button stays in the viewport',
      );
    }
    await screenshot(page, '36-login');
  }
  if (currency === 0 && !warehouse.length && !chapters.length) await click(page, '#tab-register');
  else {
    await evaluate(
      page,
      `(async () => {
      const post = async (url, body) => {
        const response = await fetch(url, {
          method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Game-Request': '1' },
          body: JSON.stringify(body),
        });
        if (!response.ok) throw Error(url + ' returned ' + response.status);
        return response.status === 204 ? null : response.json();
      };
      await post('/api/auth/register', ${JSON.stringify({ username, displayName, password })});
      const { leaseToken, revision } = await post('/api/save/open', { clientId: crypto.randomUUID() });
      await post('/api/save', { leaseToken, revision, data: {
        schemaVersion: 4, currency: ${currency}, warehouse: ${JSON.stringify(warehouse)}, mailbox: [], codexIds: [],
        unlockedChapterIds: ${JSON.stringify(chapters)}, settledRaidIds: [], activeRaid: null, lastResult: null,
      } });
      await post('/api/auth/logout', {});
    })()`,
    );
  }
  await evaluate(
    page,
    `(() => {
    document.querySelector('#auth-username').value = ${JSON.stringify(username)};
    document.querySelector('#auth-name').value = ${JSON.stringify(displayName)};
    document.querySelector('#auth-password').value = document.querySelector('#auth-confirm').value = ${JSON.stringify(password)};
  })()`,
  );
  await click(page, '#auth-submit');
  await until(
    page,
    `document.querySelector('#game-load-status')?.dataset.state === '${failAsset ? 'error' : 'ready'}'`,
  );
  assert.equal(
    await evaluate(page, '!!document.querySelector("#game-rules[open]")'),
    false,
    'rules do not obstruct entry',
  );
  await click(page, '#prologue-skip');
  if (touchLandscape) {
    await command(
      'Network.setUserAgentOverride',
      {
        userAgent:
          'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
        platform: 'Linux armv8l',
      },
      sessionId,
    );
    await command(
      'Emulation.setDeviceMetricsOverride',
      {
        width: 844,
        height: 390,
        deviceScaleFactor: 1,
        mobile: true,
      },
      sessionId,
    );
  }
  return page;
}
async function primeLegacySpriteCache(page) {
  // The November 3 release used 128px frames at the same URLs; the new release uses 176px.
  // Materialize those earlier dimensions and warm the real HTTP cache before upgrading files.
  const paths = (await readdir(join(frontendRoot, 'assets/characters/processed')))
    .filter((file) => file.endsWith('.png'))
    .map((file) => `assets/characters/processed/${file}`);
  const fixtures = await evaluate(
    page,
    `(async () => Promise.all(${JSON.stringify(paths)}.map(async path => {
      const image = new Image();
      image.src = path + '?cache-fixture=current';
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth / 176 * 128;
      canvas.height = 128;
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      return {path, base64: canvas.toDataURL('image/png').split(',')[1]};
    })))()`,
  );
  const originals = await Promise.all(
    paths.map(async (path) => ({ path, bytes: await readFile(join(frontendRoot, path)) })),
  );
  try {
    const modified = new Date(Date.now() - 7 * 86400000);
    for (const { path, base64 } of fixtures) {
      const file = join(frontendRoot, path);
      await writeFile(file, Buffer.from(base64, 'base64'));
      await utimes(file, modified, modified);
    }
    const dimensions = await evaluate(
      page,
      `(async () => Promise.all(${JSON.stringify(paths)}.map(async path => {
        const bytes = await (await fetch(path)).arrayBuffer();
        return new DataView(bytes).getUint32(20);
      })))()`,
    );
    assert(
      dimensions.every((height) => height === 128),
      'legacy sprite files warmed in cache',
    );
  } finally {
    for (const { path, bytes } of originals) await writeFile(join(frontendRoot, path), bytes);
  }
  assert.equal(
    await evaluate(
      page,
      '(async () => new DataView(await (await fetch("assets/characters/processed/duck-idle.png")).arrayBuffer()).getUint32(20))()',
    ),
    128,
    'old unversioned image remains cached after server files upgrade to 176px',
  );
}
async function consent(page) {
  if (!(await evaluate(page, 'document.querySelector("#risk-consent").checked')))
    await click(page, '#risk-consent');
}
async function abandon(page) {
  if (!(await evaluate(page, 'document.querySelector("#raid-settings").open')))
    await click(page, '#open-raid-settings');
  await click(page, '#abandon');
  await click(page, '#confirm-ok');
  await until(page, 'document.querySelector("#app").dataset.phase === "preparing"');
}
async function move(page, duration = 350) {
  await command(
    'Input.dispatchKeyEvent',
    { type: 'keyDown', key: 'd', code: 'KeyD', windowsVirtualKeyCode: 68 },
    page.id,
  );
  await delay(duration);
  await command(
    'Input.dispatchKeyEvent',
    { type: 'keyUp', key: 'd', code: 'KeyD', windowsVirtualKeyCode: 68 },
    page.id,
  );
}

async function verifyImmersiveLayout(page, width, height, mobile = false) {
  await command(
    'Emulation.setDeviceMetricsOverride',
    {
      width,
      height,
      deviceScaleFactor: 1,
      mobile,
    },
    page.id,
  );
  await delay(300);
  const layout = await evaluate(
    page,
    `(() => {
    const canvas = document.querySelector('#game-canvas canvas').getBoundingClientRect();
    const selectors = ['.raid-location', '.formal-story-objective', '#tutorial', '#team-status',
      '#raid-value', '.map-hud-right', '#open-campus-map', '.formal-camera-controls',
      '.interaction', '#raid-hotbar', '#toggle-inventory', '#key-prompt', '#map-toast',
      '.touch-controls .touch-stick', '.touch-aim', '.touch-actions'];
    const boxes = selectors.flatMap(selector => {
      const el = document.querySelector(selector);
      if (!el?.checkVisibility()) return [];
      const r = el.getBoundingClientRect();
      return [{selector, x:r.x, y:r.y, width:r.width, height:r.height}];
    });
    return {width:innerWidth, height:innerHeight, canvas:{x:canvas.x,y:canvas.y,width:canvas.width,height:canvas.height},
      scroll:document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight,
      boxes, bars:document.querySelectorAll('.map-top').length};
  })()`,
  );
  assert.equal(layout.bars, 0, 'old top bar removed');
  assert.equal(layout.scroll, false, 'no document scrolling');
  // Touch intentionally fits a centred 1280×720 artboard (fitMobileStage).
  // Desktop raids fill the viewport. Assert each existing policy explicitly.
  const fit = mobile ? Math.min(layout.width / 1280, layout.height / 720) : 1;
  const expectedWidth = mobile ? 1280 * fit : layout.width;
  const expectedHeight = mobile ? 720 * fit : layout.height;
  assert(
    Math.abs(layout.canvas.x - (layout.width - expectedWidth) / 2) < 1 &&
      Math.abs(layout.canvas.y - (layout.height - expectedHeight) / 2) < 1,
    `canvas follows the desktop or touch origin policy: ${JSON.stringify(layout)}`,
  );
  assert(
    Math.abs(layout.canvas.width - expectedWidth) < 1 &&
      Math.abs(layout.canvas.height - expectedHeight) < 1,
    `canvas follows the desktop or touch size policy: ${JSON.stringify(layout)}`,
  );
  for (const box of layout.boxes) {
    assert(
      box.x >= -1 &&
        box.y >= -1 &&
        box.x + box.width <= layout.width + 1 &&
        box.y + box.height <= layout.height + 1,
      `HUD fits viewport: ${JSON.stringify(box)}`,
    );
  }
  for (let i = 0; i < layout.boxes.length; i++)
    for (let j = i + 1; j < layout.boxes.length; j++) {
      const a = layout.boxes[i],
        b = layout.boxes[j];
      assert(
        !(
          a.x < b.x + b.width - 1 &&
          b.x < a.x + a.width - 1 &&
          a.y < b.y + b.height - 1 &&
          b.y < a.y + a.height - 1
        ),
        `HUD overlap at ${width}×${height}: ${JSON.stringify([a, b])}`,
      );
    }
  await screenshot(page, `immersive-${mobile ? 'touch' : 'desktop'}-${width}x${height}`);
}

async function verifyControlsFlow() {
  const page = await newPage('controls', { currency: 1000 });
  await command('Browser.setPermission', {
    permission: { name: 'keyboard-lock' },
    setting: 'granted',
    browserContextId: page.browserContextId,
  });
  await click(page, '[data-lobby-tab="settings"]');
  await click(page, '.keybinding-details summary');
  assert.equal(
    await evaluate(page, `document.querySelector('[data-control-action="cursor"]').textContent`),
    '鼠标中键',
  );
  const binding = (action) => '[data-control-action="' + action + '"]';
  const rebind = async (action, key, code, virtualKey) => {
    await click(page, binding(action));
    await press(page, key, code, virtualKey);
  };
  const setSensitivity = async (value) => {
    await evaluate(
      page,
      `(() => { const slider = document.querySelector('#mouse-sensitivity'); slider.value = ${value}; slider.dispatchEvent(new Event('input', {bubbles:true})); })()`,
    );
  };
  const checkLayout = async (name) => {
    const result = await evaluate(
      page,
      `(() => {
      const rect = document.querySelector('#raid-settings[open]')?.getBoundingClientRect();
      return { scroll:document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight,
        dialog:rect ? {x:rect.x,y:rect.y,right:rect.right,bottom:rect.bottom} : null,
        width:innerWidth,height:innerHeight };
    })()`,
    );
    assert.equal(result.scroll, false, 'controls do not cause page scrolling');
    if (result.dialog)
      assert(
        result.dialog.x >= -1 &&
          result.dialog.y >= -1 &&
          result.dialog.right <= result.width + 1 &&
          result.dialog.bottom <= result.height + 1,
        JSON.stringify(result),
      );
    await screenshot(page, name);
  };
  await setSensitivity(1.75);
  await rebind('e', 'w', 'KeyW', 87);
  assert.match(
    await evaluate(page, 'document.querySelector("#control-settings-status").textContent'),
    /冲突/,
  );
  await press(page, 'Escape', 'Escape', 27);
  assert.equal(
    await evaluate(page, `document.querySelector('[data-control-action="e"]').textContent`),
    'E',
  );
  await click(page, binding('mouse-primary'));
  const mouseBindingPoint = await evaluate(
    page,
    `(() => { const r=document.querySelector('[data-control-action="mouse-primary"]').getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}; })()`,
  );
  for (const type of ['mousePressed', 'mouseReleased'])
    await command(
      'Input.dispatchMouseEvent',
      { type, ...mouseBindingPoint, button: 'right', clickCount: 1 },
      page.id,
    );
  assert.equal(
    await evaluate(
      page,
      `document.querySelector('[data-control-action="mouse-primary"]').textContent`,
    ),
    '鼠标右键',
  );
  await rebind('w', 'i', 'KeyI', 73);
  await rebind('e', 'f', 'KeyF', 70);
  await rebind('inventory', 'b', 'KeyB', 66);
  await rebind('map', 'n', 'KeyN', 78);
  await rebind('settings', 'p', 'KeyP', 80);
  await rebind('1', 'z', 'KeyZ', 90);
  for (const [width, height] of [
    [1280, 720],
    [1440, 900],
    [1024, 576],
  ]) {
    await command(
      'Emulation.setDeviceMetricsOverride',
      { width, height, deviceScaleFactor: 1, mobile: false },
      page.id,
    );
    await checkLayout('controls-lobby-' + width + 'x' + height);
  }
  const previousDocument = await evaluate(page, 'performance.timeOrigin');
  await command('Page.reload', {}, page.id);
  await until(page, 'performance.timeOrigin !== ' + previousDocument);
  await until(
    page,
    'document.querySelector("#game-load-status")?.dataset.state === "ready" && !!document.querySelector("#mouse-sensitivity")',
  );
  if (await evaluate(page, 'document.querySelector("#prologue-skip")?.checkVisibility()'))
    await click(page, '#prologue-skip');
  assert.equal(await evaluate(page, 'document.querySelector("#mouse-sensitivity").value'), '1.75');
  assert.equal(
    await evaluate(page, `document.querySelector('[data-control-action="e"]').textContent`),
    'F',
  );
  await consent(page);
  await click(page, '#start');
  await until(page, 'document.querySelector("#app").dataset.phase === "active"');
  await attachScene(page);
  await until(
    page,
    'document.querySelector(".explore-loader").hidden && !testScene.services.controller.isPaused()',
  );
  // Main now gives Escape to the tutorial first; finish it before checking pause shortcuts.
  if (await evaluate(page, 'document.querySelector("#tutorial-skip")?.checkVisibility()'))
    await press(page, 'F1', 'F1', 112);
  await until(page, 'document.pointerLockElement === testScene.view.renderer.domElement');
  const middleClick = async () => {
    for (const type of ['mousePressed', 'mouseReleased'])
      await command(
        'Input.dispatchMouseEvent',
        { type, x: 600, y: 400, button: 'middle', clickCount: 1 },
        page.id,
      );
  };
  await middleClick();
  await until(page, '!document.pointerLockElement');
  assert.equal(
    await evaluate(
      page,
      'testScene.services.controller.isPaused() || document.querySelector("#raid-settings").open',
    ),
    false,
  );
  const cursorYaw = await evaluate(page, 'testScene.view.cameraRig.yaw');
  for (const x of [610, 630, 650])
    await command('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y: 400 }, page.id);
  assert.equal(
    await evaluate(page, 'testScene.view.cameraRig.yaw'),
    cursorYaw,
    'visible cursor freezes mouse look',
  );
  await screenshot(page, 'controls-middle-cursor');
  // The released cursor can reach HUD controls through normal browser input.
  await click(page, '#open-campus-map');
  await until(page, 'document.querySelector("#campus-map-dialog").open');
  await click(page, '#close-campus-map');
  await until(page, 'document.pointerLockElement === testScene.view.renderer.domElement');
  await middleClick();
  await until(page, '!document.pointerLockElement');
  await middleClick();
  await until(page, 'document.pointerLockElement === testScene.view.renderer.domElement');
  await middleClick();
  await until(page, '!document.pointerLockElement');
  await click(page, '#game-canvas canvas');
  await until(page, 'document.pointerLockElement === testScene.view.renderer.domElement');
  assert.equal(
    await evaluate(
      page,
      'testScene.controls.keys.has("mouse-primary") || testScene.controls.pressed.has("mouse-primary")',
    ),
    false,
    'resume click does not attack',
  );
  await command(
    'Input.dispatchKeyEvent',
    { type: 'keyDown', key: 'i', code: 'KeyI', windowsVirtualKeyCode: 73 },
    page.id,
  );
  assert(
    await evaluate(page, 'testScene.controls.keys.has("w")'),
    'rebound forward key reaches world input',
  );
  await command(
    'Input.dispatchKeyEvent',
    { type: 'keyUp', key: 'i', code: 'KeyI', windowsVirtualKeyCode: 73 },
    page.id,
  );
  await command(
    'Input.dispatchKeyEvent',
    { type: 'keyDown', key: 'w', code: 'KeyW', windowsVirtualKeyCode: 87 },
    page.id,
  );
  assert.equal(
    await evaluate(page, 'testScene.controls.keys.has("w")'),
    false,
    'old forward key is inactive',
  );
  await command(
    'Input.dispatchKeyEvent',
    { type: 'keyUp', key: 'w', code: 'KeyW', windowsVirtualKeyCode: 87 },
    page.id,
  );
  await press(page, '3', 'Digit3', 51);
  await until(
    page,
    `document.querySelector('[data-hotbar-slot="2"]').getAttribute('aria-pressed') === 'true'`,
  );
  await press(page, 'z', 'KeyZ', 90);
  await until(
    page,
    `document.querySelector('[data-hotbar-slot="0"]').getAttribute('aria-pressed') === 'true'`,
  );
  await press(page, 'b', 'KeyB', 66);
  await until(page, '!document.querySelector("#inventory-panel").hidden');
  await press(page, 'b', 'KeyB', 66);
  await until(page, 'document.querySelector("#inventory-panel").hidden');
  await press(page, 'n', 'KeyN', 78);
  await until(page, 'document.querySelector("#campus-map-dialog").open');
  await press(page, 'n', 'KeyN', 78);
  await until(page, '!document.querySelector("#campus-map-dialog").open');
  assert.equal(
    await evaluate(page, 'document.querySelector("#toggle-inventory kbd").textContent'),
    'B',
  );
  assert.equal(
    await evaluate(page, 'document.querySelector("[data-hotbar-slot] kbd").textContent'),
    'Z',
  );
  await press(page, 'p', 'KeyP', 80);
  await until(page, 'document.querySelector("#raid-settings").open');
  assert.equal(await evaluate(page, 'testScene.services.controller.isPaused()'), true);
  assert.equal(
    await evaluate(page, 'document.querySelector("#raid-settings-slot #mouse-sensitivity").value'),
    '1.75',
  );
  if (!(await evaluate(page, 'document.querySelector("#raid-settings .keybinding-details").open')))
    await click(page, '#raid-settings .keybinding-details summary');
  await until(page, 'document.querySelector("#raid-settings .keybinding-details").open');
  // Editing in a paused raid cannot leak through to movement or shortcut handlers.
  await rebind('l', 'h', 'KeyH', 72);
  await rebind('cursor', 'u', 'KeyU', 85);
  assert.equal(await evaluate(page, 'testScene.controls.keys.size'), 0);
  await setSensitivity(2.5);
  for (const [width, height] of [
    [1280, 720],
    [1440, 900],
    [1024, 576],
  ]) {
    await command(
      'Emulation.setDeviceMetricsOverride',
      { width, height, deviceScaleFactor: 1, mobile: false },
      page.id,
    );
    await checkLayout('controls-raid-' + width + 'x' + height);
  }
  await click(page, '#resume-raid');
  await until(page, '!document.querySelector("#raid-settings").open');
  await press(page, 'u', 'KeyU', 85);
  await until(page, '!document.pointerLockElement');
  assert.equal(await evaluate(page, 'testScene.services.controller.isPaused()'), false);
  await press(page, 'u', 'KeyU', 85);
  await until(page, 'document.pointerLockElement === testScene.view.renderer.domElement');
  // Observe the real camera adapter after trusted browser mouse events.
  await evaluate(
    page,
    `(() => { const orbit=testScene.view.orbitCamera.bind(testScene.view); globalThis.controlMouseDeltas=[]; testScene.view.orbitCamera=(x,y)=>{controlMouseDeltas.push([x,y]);orbit(x,y);}; })()`,
  );
  for (const x of [400, 420, 440, 460])
    await command('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y: 300 }, page.id);
  await until(page, 'controlMouseDeltas.length > 1');
  assert.equal(
    await evaluate(page, 'controlMouseDeltas.at(-1)[0]'),
    25,
    '2.5x sensitivity scales the main branch horizontal mouse look gain',
  );
  const flashlight = await evaluate(page, 'testScene.lighting.enabled');
  await press(page, 'h', 'KeyH', 72);
  await until(page, 'testScene.lighting.enabled !== ' + flashlight);
  await press(page, 'p', 'KeyP', 80);
  await until(page, 'document.querySelector("#raid-settings").open');
  // Same custom settings key closes the pause dialog, while Esc remains a fallback.
  await press(page, 'p', 'KeyP', 80);
  await until(page, '!document.querySelector("#raid-settings").open');
  // Wait for the asynchronous close handler to return the shared settings panel.
  await until(page, '!!document.querySelector("#lobby-settings-slot #mouse-sensitivity")');
  await press(page, 'Escape', 'Escape', 27);
  await until(page, 'document.querySelector("#raid-settings").open');
  await click(page, '#reset-controls');
  assert.equal(await evaluate(page, 'document.querySelector("#mouse-sensitivity").value'), '1');
  assert.equal(
    await evaluate(page, `document.querySelector('[data-control-action="inventory"]').textContent`),
    'Tab',
  );
  assert.equal(
    await evaluate(page, `document.querySelector('[data-control-action="cursor"]').textContent`),
    '鼠标中键',
  );
  await abandon(page);
  await click(page, '[data-lobby-tab="settings"]');
  assert.equal(
    await evaluate(page, 'document.querySelector("#lobby-settings-slot #mouse-sensitivity").value'),
    '1',
  );
  pass(
    'Desktop lobby/raid sensitivity, binding conflicts and cancellation, persisted keys, real movement/menu/camera input, restore defaults and three viewport layouts',
  );
  const mobile = await newPage('ctouch', { mobile: true, currency: 1000 });
  await click(mobile, '[data-lobby-tab="settings"]');
  assert.equal(
    await evaluate(mobile, 'document.querySelector(".desktop-control-settings").checkVisibility()'),
    false,
  );
  await click(mobile, '[data-lobby-panel="settings"] [data-lobby-tab="prepare"]');
  await consent(mobile);
  await click(mobile, '#start');
  await until(mobile, 'document.querySelector("#app").dataset.phase === "active"');
  await attachScene(mobile);
  await until(
    mobile,
    'document.querySelector(".explore-loader").hidden && !testScene.services.controller.isPaused()',
  );
  await verifyImmersiveLayout(mobile, 844, 390, true);
  pass('Touch controls stay unchanged and desktop preferences stay hidden on touch layouts');
}

async function verifyImmersiveFlow() {
  const page = await newPage('immersive', { currency: 1000 });
  await command('Browser.setPermission', {
    permission: { name: 'keyboard-lock' },
    setting: 'granted',
    browserContextId: page.browserContextId,
  });
  await evaluate(
    page,
    `(() => {
      const keyboard = navigator.keyboard;
      const lock = keyboard.lock.bind(keyboard), unlock = keyboard.unlock.bind(keyboard);
      globalThis.testKeyboardLocked = false;
      keyboard.lock = async (keys) => {
        await lock(keys);
        globalThis.testKeyboardLocked = keys.length === 1 && keys[0] === 'Escape';
      };
      keyboard.unlock = () => { unlock(); globalThis.testKeyboardLocked = false; };
    })()`,
  );
  await consent(page);
  await click(page, '#start');
  await until(page, 'document.querySelector("#app").dataset.phase === "active"');
  await attachScene(page);
  await until(
    page,
    'document.fullscreenElement === document.documentElement && testKeyboardLocked',
  );
  await until(
    page,
    'document.querySelector(".explore-loader").hidden && !testScene.services.controller.isPaused()',
  );
  await until(page, 'document.pointerLockElement === testScene.view.renderer.domElement');
  await until(page, '!testScene.services.controller.isPaused()');
  await screenshot(page, 'immersive-fullscreen-entry');
  assert.equal(
    await evaluate(page, 'testScene.view.cameraInfo().includes("俯角 18° · 缩放 5.0")'),
    true,
  );
  const yaw = await evaluate(page, 'testScene.view.cameraRig.yaw');
  for (const x of [550, 570, 590])
    await command('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y: 450 }, page.id);
  await delay(150);
  assert.notEqual(
    await evaluate(page, 'testScene.view.cameraRig.yaw'),
    yaw,
    'start captures continuous mouse look without a canvas click',
  );
  const pitch = await evaluate(page, 'testScene.view.cameraRig.pitch');
  for (const y of [460, 480, 500])
    await command('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 590, y }, page.id);
  await delay(150);
  const lookingDown = await evaluate(page, 'testScene.view.cameraRig.pitch');
  assert(lookingDown > pitch, 'mouse movement turns the camera down');
  for (const y of [480, 460, 440])
    await command('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 590, y }, page.id);
  await delay(150);
  assert(
    (await evaluate(page, 'testScene.view.cameraRig.pitch')) < lookingDown,
    'mouse movement turns the camera back up',
  );
  // Story events arrive during gameplay without a fresh user gesture.
  for (const method of ['mouse', 'Enter', ' ']) {
    await evaluate(
      page,
      `testScene.services.events.emit('StoryDiscovered', {
        raidId: testScene.services.controller.getView().raidId,
        locationId: 'pointer-lock-story-${method}', chapterId: 'siyuan-code',
        title: '视角恢复测试', text: '剧情结束后直接转动视角。'
      })`,
    );
    await until(page, 'document.querySelector("#story-dialog").open');
    assert.equal(
      await evaluate(page, 'document.pointerLockElement === testScene.view.renderer.domElement'),
      true,
      'story keeps the cursor captured while reading',
    );
    assert.equal(await evaluate(page, 'testScene.services.controller.isPaused()'), true);
    const storyYaw = await evaluate(page, 'testScene.view.cameraRig.yaw');
    for (const x of [600, 620, 640])
      await command('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y: 450 }, page.id);
    await delay(100);
    assert.equal(await evaluate(page, 'testScene.view.cameraRig.yaw'), storyYaw);
    for (let advance = 0; advance < 2; advance++) {
      if (method === 'mouse') {
        for (const type of ['mousePressed', 'mouseReleased'])
          await command(
            'Input.dispatchMouseEvent',
            { type, x: 640, y: 450, button: 'left', clickCount: 1 },
            page.id,
          );
      } else {
        await press(
          page,
          method,
          method === 'Enter' ? 'Enter' : 'Space',
          method === 'Enter' ? 13 : 32,
        );
      }
      if (!(await evaluate(page, 'document.querySelector("#story-dialog").open'))) break;
    }
    await until(
      page,
      '!document.querySelector("#story-dialog").open && !testScene.services.controller.isPaused()',
    );
    assert.equal(
      await evaluate(page, 'document.pointerLockElement === testScene.view.renderer.domElement'),
      true,
      'closing the story keeps the cursor captured without a canvas click',
    );
    for (const x of [660, 680, 700])
      await command('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y: 450 }, page.id);
    await delay(100);
    assert.notEqual(
      await evaluate(page, 'testScene.view.cameraRig.yaw'),
      storyYaw,
      'mouse movement immediately resumes camera look after the story',
    );
  }
  await screenshot(page, 'immersive-story-mouse-look');
  await press(page, 'Escape', 'Escape', 27);
  await until(
    page,
    'document.querySelector("#raid-settings").open && !document.pointerLockElement',
  );
  assert.equal(await evaluate(page, '!!document.fullscreenElement && testKeyboardLocked'), true);
  await click(page, '#resume-raid');
  await until(page, 'document.pointerLockElement === testScene.view.renderer.domElement');
  for (const [key, code, keyCode] of [
    ['Escape', 'Escape', 27],
    ['m', 'KeyM', 77],
  ]) {
    await press(page, 'm', 'KeyM', 77);
    await until(
      page,
      'document.querySelector("#campus-map-dialog").open && !document.pointerLockElement',
    );
    await press(page, key, code, keyCode);
    await until(
      page,
      '!document.querySelector("#campus-map-dialog").open && document.pointerLockElement === testScene.view.renderer.domElement',
    );
  }
  await press(page, 'Escape', 'Escape', 27);
  await until(page, 'document.querySelector("#raid-settings").open');
  await press(page, 'Escape', 'Escape', 27);
  await until(
    page,
    '!document.querySelector("#raid-settings").open && document.pointerLockElement === testScene.view.renderer.domElement',
  );
  const resumedYaw = await evaluate(page, 'testScene.view.cameraRig.yaw');
  for (const x of [610, 630, 650])
    await command('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y: 450 }, page.id);
  await delay(150);
  assert.notEqual(
    await evaluate(page, 'testScene.view.cameraRig.yaw'),
    resumedYaw,
    'M/Escape transitions restore continuous mouse look without a canvas click',
  );
  await screenshot(page, 'immersive-keyboard-resume');
  assert.equal(await evaluate(page, '!!document.fullscreenElement && testKeyboardLocked'), true);
  await evaluate(page, 'document.exitFullscreen()');
  await until(
    page,
    '!document.fullscreenElement && !testKeyboardLocked && !document.pointerLockElement && document.querySelector("#raid-settings").open',
  );
  await click(page, '#mobile-fullscreen');
  await until(page, '!!document.fullscreenElement && testKeyboardLocked');
  await click(page, '#resume-raid');
  await until(page, 'document.pointerLockElement === testScene.view.renderer.domElement');
  await press(page, 'Tab', 'Tab', 9);
  await until(
    page,
    '!document.querySelector("#inventory-panel").hidden && !document.pointerLockElement',
  );
  await press(page, 'Escape', 'Escape', 27);
  await until(page, 'document.querySelector("#inventory-panel").hidden');
  // Use actual reset control after releasing capture via the normal settings flow.
  await click(page, '#camera-reset');
  await evaluate(page, 'testScene.services.controller.activateInvulnerability(60000)');
  for (const [width, height] of [
    [1920, 1080],
    [1366, 768],
    [1024, 768],
    [2560, 1080],
  ])
    await verifyImmersiveLayout(page, width, height);
  await click(page, '#open-campus-map');
  await until(
    page,
    'document.querySelector("#campus-map-dialog").open && !document.pointerLockElement',
  );
  await screenshot(page, 'immersive-expanded-map');
  await click(page, '#close-campus-map');
  await until(
    page,
    '!document.querySelector("#campus-map-dialog").open && document.pointerLockElement === testScene.view.renderer.domElement',
  );
  await abandon(page);
  assert.equal(
    await evaluate(page, 'testKeyboardLocked'),
    false,
    'lobby returns Escape to browser',
  );
  assert.equal(
    await evaluate(page, 'document.documentElement.classList.contains("raid-immersive")'),
    false,
    'lobby restores fixed stage',
  );
  await screenshot(page, 'immersive-return-lobby');
  await command('Target.disposeBrowserContext', { browserContextId: page.browserContextId });

  const denied = await newPage('hover');
  await consent(denied);
  await evaluate(
    denied,
    'HTMLCanvasElement.prototype.requestPointerLock = () => Promise.reject(new Error("Test capture denial"))',
  );
  await click(denied, '#start');
  await until(denied, 'document.querySelector("#app").dataset.phase === "active"');
  await attachScene(denied);
  await until(
    denied,
    'document.querySelector(".explore-loader").hidden && !testScene.services.controller.isPaused()',
  );
  const before = await evaluate(denied, 'testScene.view.cameraRig.yaw');
  for (const x of [600, 620, 640])
    await command('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y: 450 }, denied.id);
  assert.notEqual(
    await evaluate(denied, 'testScene.view.cameraRig.yaw'),
    before,
    'denied capture allows hover look without clicking',
  );
  await abandon(denied);
  await command('Target.disposeBrowserContext', { browserContextId: denied.browserContextId });

  const mobile = await newPage('itouch', { mobile: true });
  await consent(mobile);
  await click(mobile, '#start');
  await until(mobile, 'document.querySelector("#app").dataset.phase === "active"');
  await attachScene(mobile);
  await until(
    mobile,
    'document.querySelector(".explore-loader").hidden && !testScene.services.controller.isPaused()',
  );
  for (const [width, height] of [
    [844, 390],
    [390, 844],
    [844, 300],
  ])
    await verifyImmersiveLayout(mobile, width, height, true);
  await command('Target.disposeBrowserContext', { browserContextId: mobile.browserContextId });
  pass(
    'Immersive entry, automatic capture/resume, hover fallback, full viewport, HUD clearance and lobby restoration',
  );
}

async function verifyWeaponDurabilityFlow() {
  for (const mobile of [false, true]) {
    const device = mobile ? 'touch' : 'desktop';
    const page = await newPage(mobile ? 'durt' : 'durd', { mobile });
    await consent(page);
    await evaluate(page, 'document.querySelector("#starter-weapon").value = "stun-baton"');
    await click(page, '#start');
    await until(page, 'document.querySelector("#app").dataset.phase === "active"');
    await click(page, '#tutorial-skip');
    await attachScene(page);
    await evaluate(
      page,
      `(() => {
      testScene.combat.enemies = [];
      testScene.combat.updateSpawns = () => [];
      globalThis.durabilityWeaponId = testScene.hotbar.selected().instanceId;
      globalThis.durabilityInput = {
        move: {x:0, y:0}, aim:0, interact:false, attack:false,
        hug:false, flashlight:false, refill:false, flare:false
      };
    })()`,
    );
    await until(
      page,
      '!document.querySelector("#hotbar-weapon-durability").hidden && document.querySelector("#hotbar-weapon-durability progress").value === 100',
    );
    await screenshot(page, 'durability-full-' + device);
    await evaluate(
      page,
      `(() => {
      for (let i=0; i<80; i++) {
        testScene.combat.tick(1200);
        testScene.tick(16, {...durabilityInput, attack:true});
      }
    })()`,
    );
    await until(
      page,
      'document.querySelector("#hotbar-weapon-durability").dataset.state === "low" && document.querySelector("#hotbar-weapon-durability progress").value === 20',
    );
    await screenshot(page, 'durability-low-' + device);
    const rect = await evaluate(
      page,
      `(() => {
      const r = document.querySelector('#hotbar-weapon-durability').getBoundingClientRect();
      return {left:r.left, top:r.top, right:r.right, bottom:r.bottom, width:innerWidth, height:innerHeight};
    })()`,
    );
    assert(
      rect.left >= 0 && rect.top >= 0 && rect.right <= rect.width && rect.bottom <= rect.height,
      'durability stays inside the viewport',
    );
    assert(
      await evaluate(
        page,
        `(() => {
      const bar = document.querySelector('#hotbar-weapon-durability').getBoundingClientRect();
      const selectors = ['.interaction', '.hotbar-slots', '.touch-stick', '.touch-aim', '#toggle-inventory'];
      return selectors.every(selector => {
        const node = document.querySelector(selector);
        if (!node || !node.getClientRects().length) return true;
        const other = node.getBoundingClientRect();
        return bar.right <= other.left || other.right <= bar.left || bar.bottom <= other.top || other.bottom <= bar.top;
      });
    })()`,
      ),
      'durability does not overlap interactions, shortcuts or touch sticks',
    );
    await evaluate(
      page,
      `(() => {
      for (let i=0; i<20; i++) {
        testScene.combat.tick(1200);
        testScene.tick(16, {...durabilityInput, attack:true});
      }
      testScene.tick(16, durabilityInput);
    })()`,
    );
    await until(
      page,
      'document.querySelector("#hotbar-weapon-durability").hidden && document.querySelector("#hotbar-hint").textContent.includes("空手")',
    );
    assert.match(
      await evaluate(page, 'document.querySelector("#map-toast").textContent'),
      /电击器已报废/,
    );
    assert.equal(
      await evaluate(
        page,
        'testScene.combat.getWeaponUsesRemaining("stun-baton", durabilityWeaponId)',
      ),
      0,
    );
    await screenshot(page, 'durability-empty-' + device);
    await abandon(page);
    await until(page, 'document.querySelector("#raid-hotbar").hidden');
    await consent(page);
    await click(page, '#start');
    await until(
      page,
      'document.querySelector("#app").dataset.phase === "active" && document.querySelector("#hotbar-weapon-durability progress").value === 100',
    );
    await command('Target.disposeBrowserContext', { browserContextId: page.browserContextId });
    pass(
      'Baton durability on ' +
        device +
        ': 100 uses, low warning, scrapping clears the shortcut, new raid resets',
    );
  }
}

async function verifyHotbarFlow() {
  const page = await newPage('hotbar');
  await consent(page);
  await click(page, '#start');
  await until(page, 'document.querySelector("#app").dataset.phase === "active"');
  await click(page, '#tutorial-skip');
  await attachScene(page);
  await evaluate(
    page,
    `(() => {
      testScene.combat.enemies = [];
      testScene.combat.updateSpawns = () => [];
      const inventory = testScene.services.inventory;
      const origin = {kind:'raid-loot', obtainedInRaidId:testScene.services.controller.getView().raidId};
      if (!inventory.getCarriedItems().some(item => item.itemId === 'training-bat'))
        inventory.addLoot({instanceId:'hotbar-bat',itemId:'training-bat',origin});
      for (let i=0;i<2;i++) inventory.addLoot({instanceId:'hotbar-bandage-'+i,itemId:'bandage',origin});
    })()`,
  );
  await until(
    page,
    'document.querySelectorAll("[data-hotbar-slot]").length === 4 && document.querySelectorAll("[data-hotbar-slot]")[1].dataset.instanceId === "hotbar-bandage-0" && document.querySelectorAll("[data-hotbar-slot]")[2].dataset.instanceId === "hotbar-bandage-1"',
  );
  assert.equal(
    await evaluate(page, 'document.querySelectorAll(".hotbar-count").length'),
    0,
    'no quantity badges, including ×1',
  );
  await screenshot(page, 'hotbar-individual-items');
  await press(page, '4', 'Digit4', 52);
  await until(
    page,
    'document.querySelectorAll("[data-hotbar-slot]")[3].getAttribute("aria-pressed") === "true"',
  );
  assert.equal(await evaluate(page, 'testScene.hotbar.selected().item'), null);
  await screenshot(page, 'hotbar-empty-selected');
  if (!(await evaluate(page, '!!document.pointerLockElement')))
    await click(page, '#game-canvas canvas');
  await click(page, '#game-canvas canvas');
  assert.equal(
    await evaluate(page, 'testScene.combat.swingMs'),
    0,
    'empty hands never swing a carried weapon',
  );
  assert.equal(
    await evaluate(
      page,
      'testScene.services.inventory.getCarriedItems().filter(i=>i.itemId==="bandage").length',
    ),
    2,
  );
  await press(page, '2', 'Digit2', 50);
  await until(
    page,
    'document.querySelectorAll("[data-hotbar-slot]")[1].getAttribute("aria-pressed") === "true"',
  );
  await click(page, '#game-canvas canvas');
  assert.equal(
    await evaluate(
      page,
      'testScene.services.inventory.getCarriedItems().filter(i=>i.itemId==="bandage").length',
    ),
    2,
    'full health keeps stock',
  );
  await evaluate(page, 'testScene.services.controller.applyDamage(30)');
  await command(
    'Input.dispatchMouseEvent',
    { type: 'mousePressed', x: 450, y: 350, button: 'left', clickCount: 1 },
    page.id,
  );
  await delay(250);
  await command(
    'Input.dispatchMouseEvent',
    { type: 'mouseReleased', x: 450, y: 350, button: 'left', clickCount: 1 },
    page.id,
  );
  await until(
    page,
    'document.querySelectorAll("[data-hotbar-slot]")[1].dataset.itemId === "" && !document.querySelectorAll("[data-hotbar-slot]")[1].querySelector(".hotbar-empty").hidden',
  );
  assert.equal(
    await evaluate(page, 'testScene.services.controller.getView().health'),
    80,
    'holding left mouse consumes only one bandage',
  );
  assert.equal(await evaluate(page, 'testScene.hotbar.selectedIndex'), 1);
  assert.equal(await evaluate(page, 'testScene.hotbar.slots()[2].instanceId'), 'hotbar-bandage-1');
  await screenshot(page, 'hotbar-bandage-used');
  await click(page, '#game-canvas canvas');
  assert.equal(
    await evaluate(
      page,
      'testScene.services.inventory.getCarriedItems().filter(i=>i.itemId==="bandage").length',
    ),
    1,
    'clicking the consumed slot cannot use a different bandage',
  );
  await press(page, '3', 'Digit3', 51);
  await click(page, '#game-canvas canvas');
  await until(page, 'document.querySelectorAll("[data-hotbar-slot]")[2].dataset.itemId === ""');
  assert.equal(await evaluate(page, 'testScene.hotbar.selected().item'), null);
  assert.equal(await evaluate(page, 'testScene.services.controller.getView().health'), 90);
  assert.equal(
    await evaluate(
      page,
      'document.querySelectorAll("[data-hotbar-slot]")[2].querySelector(".hotbar-icon").innerHTML',
    ),
    '',
  );
  await screenshot(page, 'hotbar-consumed-empty');
  await press(page, '1', 'Digit1', 49);
  await click(page, '#game-canvas canvas');
  await until(page, 'testScene.combat.attackCooldown > 0');
  await press(page, '4', 'Digit4', 52);
  await until(page, 'testScene.hotbar.selectedIndex === 3');
  await click(page, '#game-canvas canvas');
  assert.equal(await evaluate(page, 'testScene.hotbar.selected().item'), null);
  await press(page, 'Escape', 'Escape', 27);
  await until(page, 'document.querySelector("#raid-settings").open');
  await press(page, '1', 'Digit1', 49);
  assert.equal(
    await evaluate(page, 'testScene.hotbar.selectedIndex'),
    3,
    'settings block slot switching',
  );
  await press(page, 'Escape', 'Escape', 27);
  await until(page, '!document.querySelector("#raid-settings").open');
  await click(page, '[data-hotbar-slot="2"]');
  await until(
    page,
    'document.querySelectorAll("[data-hotbar-slot]")[2].getAttribute("aria-pressed") === "true"',
  );
  assert.equal(
    await evaluate(page, 'testScene.hotbar.selected().item'),
    null,
    'clicking an empty slot selects empty hands',
  );
  const layout = await evaluate(
    page,
    `(() => {
    const bar=document.querySelector('#raid-hotbar').getBoundingClientRect();
    const interaction=document.querySelector('.interaction').getBoundingClientRect();
    return {bar:bar.toJSON(),interaction:interaction.toJSON(),width:innerWidth,height:innerHeight};
  })()`,
  );
  assert(
    layout.bar.x >= 0 && layout.bar.right <= layout.width && layout.bar.bottom <= layout.height,
  );
  assert(layout.interaction.bottom <= layout.bar.top, 'interaction text stays above shortcuts');
  await screenshot(page, 'hotbar-final');
  await evaluate(
    page,
    `(() => {
    const origin = {kind:'raid-loot',obtainedInRaidId:testScene.services.controller.getView().raidId};
    for (let i=0;i<2;i++) testScene.services.inventory.addLoot({instanceId:'hotbar-bike-'+i,itemId:'yellow-bike',origin});
    testScene.services.inventory.addLoot({instanceId:'hotbar-shield',itemId:'thick-down-jacket',origin});
  })()`,
  );
  await until(
    page,
    'testScene.hotbar.slots()[1].instanceId === "hotbar-bike-0" && testScene.hotbar.slots()[2].instanceId === "hotbar-bike-1"',
  );
  await press(page, '2', 'Digit2', 50);
  await click(page, '#game-canvas canvas');
  await until(page, 'document.querySelectorAll("[data-hotbar-slot]")[1].dataset.itemId === ""');
  assert.equal(await evaluate(page, 'testScene.services.controller.getMoveSpeedMultiplier()'), 1.3);
  assert.equal(await evaluate(page, 'testScene.hotbar.slots()[2].instanceId'), 'hotbar-bike-1');
  await press(page, '3', 'Digit3', 51);
  await click(page, '#game-canvas canvas');
  assert.equal(
    await evaluate(
      page,
      'testScene.services.inventory.getCarriedItems().filter(i=>i.itemId==="yellow-bike").length',
    ),
    1,
    'active speed boost rejects repeated use without consuming the other instance',
  );
  assert.equal(await evaluate(page, 'testScene.hotbar.slots()[2].instanceId'), 'hotbar-bike-1');
  await press(page, '4', 'Digit4', 52);
  await click(page, '#game-canvas canvas');
  await until(page, 'document.querySelectorAll("[data-hotbar-slot]")[3].dataset.itemId === ""');
  await screenshot(page, 'hotbar-utilities-used');
  assert.equal(page.errors.length, 0, 'no browser exceptions during hotbar flow');
  pass(
    'Four shortcuts: keyboard/click empty-hand selection, highlight, weapon attack, one instance per slot, consumed slots empty without refilling, no badges, and modal guards',
  );
  await command('Target.disposeBrowserContext', { browserContextId: page.browserContextId });
}

async function verifyHotbarRebindingFlow() {
  for (const mobile of [false, true]) {
    const page = await newPage('bind' + (mobile ? 'mob' : 'pc'), { mobile });
    await consent(page);
    await click(page, '#start');
    await until(page, 'document.querySelector("#app").dataset.phase === "active"');
    await until(page, 'document.querySelector(".explore-loader").hidden');
    await click(page, '#tutorial-skip');
    await attachScene(page);
    await evaluate(
      page,
      `(() => {
      testScene.combat.enemies=[]; testScene.combat.updateSpawns=()=>[];
      const raidId=testScene.services.controller.getView().raidId;
      const ids=['training-bat','bandage','thick-down-jacket','electric-bike-helmet','morning-coffee','portable-medkit'];
      const items=ids.map(itemId=>({instanceId:'rebind-'+itemId,itemId,origin:{kind:'carry-in'}}));
      testScene.services.inventory.begin(raidId,items.slice(1),{primary:items[0]});
      globalThis.rebindBefore=JSON.stringify(testScene.services.inventory.getCarriedItems());
    })()`,
    );
    await click(page, '#inventory [data-item-id="morning-coffee"] [data-hotbar-assign]');
    await until(page, 'document.querySelector("#raid-hotbar").dataset.assigning === "true"');
    await screenshot(page, 'hotbar-rebind-' + (mobile ? 'touch' : 'desktop') + '-choosing');
    await click(page, '[data-hotbar-slot="1"]');
    await until(
      page,
      'document.querySelectorAll("[data-hotbar-slot]")[1].dataset.itemId === "morning-coffee"',
    );
    assert.equal(
      await evaluate(page, 'JSON.stringify(testScene.services.inventory.getCarriedItems())'),
      await evaluate(page, 'rebindBefore'),
      'binding never consumes or drops inventory',
    );
    assert.equal(await evaluate(page, 'testScene.services.controller.getView().health'), 100);
    assert.equal(await evaluate(page, 'document.querySelector("#inventory-panel").hidden'), false);
    await click(page, '#inventory [data-item-id="portable-medkit"] [data-hotbar-assign]');
    if (mobile) await click(page, '[data-hotbar-slot="2"]');
    else await press(page, '3', 'Digit3', 51);
    await until(
      page,
      'document.querySelectorAll("[data-hotbar-slot]")[2].dataset.itemId === "portable-medkit"',
    );
    await click(page, '#inventory [data-item-id="bandage"] [data-hotbar-assign]');
    await press(page, 'Escape', 'Escape', 27);
    await until(page, 'document.querySelector("#raid-hotbar").dataset.assigning === "false"');
    assert.equal(
      await evaluate(page, 'document.querySelector("#inventory-panel").hidden'),
      false,
      'Esc cancels assignment before closing bag',
    );
    assert.equal(await evaluate(page, 'testScene.hotbar.slots()[1].itemId'), 'morning-coffee');
    await screenshot(page, 'hotbar-rebind-' + (mobile ? 'touch' : 'desktop') + '-complete');
    await press(page, 'Tab', 'Tab', 9);
    await until(page, 'document.querySelector("#inventory-panel").hidden');
    if (mobile) await click(page, '[data-hotbar-slot="1"]');
    else await press(page, '2', 'Digit2', 50);
    await until(page, 'testScene.hotbar.selectedIndex === 1');
    await evaluate(page, 'testScene.services.controller.applyDamage(25)');
    if (mobile) await click(page, '[data-touch-action="SPACE"]');
    else {
      if (!(await evaluate(page, '!!document.pointerLockElement')))
        await click(page, '#game-canvas canvas');
      await click(page, '#game-canvas canvas');
    }
    await until(
      page,
      '!testScene.services.inventory.getCarriedItems().some(item=>item.itemId==="morning-coffee")',
    );
    assert.equal(await evaluate(page, 'testScene.services.controller.getView().health'), 100);
    assert.equal(await evaluate(page, 'testScene.services.inventory.getCarriedItems().length'), 5);
    // Choose between two identical items through their actual backpack instance.
    await evaluate(
      page,
      `(() => {
        const raidId = testScene.services.controller.getView().raidId;
        const result = testScene.services.inventory.addLoot({instanceId:'rebind-bandage-extra',itemId:'bandage',origin:{kind:'raid-loot',obtainedInRaidId:raidId}});
        if (!result.ok) throw new Error('duplicate seed rejected');
      })()`,
    );
    await click(page, '#inventory [data-instance-id="rebind-bandage-extra"] [data-hotbar-assign]');
    await click(page, '[data-hotbar-slot="1"]');
    await until(page, 'testScene.hotbar.slots()[1].instanceId === "rebind-bandage-extra"');
    await click(page, '#inventory [data-instance-id="rebind-bandage"] [data-hotbar-assign]');
    await click(page, '[data-hotbar-slot="3"]');
    await until(page, 'testScene.hotbar.slots()[3].instanceId === "rebind-bandage"');
    await screenshot(page, 'hotbar-duplicates-' + (mobile ? 'touch' : 'desktop'));
    await press(page, 'Tab', 'Tab', 9);
    await until(page, 'document.querySelector("#inventory-panel").hidden');
    await evaluate(page, 'testScene.services.controller.applyDamage(25)');
    if (mobile) await click(page, '[data-touch-action="SPACE"]');
    else {
      if (!(await evaluate(page, '!!document.pointerLockElement')))
        await click(page, '#game-canvas canvas');
      await click(page, '#game-canvas canvas');
    }
    await until(
      page,
      'document.querySelectorAll("[data-hotbar-slot]")[1].dataset.instanceId === ""',
    );
    assert.equal(await evaluate(page, 'testScene.hotbar.selectedIndex'), 1);
    assert.equal(await evaluate(page, 'testScene.hotbar.slots()[3].instanceId'), 'rebind-bandage');
    assert.equal(
      await evaluate(
        page,
        'testScene.services.inventory.getCarriedItems().filter(i=>i.itemId==="bandage").length',
      ),
      1,
    );
    assert.equal(await evaluate(page, 'document.querySelectorAll(".hotbar-count").length'), 0);
    await screenshot(page, 'hotbar-duplicate-used-' + (mobile ? 'touch' : 'desktop'));
    assert.equal(page.errors.length, 0);
    pass(
      (mobile ? 'Touch' : 'Desktop') +
        ' full six-slot inventory: replace shortcuts with fifth/sixth tools, cancel with Esc, assign exact duplicate instances, and empty only the used slot',
    );
    await command('Target.disposeBrowserContext', { browserContextId: page.browserContextId });
  }
}

// Use real browser pointer input: synthetic DOM events cannot verify capture or hit testing.
async function verifyInventoryDragFlow() {
  const pointOf = async (page, selector) =>
    evaluate(
      page,
      `(() => {
    const node = document.querySelector(${JSON.stringify(selector)});
    node.scrollIntoView({block:'nearest', inline:'nearest', behavior:'instant'});
    const r = node.getBoundingClientRect();
    return {x:r.x+r.width/2, y:r.y+r.height/2};
  })()`,
    );
  const drag = async (page, id, target, beforeRelease) => {
    // Dialog close restores the controller asynchronously; wait before the next gesture.
    await until(
      page,
      '!testScene.services.controller.isPaused() && !document.querySelector("dialog[open]")',
    );
    const from = await pointOf(page, '.item-slot[data-item-id="' + id + '"]');
    await command('Input.dispatchMouseEvent', { type: 'mouseMoved', ...from }, page.id);
    await command(
      'Input.dispatchMouseEvent',
      { type: 'mousePressed', ...from, button: 'left', buttons: 1, clickCount: 1 },
      page.id,
    );
    await command(
      'Input.dispatchMouseEvent',
      { type: 'mouseMoved', x: from.x + 9, y: from.y, button: 'left', buttons: 1 },
      page.id,
    );
    await until(page, '!!document.querySelector(".inventory-drag-preview")');
    const to = typeof target === 'string' ? await pointOf(page, target) : target;
    for (let step = 1; step <= 8; step++)
      await command(
        'Input.dispatchMouseEvent',
        {
          type: 'mouseMoved',
          x: from.x + ((to.x - from.x) * step) / 8,
          y: from.y + ((to.y - from.y) * step) / 8,
          button: 'left',
          buttons: 1,
        },
        page.id,
      );
    if (beforeRelease) await beforeRelease();
    await command(
      'Input.dispatchMouseEvent',
      { type: 'mouseReleased', ...to, button: 'left', buttons: 0, clickCount: 1 },
      page.id,
    );
    await until(page, '!document.querySelector(".inventory-drag-preview")');
  };
  for (const [width, height] of [
    [1280, 720],
    [1440, 900],
    [1024, 576],
  ]) {
    const page = await newPage('drag' + width);
    await consent(page);
    await click(page, '#start');
    await until(page, 'document.querySelector("#app").dataset.phase === "active"');
    await until(page, 'document.querySelector(".explore-loader").hidden');
    await click(page, '#tutorial-skip');
    await attachScene(page);
    await command(
      'Emulation.setDeviceMetricsOverride',
      { width, height, deviceScaleFactor: 1, mobile: false },
      page.id,
    );
    await evaluate(
      page,
      `(() => {
      testScene.combat.enemies=[]; testScene.combat.updateSpawns=()=>[];
      const {inventory, controller}=testScene.services;
      const raidId=controller.getView().raidId;
      const tool=(itemId,instanceId)=>({itemId,instanceId,origin:{kind:'carry-in'}});
      const items=[tool('bandage','drag-bandage-a'),tool('bandage','drag-bandage-b'),tool('morning-coffee','drag-coffee'),tool('portable-medkit','drag-medkit'),tool('roller-skates','drag-skates')];
      inventory.begin(raidId,items,{primary:tool('training-bat','drag-bat')});
      for (const [itemId,instanceId] of [['torn-notebook','drag-quest'],['school-badge','drag-badge']]) {
        const result=inventory.addLoot({itemId,instanceId,origin:{kind:'raid-loot',obtainedInRaidId:raidId}});
        if (!result.ok) throw Error('cannot seed drag loot: '+itemId);
      }
      globalThis.dragBefore=JSON.stringify(inventory.getCarriedItems());
    })()`,
    );
    await until(page, 'document.querySelector("#story-dialog").open');
    await click(page, '#story-skip');
    await click(page, '#toggle-inventory');
    await until(page, '!!document.querySelector(".item-slot[data-item-id=drag-coffee]")');
    const sameInventory = async () =>
      assert.equal(
        await evaluate(page, 'JSON.stringify(testScene.services.inventory.getCarriedItems())'),
        await evaluate(page, 'dragBefore'),
      );
    const outside = { x: width * 0.78, y: height * 0.45 };
    await drag(page, 'drag-coffee', '[data-hotbar-slot="1"]', async () => {
      assert.equal(
        await evaluate(
          page,
          'document.querySelectorAll("[data-hotbar-slot]")[1].dataset.dropTarget',
        ),
        'true',
      );
      await screenshot(page, 'inventory-drag-target-' + width);
    });
    await until(page, 'testScene.hotbar.slots()[1].instanceId === "drag-coffee"');
    await sameInventory();
    assert.equal(await evaluate(page, 'testScene.hotbar.selectedIndex'), 0);
    await drag(page, 'drag-bandage-b', '[data-hotbar-slot="3"]');
    await until(page, 'testScene.hotbar.slots()[3].instanceId === "drag-bandage-b"');
    await drag(page, 'drag-bandage-a', '[data-hotbar-slot="2"]');
    await until(page, 'testScene.hotbar.slots()[2].instanceId === "drag-bandage-a"');
    await sameInventory();
    // Staying inside the panel, invalid items on shortcuts, and Esc all cancel safely.
    await drag(page, 'drag-coffee', '#bag-grid .empty-slot');
    await drag(page, 'drag-quest', '[data-hotbar-slot="1"]');
    await drag(page, 'drag-coffee', outside, async () => {
      assert.equal(
        await evaluate(page, 'document.querySelector(".inventory-drag-preview").dataset.action'),
        'discard',
      );
      await screenshot(page, 'inventory-drag-discard-' + width);
      await press(page, 'Escape', 'Escape', 27);
    });
    await sameInventory();
    assert.equal(await evaluate(page, 'document.querySelector("#inventory-panel").hidden'), false);
    assert.equal(await evaluate(page, '!!document.pointerLockElement'), false);
    // Quest cancellation and confirmation use the same in-game dialog as clicking discard.
    await drag(page, 'drag-quest', outside);
    await until(page, 'document.querySelector("#confirm-dialog").open');
    assert.equal(await evaluate(page, 'document.activeElement.id'), 'confirm-cancel');
    await screenshot(page, 'inventory-drag-quest-confirm-' + width);
    await click(page, '#confirm-cancel');
    await sameInventory();
    await drag(page, 'drag-quest', outside);
    await until(page, 'document.querySelector("#confirm-dialog").open');
    await click(page, '#confirm-ok');
    await until(
      page,
      '!testScene.services.inventory.getCarriedItems().some(i=>i.instanceId==="drag-quest")',
    );
    assert.equal(await evaluate(page, 'testScene.ground.has("drag-quest")'), true);
    // Exact duplicate instance drops, while the other binding stays intact.
    await drag(page, 'drag-bandage-b', outside);
    await until(page, 'testScene.hotbar.slots()[3].instanceId === null');
    assert.equal(await evaluate(page, 'testScene.hotbar.slots()[2].instanceId'), 'drag-bandage-a');
    assert.equal(await evaluate(page, 'testScene.ground.has("drag-bandage-b")'), true);
    // The original click-to-discard remains available.
    await click(page, '#inventory [data-instance-id="drag-badge"] button[aria-label^="丢弃"]');
    await until(
      page,
      '!testScene.services.inventory.getCarriedItems().some(i=>i.instanceId==="drag-badge")',
    );
    assert.equal(await evaluate(page, 'testScene.ground.has("drag-badge")'), true);
    // Disappearing instances and window blur abort an in-progress gesture.
    await drag(page, 'drag-medkit', outside, async () => {
      await evaluate(page, 'testScene.services.inventory.remove("drag-medkit")');
    });
    assert.equal(await evaluate(page, 'testScene.ground.has("drag-medkit")'), false);
    await drag(page, 'drag-skates', outside, async () => {
      await evaluate(page, 'window.dispatchEvent(new Event("blur"))');
    });
    assert.equal(
      await evaluate(
        page,
        'testScene.services.inventory.getCarriedItems().some(i=>i.instanceId==="drag-skates")',
      ),
      true,
    );
    assert.equal(await evaluate(page, 'testScene.services.controller.getView().health'), 100);
    const layout = await evaluate(
      page,
      `(() => {
      const root=document.documentElement;
      const fits=selector=>{const b=document.querySelector(selector).getBoundingClientRect();return b.left>=-1&&b.top>=-1&&b.right<=innerWidth+1&&b.bottom<=innerHeight+1;};
      return {scroll:[root.scrollWidth,root.scrollHeight],client:[root.clientWidth,root.clientHeight],bag:fits('#inventory-panel'),hotbar:fits('#raid-hotbar'),ghost:!!document.querySelector('.inventory-drag-preview'),highlight:!!document.querySelector('[data-drop-target]')};
    })()`,
    );
    assert.deepEqual(layout.scroll, layout.client);
    assert(
      layout.bag && layout.hotbar && !layout.ghost && !layout.highlight,
      JSON.stringify(layout),
    );
    await screenshot(page, 'inventory-drag-complete-' + width);
    assert.equal(page.errors.length, 0);
    pass(
      'Mouse inventory drag ' +
        width +
        'x' +
        height +
        ': assign exact instances, replace/swap shortcuts, cancel invalid/internal/Esc/blur/removal gestures, quest confirmation, drag and click discard, zero page scroll',
    );
    await command('Target.disposeBrowserContext', { browserContextId: page.browserContextId });
  }
}

async function verifyHealingFlow(itemId = 'bandage') {
  const coffee = itemId === 'morning-coffee';
  const view = coffee ? 'coffeeHealing' : 'bandageHealing';
  const elapsed = coffee ? 'coffeeHealingElapsedMs' : 'bandageHealingElapsedMs';
  const label = coffee ? 'coffee' : 'healing';
  for (const mobile of [false, true]) {
    const page = await newPage(`${coffee ? 'coffee' : 'heal'}${mobile ? 'mob' : 'pc'}`, { mobile });
    await consent(page);
    await click(page, '#start');
    await until(page, 'document.querySelector("#app").dataset.phase === "active"');
    await click(page, '#tutorial-skip');
    await attachScene(page);
    await evaluate(
      page,
      `(() => {
      testScene.combat.enemies = [];
      testScene.combat.updateSpawns = () => [];
      testScene.services.inventory.addLoot({
        instanceId: 'healing-smoke-bandage', itemId: '${itemId}',
        origin: {kind: 'raid-loot', obtainedInRaidId: testScene.services.controller.getView().raidId},
      });
    })()`,
    );
    await click(page, `#inventory [data-item-id="${itemId}"] button`);
    assert.equal(await evaluate(page, `testScene.frame().${elapsed}`), undefined);
    assert.equal(await evaluate(page, `testScene.view.${view}.sprite.visible`), false);
    assert(
      await evaluate(
        page,
        `testScene.services.inventory.getCarriedItems().some(i => i.itemId === "${itemId}")`,
      ),
    );
    await evaluate(page, 'testScene.services.controller.applyDamage(20)');
    await click(page, `#inventory [data-item-id="${itemId}"] button`);
    await evaluate(
      page,
      `(() => {
      if (!document.querySelector('#inventory-panel').hidden)
        document.querySelector('#toggle-inventory').click();
    })()`,
    );
    await until(
      page,
      `testScene.view.${view}.sprite.visible && testScene.view.${view}.sprite.material.opacity > 0.2`,
    );
    const healing = await evaluate(
      page,
      `(() => {
      const sprite = testScene.view.${view}.sprite;
      const texture = sprite.material.map;
      return {health: testScene.services.controller.getView().health,
        consumed: !testScene.services.inventory.getCarriedItems().some(i => i.itemId === '${itemId}'),
        image: [texture.image.naturalWidth, texture.image.naturalHeight],
        repeat: texture.repeat.toArray(), depthWrite: sprite.material.depthWrite,
        headClearance: sprite.position.y - sprite.scale.y / 2,
        position: sprite.position.toArray(), player: {...testScene.position}};
    })()`,
    );
    assert.equal(healing.health, coffee ? 100 : 90);
    assert(healing.consumed);
    assert.deepEqual(healing.image, [1024, 1024]);
    assert.deepEqual(healing.repeat, [0.25, 0.25]);
    assert.equal(healing.depthWrite, false);
    assert(healing.headClearance > 1.44);
    assert(Math.abs(healing.position[0] - healing.player.x / 32) < 0.001);
    assert(Math.abs(healing.position[2] - healing.player.y / 32) < 0.001);
    await screenshot(page, `${label}-${mobile ? 'mobile' : 'desktop'}-active`);
    await until(page, `!testScene.view.${view}.sprite.visible`);
    assert.equal(await evaluate(page, `testScene.frame().${elapsed}`), undefined);
    await screenshot(page, `${label}-${mobile ? 'mobile' : 'desktop'}-finished`);
    pass(
      `${mobile ? 'Mobile' : 'Desktop'} ${itemId}: full-health rejection, successful use, transparent sheet, head clearance, and animation completion`,
    );
    await command('Target.disposeBrowserContext', { browserContextId: page.browserContextId });
  }
}

async function verifyReflectiveFilterFlow() {
  for (const mobile of [false, true]) {
    const label = mobile ? 'mobile' : 'desktop';
    const page = await newPage(mobile ? 'filtermob' : 'filterpc', {
      mobile,
      touchLandscape: mobile,
    });
    await consent(page);
    await click(page, '#start');
    await until(page, 'document.querySelector("#app").dataset.phase === "active"');
    await until(
      page,
      '!document.querySelector(".explore-loader") || document.querySelector(".explore-loader").hidden',
    );
    await click(page, '#tutorial-skip');
    await attachScene(page);
    await command(
      'Emulation.setDeviceMetricsOverride',
      {
        width: mobile ? 844 : 1280,
        height: mobile ? 390 : 720,
        deviceScaleFactor: 1,
        mobile,
      },
      page.id,
    );
    await evaluate(
      page,
      `(() => {
      testScene.combat.enemies=[]; testScene.combat.updateSpawns=()=>[];
      globalThis.filterClock=Date.now(); testScene.clock=()=>filterClock;
      testScene.services.controller.clock=()=>filterClock;
      for(const id of ['filter-a','filter-b']) testScene.services.inventory.addLoot({
        instanceId:id,itemId:'reflective-filter',origin:{kind:'raid-loot',obtainedInRaidId:testScene.services.controller.getView().raidId}});
    })()`,
    );
    const count = () =>
      evaluate(
        page,
        "testScene.services.inventory.getCarriedItems().filter(i=>i.itemId==='reflective-filter').length",
      );
    const use = async () => {
      await click(page, '#inventory [data-item-id="reflective-filter"] button');
      await evaluate(
        page,
        `(() => {if(!document.querySelector('#inventory-panel').hidden) document.querySelector('#toggle-inventory').click();})()`,
      );
    };
    const reveals = () =>
      evaluate(page, 'testScene.lighting.flashlightReveals({x:450,y:100},{x:100,y:100},0,[])');
    assert.equal(await evaluate(page, 'testScene.lighting.flashlightRange()'), 310);
    assert.equal(await reveals(), false);
    assert.equal(await evaluate(page, 'testScene.frame().reflectiveFilterElapsedMs'), undefined);
    assert.equal(
      await evaluate(page, 'testScene.view.reflectiveFilterEffect.sprite.visible'),
      false,
    );
    await use();
    assert.equal(await count(), 1);
    assert.equal(await evaluate(page, 'testScene.lighting.flashlightRange()'), 372);
    assert.equal(await reveals(), true);
    await evaluate(page, 'filterClock+=100');
    await until(
      page,
      'testScene.view.reflectiveFilterEffect.sprite.visible && testScene.view.reflectiveFilterEffect.sprite.material.map.offset.x===.25 && testScene.view.reflectiveFilterEffect.sprite.material.map.offset.y===.75',
    );
    await screenshot(page, `reflective-filter-${label}-appearance`);
    await evaluate(page, 'filterClock+=400');
    await until(
      page,
      'testScene.view.reflectiveFilterEffect.sprite.material.map.offset.x===.25 && testScene.view.reflectiveFilterEffect.sprite.material.map.offset.y===.5',
    );
    const image = await evaluate(
      page,
      `(() => {
      const s=testScene.view.reflectiveFilterEffect.sprite,im=s.material.map.image;
      const c=document.createElement('canvas');c.width=c.height=1024;const ctx=c.getContext('2d');ctx.drawImage(im,0,0);
      return {size:[im.naturalWidth,im.naturalHeight],corner:ctx.getImageData(0,0,1,1).data[3],
        depthTest:s.material.depthTest,depthWrite:s.material.depthWrite,headClearance:s.position.y-s.scale.y/2,
        repeat:s.material.map.repeat.toArray(),medkit:testScene.view.medkitHealing.sprite.visible,coffee:testScene.view.coffeeHealing.sprite.visible};
    })()`,
    );
    assert.deepEqual(image.size, [1024, 1024]);
    assert.deepEqual(image.repeat, [0.25, 0.25]);
    assert.equal(image.corner, 0);
    assert.equal(image.depthWrite, false);
    assert.equal(image.depthTest, true);
    assert(image.headClearance > 1.44);
    assert(!image.medkit && !image.coffee);
    await use();
    assert.equal(await count(), 1);
    assert.equal(
      await evaluate(page, 'testScene.frame().reflectiveFilterElapsedMs'),
      500,
      'rejected duplicate never restarts the use animation',
    );
    if (!mobile) await move(page, 180);
    await evaluate(page, 'testScene.view.orbitCamera(200,0)');
    await delay(300);
    assert(
      await evaluate(
        page,
        `(() => {
      const s=testScene.view.reflectiveFilterEffect.sprite,p=testScene.position;
      return Math.abs(s.position.x-p.x/32)<.001 && Math.abs(s.position.z-p.y/32)<.001;
    })()`,
      ),
      'filter follows real movement and camera orbit',
    );
    await until(page, 'document.querySelector("#notice").hidden');
    for (const [width, height] of mobile
      ? [[844, 390]]
      : [
          [1280, 720],
          [1440, 900],
          [1024, 576],
        ]) {
      await command(
        'Emulation.setDeviceMetricsOverride',
        { width, height, deviceScaleFactor: 1, mobile },
        page.id,
      );
      await delay(250);
      assert(
        await evaluate(
          page,
          'document.documentElement.scrollWidth===document.documentElement.clientWidth && document.documentElement.scrollHeight===document.documentElement.clientHeight',
        ),
      );
      assert.equal(await evaluate(page, 'document.documentElement.dataset.touch'), String(mobile));
      await screenshot(page, `reflective-filter-${label}-${width}x${height}`);
    }
    await click(page, '#open-raid-settings');
    await until(page, '!testScene.view.reflectiveFilterEffect.sprite.visible');
    await evaluate(page, 'filterClock+=10000');
    await click(page, '#resume-raid');
    await until(page, 'testScene.view.reflectiveFilterEffect.sprite.visible');
    assert.equal(await evaluate(page, 'testScene.frame().reflectiveFilterElapsedMs'), 500);
    await evaluate(page, 'filterClock+=850');
    await until(
      page,
      'testScene.view.reflectiveFilterEffect.sprite.material.map.offset.x===.25 && testScene.view.reflectiveFilterEffect.sprite.material.map.offset.y===0',
    );
    await screenshot(page, `reflective-filter-${label}-fade`);
    await evaluate(page, 'filterClock+=250');
    await until(page, '!testScene.view.reflectiveFilterEffect.sprite.visible');
    assert.equal(await evaluate(page, 'testScene.frame().reflectiveFilterElapsedMs'), undefined);
    await use();
    assert.equal(await count(), 1);
    assert.equal(await evaluate(page, 'testScene.frame().reflectiveFilterElapsedMs'), undefined);
    await evaluate(
      page,
      `(() => {
      testScene.lighting.toggle(); testScene.lighting.toggle(); filterClock+=60000;
    })()`,
    );
    assert.equal(await evaluate(page, 'testScene.lighting.flashlightRange()'), 372);
    assert.equal(await reveals(), true);
    await screenshot(page, `reflective-filter-${label}-finished`);
    // Reset only the isolated test raid through the actual controller/scene lifecycle.
    await abandon(page);
    await click(page, '#start');
    await until(page, 'document.querySelector("#app").dataset.phase === "active"');
    await until(
      page,
      '!document.querySelector(".explore-loader") || document.querySelector(".explore-loader").hidden',
    );
    await attachScene(page);
    await evaluate(
      page,
      `(() => {
      testScene.combat.enemies=[];testScene.combat.updateSpawns=()=>[];
      globalThis.filterClock=Date.now();testScene.clock=()=>filterClock;testScene.services.controller.clock=()=>filterClock;
      testScene.services.inventory.addLoot({instanceId:'filter-next',itemId:'reflective-filter',origin:{kind:'raid-loot',obtainedInRaidId:testScene.services.controller.getView().raidId}});
    })()`,
    );
    assert.equal(await evaluate(page, 'testScene.lighting.flashlightRange()'), 310);
    assert.equal(await evaluate(page, 'testScene.frame().reflectiveFilterElapsedMs'), undefined);
    await use();
    await evaluate(page, 'filterClock+=500');
    await until(page, 'testScene.view.reflectiveFilterEffect.sprite.visible');
    assert.equal(await evaluate(page, 'testScene.lighting.flashlightRange()'), 372);
    await evaluate(page, 'testScene.services.controller.applyDamage(999)');
    await until(page, '!testScene.view.reflectiveFilterEffect.sprite.visible');
    await screenshot(page, `reflective-filter-${label}-death-cleanup`);
    pass(
      `${label} reflective filter: real consumption, 310-to-372 range, rejected duplicates, transparent head-level activation, camera/body tracking, pause freeze, sixteen-frame fade, permanent raid upgrade after animation and flashlight toggling, next-raid reset, death cleanup and zero scroll`,
    );
    await command('Target.disposeBrowserContext', { browserContextId: page.browserContextId });
  }
}

async function verifyMedkitFlow() {
  for (const mobile of [false, true]) {
    const label = mobile ? 'mobile' : 'desktop';
    const page = await newPage(mobile ? 'medmob' : 'medpc', { mobile, touchLandscape: mobile });
    await consent(page);
    await click(page, '#start');
    await until(page, 'document.querySelector("#app").dataset.phase === "active"');
    await until(
      page,
      '!document.querySelector(".explore-loader") || document.querySelector(".explore-loader").hidden',
    );
    await click(page, '#tutorial-skip');
    await attachScene(page);
    await command(
      'Emulation.setDeviceMetricsOverride',
      {
        width: mobile ? 844 : 1280,
        height: mobile ? 390 : 720,
        deviceScaleFactor: 1,
        mobile,
      },
      page.id,
    );
    await evaluate(
      page,
      `(() => {
      testScene.combat.enemies=[]; testScene.combat.updateSpawns=()=>[];
      globalThis.medkitClock=Date.now(); testScene.clock=()=>medkitClock;
      testScene.services.controller.clock=()=>medkitClock;
      for(const id of ['medkit-a','medkit-b','medkit-c']) testScene.services.inventory.addLoot({
        instanceId:id,itemId:'portable-medkit',origin:{kind:'raid-loot',obtainedInRaidId:testScene.services.controller.getView().raidId}});
    })()`,
    );
    const count = () =>
      evaluate(
        page,
        "testScene.services.inventory.getCarriedItems().filter(i=>i.itemId==='portable-medkit').length",
      );
    const use = async () => {
      await click(page, '#inventory [data-item-id="portable-medkit"] button');
      await evaluate(
        page,
        `(() => {if(!document.querySelector('#inventory-panel').hidden) document.querySelector('#toggle-inventory').click();})()`,
      );
    };
    await use();
    assert.equal(await count(), 3);
    assert.equal(await evaluate(page, 'testScene.frame().medkitHealingElapsedMs'), undefined);
    assert.equal(await evaluate(page, 'testScene.view.medkitHealing.sprite.visible'), false);
    await evaluate(page, 'testScene.services.controller.applyDamage(20)');
    await use();
    assert.equal(await count(), 2);
    assert.equal(await evaluate(page, 'testScene.services.controller.getView().health'), 95);
    await evaluate(page, 'medkitClock+=100');
    await until(
      page,
      'testScene.view.medkitHealing.sprite.visible && testScene.view.medkitHealing.sprite.material.map.offset.x===.25 && testScene.view.medkitHealing.sprite.material.map.offset.y===.75',
    );
    assert.deepEqual(
      await evaluate(page, 'testScene.view.medkitHealing.sprite.material.map.offset.toArray()'),
      [0.25, 0.75],
    );
    await screenshot(page, `medkit-${label}-appearance`);
    await evaluate(page, 'medkitClock+=400');
    await until(page, 'testScene.view.medkitHealing.sprite.material.map.offset.y===.5');
    const image = await evaluate(
      page,
      `(() => {
      const s=testScene.view.medkitHealing.sprite,im=s.material.map.image;
      const c=document.createElement('canvas');c.width=c.height=1024;const ctx=c.getContext('2d');ctx.drawImage(im,0,0);
      return {size:[im.naturalWidth,im.naturalHeight],corner:ctx.getImageData(0,0,1,1).data[3],
        depthTest:s.material.depthTest,depthWrite:s.material.depthWrite,headClearance:s.position.y-s.scale.y/2,
        repeat:s.material.map.repeat.toArray(),bandage:testScene.view.bandageHealing.sprite.visible,coffee:testScene.view.coffeeHealing.sprite.visible};
    })()`,
    );
    assert.deepEqual(image.size, [1024, 1024]);
    assert.deepEqual(image.repeat, [0.25, 0.25]);
    assert.equal(image.corner, 0);
    assert.equal(image.depthWrite, false);
    assert.equal(image.depthTest, true);
    assert(image.headClearance > 1.44);
    assert(!image.bandage && !image.coffee);
    if (!mobile) await move(page, 180);
    await evaluate(page, 'testScene.view.orbitCamera(200,0)');
    await delay(300);
    assert(
      await evaluate(
        page,
        `(() => {
      const s=testScene.view.medkitHealing.sprite,p=testScene.position;
      return Math.abs(s.position.x-p.x/32)<.001 && Math.abs(s.position.z-p.y/32)<.001;
    })()`,
      ),
      'medkit follows real movement and remains above the player after orbit',
    );
    await until(page, 'document.querySelector("#notice").hidden');
    for (const [width, height] of mobile
      ? [[844, 390]]
      : [
          [1280, 720],
          [1440, 900],
          [1024, 576],
        ]) {
      await command(
        'Emulation.setDeviceMetricsOverride',
        { width, height, deviceScaleFactor: 1, mobile },
        page.id,
      );
      await delay(250);
      assert(
        await evaluate(
          page,
          'document.documentElement.scrollWidth===document.documentElement.clientWidth && document.documentElement.scrollHeight===document.documentElement.clientHeight',
        ),
      );
      assert.equal(await evaluate(page, 'document.documentElement.dataset.touch'), String(mobile));
      await screenshot(page, `medkit-${label}-${width}x${height}`);
    }
    await click(page, '#open-raid-settings');
    await until(page, '!testScene.view.medkitHealing.sprite.visible');
    await evaluate(page, 'medkitClock+=10000');
    await click(page, '#resume-raid');
    await until(page, 'testScene.view.medkitHealing.sprite.visible');
    assert.equal(await evaluate(page, 'testScene.frame().medkitHealingElapsedMs'), 500);
    await use();
    assert.equal(await count(), 1);
    assert.equal(await evaluate(page, 'testScene.services.controller.getView().health'), 100);
    assert.equal(await evaluate(page, 'testScene.frame().medkitHealingElapsedMs'), 0);
    await evaluate(page, 'medkitClock+=400');
    await use();
    assert.equal(await count(), 1, 'full health rejection leaves the remaining medkit untouched');
    assert.equal(
      await evaluate(page, 'testScene.frame().medkitHealingElapsedMs'),
      400,
      'rejected use does not restart the current animation',
    );
    await evaluate(page, 'medkitClock+=950');
    await until(page, 'testScene.view.medkitHealing.sprite.material.map.offset.y===0');
    await screenshot(page, `medkit-${label}-particles`);
    await evaluate(page, 'medkitClock+=250');
    await until(page, '!testScene.view.medkitHealing.sprite.visible');
    assert.equal(await evaluate(page, 'testScene.frame().medkitHealingElapsedMs'), undefined);
    await screenshot(page, `medkit-${label}-finished`);
    await evaluate(page, 'testScene.services.controller.applyDamage(30)');
    await use();
    await evaluate(page, 'medkitClock+=500');
    await until(page, 'testScene.view.medkitHealing.sprite.visible');
    assert.equal(await count(), 0);
    assert.equal(await evaluate(page, 'testScene.services.controller.getView().health'), 85);
    await evaluate(page, 'testScene.services.controller.applyDamage(999)');
    await until(page, '!testScene.view.medkitHealing.sprite.visible');
    await screenshot(page, `medkit-${label}-death-cleanup`);
    pass(
      `${label} medkit: full-health rejection, real consumption and fifteen-point healing, head clearance, transparent frame sheet, body/camera tracking, pause freeze, repeat/capped healing, no rejected restart, sixteen-frame completion, reuse, death cleanup and zero scroll`,
    );
    await command('Target.disposeBrowserContext', { browserContextId: page.browserContextId });
  }
}

async function verifyHelmetFlow() {
  for (const mobile of [false, true]) {
    const label = mobile ? 'mobile' : 'desktop';
    const page = await newPage(mobile ? 'helmmob' : 'helmpc', { mobile, touchLandscape: mobile });
    await consent(page);
    await click(page, '#start');
    await until(page, 'document.querySelector("#app").dataset.phase === "active"');
    await until(
      page,
      '!document.querySelector(".explore-loader") || document.querySelector(".explore-loader").hidden',
    );
    await click(page, '#tutorial-skip');
    await attachScene(page);
    await command(
      'Emulation.setDeviceMetricsOverride',
      {
        width: mobile ? 844 : 1280,
        height: mobile ? 390 : 720,
        deviceScaleFactor: 1,
        mobile,
      },
      page.id,
    );
    await evaluate(
      page,
      `(() => {
      testScene.combat.enemies=[]; testScene.combat.updateSpawns=()=>[];
      globalThis.helmetClock=Date.now(); testScene.clock=()=>helmetClock;
      testScene.services.controller.clock=()=>helmetClock;
      for(const id of ['helmet-a','helmet-b','helmet-c','helmet-d']) testScene.services.inventory.addLoot({
        instanceId:id,itemId:'electric-bike-helmet',origin:{kind:'raid-loot',obtainedInRaidId:testScene.services.controller.getView().raidId}});
      testScene.services.inventory.addLoot({instanceId:'helmet-jacket',itemId:'thick-down-jacket',
        origin:{kind:'raid-loot',obtainedInRaidId:testScene.services.controller.getView().raidId}});
    })()`,
    );
    const count = () =>
      evaluate(
        page,
        "testScene.services.inventory.getCarriedItems().filter(i=>i.itemId==='electric-bike-helmet').length",
      );
    const use = async () => {
      await click(page, '#inventory [data-item-id="electric-bike-helmet"] button');
      await evaluate(
        page,
        `(() => {if(!document.querySelector('#inventory-panel').hidden) document.querySelector('#toggle-inventory').click();})()`,
      );
    };
    assert.equal(await evaluate(page, 'testScene.view.helmetShieldEffect.sprite.visible'), false);
    await use();
    assert.equal(await count(), 3);
    await evaluate(page, 'helmetClock+=100');
    await until(page, 'testScene.view.helmetShieldEffect.sprite.visible');
    assert.deepEqual(
      await evaluate(
        page,
        'testScene.view.helmetShieldEffect.sprite.material.map.offset.toArray()',
      ),
      [0.25, 0.75],
    );
    await screenshot(page, `helmet-${label}-appearance`);
    await evaluate(page, 'helmetClock+=600');
    await until(page, 'testScene.view.helmetShieldEffect.sprite.material.map.offset.y===.5');
    const image = await evaluate(
      page,
      `(() => {
      const s=testScene.view.helmetShieldEffect.sprite,im=s.material.map.image;
      const c=document.createElement('canvas');c.width=c.height=1024;const ctx=c.getContext('2d');ctx.drawImage(im,0,0);
      return {size:[im.naturalWidth,im.naturalHeight],center:ctx.getImageData(128,384,1,1).data[3],
        corner:ctx.getImageData(0,0,1,1).data[3],depthTest:s.material.depthTest,depthWrite:s.material.depthWrite};
    })()`,
    );
    assert.deepEqual(image, {
      size: [1024, 1024],
      center: 0,
      corner: 0,
      depthTest: true,
      depthWrite: false,
    });
    if (!mobile) await move(page, 180);
    await evaluate(page, 'testScene.view.orbitCamera(240,0)');
    await delay(300);
    assert(
      await evaluate(
        page,
        `(() => {
      const s=testScene.view.helmetShieldEffect.sprite,p=testScene.position,c=testScene.view.followCamera.matrixWorld.elements;
      return Math.abs(s.position.x-p.x/32-c[4]*1.1-c[8]*.025)<.001 && Math.abs(s.position.z-p.y/32-c[6]*1.1-c[10]*.025)<.001;
    })()`,
      ),
      'helmet shield follows the body and camera',
    );
    for (const [width, height] of mobile
      ? [[844, 390]]
      : [
          [1280, 720],
          [1440, 900],
          [1024, 576],
        ]) {
      await command(
        'Emulation.setDeviceMetricsOverride',
        { width, height, deviceScaleFactor: 1, mobile },
        page.id,
      );
      await delay(250);
      assert(
        await evaluate(
          page,
          'document.documentElement.scrollWidth===document.documentElement.clientWidth && document.documentElement.scrollHeight===document.documentElement.clientHeight',
        ),
      );
      assert.equal(await evaluate(page, 'document.documentElement.dataset.touch'), String(mobile));
      await screenshot(page, `helmet-${label}-${width}x${height}`);
    }
    await click(page, '#open-raid-settings');
    await until(page, '!testScene.view.helmetShieldEffect.sprite.visible');
    await evaluate(page, 'helmetClock+=10000');
    await click(page, '#resume-raid');
    await until(page, 'testScene.view.helmetShieldEffect.sprite.visible');
    assert.equal(
      await evaluate(
        page,
        'testScene.frame().utilityEffects.find(e=>e.itemId==="electric-bike-helmet").elapsedMs',
      ),
      300,
    );
    await use();
    assert.equal(
      await count(),
      2,
      'successful repeat use still consumes and renews the existing shield',
    );
    await evaluate(page, 'helmetClock+=500');
    await until(
      page,
      'testScene.frame().utilityEffects.find(e=>e.itemId==="electric-bike-helmet").phase==="loop"',
    );
    await evaluate(page, 'testScene.services.controller.applyDamage(5)');
    assert.equal(
      await evaluate(
        page,
        'testScene.frame().utilityEffects.find(e=>e.itemId==="electric-bike-helmet").phase',
      ),
      'loop',
    );
    await evaluate(page, 'testScene.services.controller.applyDamage(10)');
    assert.equal(await evaluate(page, 'testScene.services.controller.getView().health'), 100);
    await until(page, 'testScene.view.helmetShieldEffect.sprite.material.map.offset.y===0');
    await screenshot(page, `helmet-${label}-depleted`);
    await evaluate(page, 'helmetClock+=400');
    await until(page, '!testScene.view.helmetShieldEffect.sprite.visible');
    await click(page, '#inventory [data-item-id="thick-down-jacket"] button');
    await evaluate(page, 'helmetClock+=500');
    await use();
    await evaluate(page, 'helmetClock+=500');
    await until(
      page,
      'testScene.view.helmetShieldEffect.sprite.visible && !testScene.view.utilityEffects.shield.visible',
    );
    await screenshot(page, `helmet-${label}-replaced-jacket`);
    await evaluate(page, 'helmetClock+=4500');
    await until(page, 'testScene.view.helmetShieldEffect.sprite.material.map.offset.y===0');
    await evaluate(page, 'helmetClock+=100');
    await screenshot(page, `helmet-${label}-expiry`);
    await evaluate(page, 'helmetClock+=300');
    await until(page, '!testScene.view.helmetShieldEffect.sprite.visible');
    await use();
    await evaluate(page, 'helmetClock+=500');
    await until(page, 'testScene.view.helmetShieldEffect.sprite.visible');
    assert.equal(await count(), 0);
    await evaluate(page, 'testScene.services.controller.applyDamage(999)');
    await until(page, '!testScene.view.helmetShieldEffect.sprite.visible');
    await screenshot(page, `helmet-${label}-death-cleanup`);
    pass(
      `${label} helmet: real inventory consumption, repeat renewal, transparent shell, camera/body tracking, pause clock, exact depletion without health damage, jacket replacement, five-second expiry, death cleanup and zero scroll`,
    );
    await command('Target.disposeBrowserContext', { browserContextId: page.browserContextId });
  }
}

async function verifySilentCloakFlow() {
  for (const mobile of [false, true]) {
    const label = mobile ? 'mobile' : 'desktop';
    const page = await newPage(mobile ? 'cloakmob' : 'cloakpc', { mobile });
    await consent(page);
    await click(page, '#start');
    await until(page, 'document.querySelector("#app").dataset.phase === "active"');
    await until(
      page,
      '!document.querySelector(".explore-loader") || document.querySelector(".explore-loader").hidden',
    );
    await click(page, '#tutorial-skip');
    await attachScene(page);
    await evaluate(
      page,
      `(() => {
      testScene.combat.enemies=[]; testScene.combat.updateSpawns=()=>[];
      globalThis.cloakClock=Date.now(); testScene.clock=()=>cloakClock;
      for (const id of ['cloak-a','cloak-b']) testScene.services.inventory.addLoot({
        instanceId:id,itemId:'silent-cloak',origin:{kind:'raid-loot',obtainedInRaidId:testScene.services.controller.getView().raidId}});
    })()`,
    );
    assert.equal(await evaluate(page, 'testScene.view.silentCloakEffect.sprite.visible'), false);
    await click(page, '#inventory [data-item-id="silent-cloak"] button');
    await evaluate(page, 'cloakClock+=100');
    await until(page, 'testScene.view.silentCloakEffect.sprite.visible');
    assert.equal(
      await evaluate(
        page,
        "testScene.services.inventory.getCarriedItems().filter(i=>i.itemId==='silent-cloak').length",
      ),
      1,
    );
    await screenshot(page, `silent-cloak-${label}-appearance`);
    await click(page, '#inventory [data-item-id="silent-cloak"] button');
    assert.equal(
      await evaluate(
        page,
        "testScene.services.inventory.getCarriedItems().filter(i=>i.itemId==='silent-cloak').length",
      ),
      1,
    );
    assert.equal(await evaluate(page, 'testScene.frame().silentCloakEffect.elapsedMs'), 100);
    await evaluate(
      page,
      `(() => {
      if(!document.querySelector('#inventory-panel').hidden) document.querySelector('#toggle-inventory').click();
      cloakClock+=600;
    })()`,
    );
    await until(page, 'testScene.frame().silentCloakEffect.elapsedMs===700');
    await delay(150);
    const texture = await evaluate(
      page,
      `(() => {
      const sprite=testScene.view.silentCloakEffect.sprite, image=sprite.material.map.image;
      const c=document.createElement('canvas');c.width=c.height=1024;const ctx=c.getContext('2d');ctx.drawImage(image,0,0);
      return {size:[image.naturalWidth,image.naturalHeight],center:ctx.getImageData(128,384,1,1).data[3],
        offset:sprite.material.map.offset.toArray(),depthTest:sprite.material.depthTest,depthWrite:sprite.material.depthWrite};
    })()`,
    );
    assert.deepEqual(texture.size, [1024, 1024]);
    assert.equal(texture.center, 0);
    assert.equal(texture.depthWrite, false);
    assert.equal(texture.depthTest, true);
    assert.deepEqual(texture.offset, [0.75, 0.5]);
    if (!mobile) await move(page, 120);
    await evaluate(page, 'testScene.view.orbitCamera(240,0)');
    await delay(350);
    await until(page, 'document.querySelector("#notice").hidden');
    assert(
      await evaluate(
        page,
        `(() => {
      const s=testScene.view.silentCloakEffect.sprite,p=testScene.position,c=testScene.view.followCamera.matrixWorld.elements;
      return Math.abs(s.position.x-p.x/32-c[4]*.75-c[8]*.025)<.001 &&
        Math.abs(s.position.z-p.y/32-c[6]*.75-c[10]*.025)<.001;
    })()`,
      ),
      'smoke follows the player body through movement and camera orbit',
    );
    const sizes = mobile
      ? [
          [390, 844],
          [844, 390],
        ]
      : [
          [1280, 720],
          [1440, 900],
          [1024, 576],
        ];
    for (const [width, height] of sizes) {
      await command(
        'Emulation.setDeviceMetricsOverride',
        { width, height, deviceScaleFactor: 1, mobile },
        page.id,
      );
      await delay(250);
      assert(
        await evaluate(
          page,
          'document.documentElement.scrollWidth===document.documentElement.clientWidth && document.documentElement.scrollHeight===document.documentElement.clientHeight',
        ),
      );
      await screenshot(page, `silent-cloak-${label}-${width}x${height}`);
    }
    await click(page, '#open-raid-settings');
    await until(page, '!testScene.view.silentCloakEffect.sprite.visible');
    await click(page, '#resume-raid');
    await until(page, 'testScene.view.silentCloakEffect.sprite.visible');
    await evaluate(page, 'cloakClock+=7300');
    await until(page, 'testScene.view.silentCloakEffect.sprite.material.map.offset.y===0');
    await screenshot(page, `silent-cloak-${label}-dissolve`);
    await evaluate(page, 'cloakClock+=400');
    await until(
      page,
      '!testScene.frame().silentCloakEffect && !testScene.view.silentCloakEffect.sprite.visible',
    );
    await screenshot(page, `silent-cloak-${label}-finished`);
    await click(page, '#inventory [data-item-id="silent-cloak"] button');
    await evaluate(page, 'cloakClock+=100');
    await until(page, 'testScene.view.silentCloakEffect.sprite.visible');
    await evaluate(page, 'testScene.services.controller.applyDamage(999)');
    await until(page, '!testScene.view.silentCloakEffect.sprite.visible');
    pass(
      `${label} silent cloak: real consumption, rejected repeat, appearance/loop/dissolve, transparent center, body/camera tracking, pause, expiry, reuse, death and zero scroll`,
    );
    await command('Target.disposeBrowserContext', { browserContextId: page.browserContextId });
  }
}

async function verifyBroomEffectFlow() {
  for (const mobile of [false, true]) {
    const page = await newPage(mobile ? 'broommob' : 'broompc', { mobile });
    await consent(page);
    await click(page, '#start');
    await until(page, 'document.querySelector("#app").dataset.phase === "active"');
    await until(
      page,
      '!document.querySelector(".explore-loader") || document.querySelector(".explore-loader").hidden',
    );
    await click(page, '#tutorial-skip');
    await attachScene(page);
    if (!mobile)
      await command(
        'Emulation.setDeviceMetricsOverride',
        { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false },
        page.id,
      );
    await evaluate(
      page,
      `(() => {
      const combat = testScene.combat;
      const map = combat.map();
      const source = combat.enemies.find(e => e.kind === 'patrol' && e.species !== 'cat');
      if (!source) throw Error('No patrol target');
      globalThis.broomTarget = structuredClone(source);
      combat.enemies = [];
      combat.updateSpawns = () => [];
      // Keep real attack collision/damage/cooldowns, hold enemy movement for stable screenshots.
      combat.update = (dt) => { combat.tick(Math.min(100,dt)); return {
        damage:0,calmed:[],slowHit:false,tinnitusHit:false,soundWaveHit:false,amplifierWindups:[]}; };
      const origin = testScene.position;
      const clear = p => !map.obstacles.some(r => p.x+120>r.x && p.x-120<r.x+r.width && p.y+120>r.y && p.y-120<r.y+r.height);
      let found;
      for(let dy=-160;dy<=160&&!found;dy+=40) for(let dx=-160;dx<=160&&!found;dx+=40) {
        const p={x:origin.x+dx,y:origin.y+dy};
        if(p.x>100&&p.y>100&&p.x<map.width-100&&p.y<map.height-100&&clear(p))found=p;
      }
      if(!found)throw Error('No clear broom test area');
      testScene.position=found; testScene.aim=-Math.PI/2; testScene.view.resetCamera();
      testScene.services.inventory.addLoot({instanceId:'broom-vfx',itemId:'long-broom',
        origin:{kind:'raid-loot',obtainedInRaidId:testScene.services.controller.getView().raidId}});
      testScene.syncHotbar(); testScene.assignQuickSlot(0,'broom-vfx');testScene.selectQuickSlot(0);
      globalThis.broomClock=Date.now(); testScene.clock=()=>broomClock;
      globalThis.broomInput={move:{x:0,y:0},aim:-Math.PI/2,interact:false,attack:false,hug:false,flashlight:false,refill:false,flare:false};
      globalThis.broomStrike=(aim=-Math.PI/2)=>{
        combat.attackCooldown=0; testScene.hitStopMs=0; broomClock+=700;
        testScene.tick(0,{...broomInput,aim,attack:true});broomClock+=105;
      };
    })()`,
    );

    await until(
      page,
      'document.querySelectorAll("[data-hotbar-slot]")[0].dataset.instanceId === "broom-vfx"',
    );
    await until(page, 'document.querySelector("#notice").hidden');
    await evaluate(page, 'broomStrike(-Math.PI/2)');
    await until(
      page,
      'testScene.view.broomEffect.sweep.visible && testScene.view.broomEffect.dust.some(p=>p.visible)',
    );
    assert.equal(await evaluate(page, 'testScene.frame().rulerEffect'), undefined);
    await screenshot(page, 'broom-' + (mobile ? 'mobile' : 'desktop') + '-miss');
    const atlas = await evaluate(
      page,
      `(() => {
      const v=testScene.view.broomEffect;const image=v.sweep.material.map.image;
      const c=document.createElement('canvas');c.width=image.width;c.height=image.height;
      const ctx=c.getContext('2d');ctx.drawImage(image,0,0);
      const p=ctx.getImageData(0,0,c.width,c.height).data;
      let transparent=0;for(let i=3;i<p.length;i+=4)if(p[i]===0)transparent++;
      const last=ctx.getImageData(768,256,256,256).data;
      return {size:[image.width,image.height],transparent:transparent/(c.width*c.height),lastEmpty:!last.some((a,i)=>i%4===3&&a>0),src:image.src,depthWrite:v.sweep.material.depthWrite,dustCount:v.dust.length};
    })()`,
    );
    assert.deepEqual(atlas.size, [1024, 512]);
    assert(atlas.transparent > 0.85);
    assert(atlas.lastEmpty);
    assert(atlas.src.includes('broom-sweep.png'));
    assert.equal(atlas.depthWrite, false);
    assert.equal(atlas.dustCount, 10);
    await evaluate(
      page,
      `(() => {
      broomTarget.position={x:testScene.position.x,y:testScene.position.y-70};broomTarget.health=70;broomTarget.state='patrol';
      testScene.combat.enemies=[broomTarget];broomStrike(-Math.PI/2);
    })()`,
    );
    await until(page, 'broomTarget.health===55 && testScene.view.broomEffect.sweep.visible');
    const locked = await evaluate(page, 'structuredClone(testScene.frame().broomEffect)');
    await evaluate(page, 'testScene.tick(0,{...broomInput,aim:Math.PI,attack:true})');
    assert.deepEqual(
      await evaluate(page, 'structuredClone(testScene.frame().broomEffect)'),
      locked,
    );
    await screenshot(page, 'broom-' + (mobile ? 'mobile' : 'desktop') + '-hit');
    const sizes = mobile
      ? [[390, 844]]
      : [
          [1280, 720],
          [1440, 900],
          [1024, 576],
        ];
    for (const [width, height] of sizes) {
      await command(
        'Emulation.setDeviceMetricsOverride',
        { width, height, deviceScaleFactor: 1, mobile },
        page.id,
      );
      await delay(250);
      assert(
        await evaluate(
          page,
          'document.documentElement.scrollWidth===document.documentElement.clientWidth && document.documentElement.scrollHeight===document.documentElement.clientHeight',
        ),
      );
      await screenshot(
        page,
        'broom-' + (mobile ? 'mobile' : 'desktop') + '-' + width + 'x' + height,
      );
    }
    for (const aim of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      await evaluate(page, 'testScene.combat.enemies=[];broomStrike(' + aim + ')');
      await until(
        page,
        `(() => {const s=testScene.view.broomEffect.sweep,o=testScene.frame().broomEffect.origin;return s.visible&&Math.abs(s.position.x-o.x/32-Math.cos(${aim})*42/32)<.001&&Math.abs(s.position.z-o.y/32-Math.sin(${aim})*42/32)<.001;})()`,
      );
      const p = await evaluate(page, 'testScene.view.broomEffect.sweep.position.toArray()');
      const origin = await evaluate(page, 'testScene.frame().broomEffect.origin');
      assert(Math.abs(p[0] - origin.x / 32 - (Math.cos(aim) * 42) / 32) < 0.001);
      assert(Math.abs(p[2] - origin.y / 32 - (Math.sin(aim) * 42) / 32) < 0.001);
      assert(Math.abs(p[1] - 0.24) < 0.001);
    }
    await evaluate(page, 'broomClock+=160');
    await until(
      page,
      '!testScene.view.broomEffect.sweep.visible && testScene.view.broomEffect.dust.some(p=>p.visible)',
    );
    await screenshot(page, 'broom-' + (mobile ? 'mobile' : 'desktop') + '-dust');
    await evaluate(page, 'broomClock+=200');
    await until(
      page,
      '!testScene.view.broomEffect.sweep.visible && !testScene.view.broomEffect.dust.some(p=>p.visible)',
    );
    await evaluate(page, 'testScene.combat.attackCooldown=0;testScene.hitStopMs=0');
    if (mobile) await touchDrag(page, '[data-touch-action="SPACE"]', 0, 0);
    else await press(page, ' ', 'Space', 32);
    await until(page, 'testScene.view.broomEffect.sweep.visible');
    await evaluate(page, 'broomClock+=105');
    await screenshot(page, 'broom-' + (mobile ? 'mobile' : 'desktop') + '-input');
    await click(page, '#open-raid-settings');
    await until(
      page,
      '!testScene.view.broomEffect.sweep.visible && !testScene.view.broomEffect.dust.some(p=>p.visible)',
    );
    await evaluate(page, 'broomClock+=400');
    await click(page, '#resume-raid');
    await until(
      page,
      '!testScene.view.broomEffect.sweep.visible && !testScene.view.broomEffect.dust.some(p=>p.visible)',
    );
    pass(
      (mobile ? 'Mobile' : 'Desktop') +
        ' broom: transparent eight-frame sweep, delayed ground dust, real damage/miss, locked direction, four directions, expiry, pause, input and zero scroll',
    );
    await command('Target.disposeBrowserContext', { browserContextId: page.browserContextId });
  }
}

async function verifyRulerEffectFlow() {
  for (const mobile of [false, true]) {
    const page = await newPage(mobile ? 'rulermob' : 'rulerpc', { mobile });
    await consent(page);
    await click(page, '#start');
    await until(page, 'document.querySelector("#app").dataset.phase === "active"');
    await until(
      page,
      '!document.querySelector(".explore-loader") || document.querySelector(".explore-loader").hidden',
    );
    await click(page, '#tutorial-skip');
    await attachScene(page);
    if (!mobile)
      await command(
        'Emulation.setDeviceMetricsOverride',
        { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false },
        page.id,
      );
    await evaluate(
      page,
      `(() => {
      const combat = testScene.combat;
      const map = combat.map();
      const source = combat.enemies.find(e => e.kind === 'patrol' && e.species !== 'cat');
      if (!source) throw Error('No patrol target');
      globalThis.rulerTarget = structuredClone(source);
      combat.enemies = [];
      combat.updateSpawns = () => [];
      // Keep real attack collision/damage/cooldowns, hold enemy movement for stable screenshots.
      combat.update = (dt) => { combat.tick(Math.min(100,dt)); return {
        damage:0,calmed:[],slowHit:false,tinnitusHit:false,soundWaveHit:false,amplifierWindups:[]}; };
      const origin = testScene.position;
      const clear = p => !map.obstacles.some(r => p.x+65>r.x && p.x-65<r.x+r.width && p.y+65>r.y && p.y-65<r.y+r.height);
      let found;
      for(let dy=-160;dy<=160&&!found;dy+=40) for(let dx=-160;dx<=160&&!found;dx+=40) {
        const p={x:origin.x+dx,y:origin.y+dy};
        if(p.x>100&&p.y>100&&p.x<map.width-100&&p.y<map.height-100&&clear(p))found=p;
      }
      if(!found)throw Error('No clear ruler test area');
      testScene.position=found; testScene.aim=-Math.PI/2; testScene.view.resetCamera();
      testScene.services.inventory.addLoot({instanceId:'ruler-vfx',itemId:'folding-ruler',
        origin:{kind:'raid-loot',obtainedInRaidId:testScene.services.controller.getView().raidId}});
      testScene.syncHotbar(); testScene.assignQuickSlot(0,'ruler-vfx');testScene.selectQuickSlot(0);
      globalThis.rulerClock=Date.now(); testScene.clock=()=>rulerClock;
      globalThis.rulerInput={move:{x:0,y:0},aim:-Math.PI/2,interact:false,attack:false,hug:false,flashlight:false,refill:false,flare:false};
      globalThis.rulerStrike=(aim=-Math.PI/2)=>{
        combat.attackCooldown=0; testScene.hitStopMs=0; rulerClock+=400;
        testScene.tick(0,{...rulerInput,aim,attack:true});rulerClock+=60;
      };
    })()`,
    );
    await until(
      page,
      'document.querySelectorAll("[data-hotbar-slot]")[0].dataset.instanceId === "ruler-vfx"',
    );
    await until(page, 'document.querySelector("#notice").hidden');
    await evaluate(page, 'rulerStrike(0)');
    await until(page, 'testScene.view.rulerEffect.slash.visible');
    assert.equal(
      await evaluate(page, 'testScene.view.rulerEffect.sparks.some(s=>s.visible)'),
      false,
    );
    const atlas = await evaluate(
      page,
      `(() => {
      const effect=testScene.view.rulerEffect;const image=effect.slash.material.map.image;
      const c=document.createElement('canvas');c.width=image.width;c.height=image.height;
      const ctx=c.getContext('2d');ctx.drawImage(image,0,0);
      const pixels=ctx.getImageData(0,0,c.width,c.height).data;
      let transparent=0;for(let i=3;i<pixels.length;i+=4)if(pixels[i]===0)transparent++;
      return {size:[image.width,image.height],transparent:transparent/(c.width*c.height),depthWrite:effect.slash.material.depthWrite,src:image.src};
    })()`,
    );
    assert.deepEqual(atlas.size, [1024, 512]);
    assert(atlas.transparent > 0.85);
    assert.equal(atlas.depthWrite, false);
    assert(atlas.src.includes('ruler-slash.png'));
    if (!mobile)
      assert(
        await evaluate(
          page,
          'document.documentElement.scrollWidth === document.documentElement.clientWidth && document.documentElement.scrollHeight === document.documentElement.clientHeight',
        ),
      );
    await screenshot(page, `ruler-${mobile ? 'mobile' : 'desktop'}-miss`);
    await evaluate(
      page,
      `(() => {
      rulerTarget.position={x:testScene.position.x+40,y:testScene.position.y};
      rulerTarget.health=70;rulerTarget.state='patrol';testScene.combat.enemies=[rulerTarget];
      rulerStrike(0);
    })()`,
    );
    await until(page, 'testScene.view.rulerEffect.sparks.some(s=>s.visible)');
    assert.equal(await evaluate(page, 'rulerTarget.health'), 50);
    assert.equal(await evaluate(page, 'testScene.frame().rulerEffect.hits.length'), 1);
    const locked = await evaluate(page, 'structuredClone(testScene.frame().rulerEffect)');
    await evaluate(page, 'testScene.tick(0,{...rulerInput,aim:Math.PI,attack:true})');
    assert.deepEqual(
      await evaluate(page, 'structuredClone(testScene.frame().rulerEffect)'),
      locked,
    );
    await screenshot(page, `ruler-${mobile ? 'mobile' : 'desktop'}-hit`);
    if (!mobile)
      for (const [width, height] of [
        [1440, 900],
        [1024, 576],
      ]) {
        await command(
          'Emulation.setDeviceMetricsOverride',
          { width, height, deviceScaleFactor: 1, mobile: false },
          page.id,
        );
        await delay(250);
        assert(
          await evaluate(
            page,
            'document.documentElement.scrollWidth === document.documentElement.clientWidth && document.documentElement.scrollHeight === document.documentElement.clientHeight',
          ),
        );
        await screenshot(page, `ruler-desktop-${width}x${height}`);
      }
    for (const aim of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      await evaluate(page, `(() => {testScene.combat.enemies=[];rulerStrike(${aim});})()`);
      await until(
        page,
        `(() => {
        const s=testScene.view.rulerEffect.slash;const o=testScene.position;
        const camera=testScene.view.overview?testScene.view.camera:testScene.view.followCamera;
        const up=camera.matrixWorld.elements;
        return s.visible && Math.abs(s.position.x-o.x/32-up[4]*1.8)<.001 &&
          Math.abs(s.position.y-.03-up[5]*1.8)<.001 &&
          Math.abs(s.position.z-o.y/32-up[6]*1.8)<.001;
      })()`,
      );
      const p = await evaluate(page, 'testScene.view.rulerEffect.slash.position.toArray()');
      const origin = await evaluate(page, 'testScene.position');
      const up = await evaluate(
        page,
        `(() => {
        const c=testScene.view.overview?testScene.view.camera:testScene.view.followCamera;
        return c.matrixWorld.elements.slice(4,7);
      })()`,
      );
      assert(Math.abs(p[0] - origin.x / 32 - up[0] * 1.8) < 0.001);
      assert(Math.abs(p[1] - 0.03 - up[1] * 1.8) < 0.001);
      assert(Math.abs(p[2] - origin.y / 32 - up[2] * 1.8) < 0.001);
      assert.equal(
        await evaluate(page, 'testScene.view.rulerEffect.slash.material.depthTest'),
        false,
      );
    }
    await evaluate(page, 'rulerClock+=200');
    await until(
      page,
      '!testScene.view.rulerEffect.slash.visible && !testScene.view.rulerEffect.sparks.some(s=>s.visible)',
    );
    // Real player input must also produce the effect, on keyboard and touch respectively.
    await evaluate(page, 'testScene.combat.attackCooldown=0;testScene.hitStopMs=0');
    if (mobile) await touchDrag(page, '[data-touch-action="SPACE"]', 0, 0);
    else await press(page, ' ', 'Space', 32);
    await until(page, 'testScene.view.rulerEffect.slash.visible');
    await evaluate(page, 'rulerClock+=60');
    await screenshot(page, `ruler-${mobile ? 'mobile' : 'desktop'}-input`);
    await click(page, '#open-raid-settings');
    await until(page, '!testScene.view.rulerEffect.slash.visible');
    await evaluate(page, 'rulerClock+=200');
    await click(page, '#resume-raid');
    await until(page, '!testScene.view.rulerEffect.slash.visible');
    await screenshot(page, `ruler-${mobile ? 'mobile' : 'desktop'}-finished`);
    pass(
      `${mobile ? 'Mobile' : 'Desktop'} ruler: transparent eight-frame sheets, real damage/miss, locked aim, four directions, expiry, pause, and player attack input`,
    );
    await command('Target.disposeBrowserContext', { browserContextId: page.browserContextId });
  }
}

async function verifyQuickNoteFlow() {
  for (const mobile of [false, true]) {
    const page = await newPage(mobile ? 'notemob' : 'notepc', { mobile });
    await consent(page);
    await click(page, '#start');
    await until(page, 'document.querySelector("#app").dataset.phase === "active"');
    await until(
      page,
      '!document.querySelector(".explore-loader") || document.querySelector(".explore-loader").hidden',
    );
    await click(page, '#tutorial-skip');
    await attachScene(page);
    if (!mobile)
      await command(
        'Emulation.setDeviceMetricsOverride',
        { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false },
        page.id,
      );
    const points = await evaluate(
      page,
      `(() => {
      testScene.combat.enemies=[];testScene.combat.updateSpawns=()=>[];
      for(const id of ['note-a','note-b'])testScene.services.inventory.addLoot({instanceId:id,itemId:'quick-note-card',origin:{kind:'raid-loot',obtainedInRaidId:testScene.services.controller.getView().raidId}});
      return testScene.searchPoints.filter(p=>p.tier==='normal').slice(0,3);
    })()`,
    );
    assert.equal(await evaluate(page, 'testScene.view.quickNoteEffect.ready.visible'), false);
    await click(page, '#inventory [data-item-id="quick-note-card"] button');
    await evaluate(
      page,
      `(() => {if(!document.querySelector('#inventory-panel').hidden)document.querySelector('#toggle-inventory').click();})()`,
    );
    await until(
      page,
      'testScene.view.quickNoteEffect.activation.sprite.visible && testScene.view.quickNoteEffect.activation.sprite.material.opacity>0.2',
    );
    assert.equal(
      await evaluate(
        page,
        "testScene.services.inventory.getCarriedItems().filter(i=>i.itemId==='quick-note-card').length",
      ),
      1,
    );
    assert.equal(await evaluate(page, 'testScene.frame().quickNoteEffect.status'), 'ready');
    await screenshot(page, `quick-note-${mobile ? 'mobile' : 'desktop'}-activation`);
    await until(
      page,
      '!testScene.view.quickNoteEffect.activation.sprite.visible && testScene.view.quickNoteEffect.ready.visible',
    );
    await click(page, '#inventory [data-item-id="quick-note-card"] button');
    assert.equal(
      await evaluate(
        page,
        "testScene.services.inventory.getCarriedItems().filter(i=>i.itemId==='quick-note-card').length",
      ),
      1,
    );
    assert(await evaluate(page, 'testScene.frame().quickNoteEffect.elapsedMs>=1000'));
    await evaluate(
      page,
      `(() => {if(!document.querySelector('#inventory-panel').hidden)document.querySelector('#toggle-inventory').click();})()`,
    );
    if (!mobile) {
      await move(page, 120);
      await evaluate(page, 'testScene.view.orbitCamera(180,0)');
      await delay(250);
      assert(
        await evaluate(
          page,
          `(() => {
        const v=testScene.view,c=v.followCamera.matrixWorld.elements,p=testScene.position,b=v.quickNoteEffect.ready.position;
        return Math.abs(b.x-(p.x/32+c[0]*0.65))<0.001 && Math.abs(b.z-(p.y/32+c[2]*0.65))<0.001;
      })()`,
        ),
      );
    }
    await screenshot(page, `quick-note-${mobile ? 'mobile' : 'desktop'}-ready`);
    if (!mobile)
      for (const [width, height] of [
        [1440, 900],
        [1024, 576],
      ]) {
        await command(
          'Emulation.setDeviceMetricsOverride',
          { width, height, deviceScaleFactor: 1, mobile: false },
          page.id,
        );
        await delay(120);
        assert(
          await evaluate(
            page,
            'document.documentElement.scrollWidth===document.documentElement.clientWidth && document.documentElement.scrollHeight===document.documentElement.clientHeight',
          ),
        );
        await screenshot(page, `quick-note-desktop-${width}x${height}`);
      }
    await standAt(page, points[0]);
    await command(
      'Input.dispatchKeyEvent',
      { type: 'keyDown', key: 'e', code: 'KeyE', windowsVirtualKeyCode: 69 },
      page.id,
    );
    await until(page, 'testScene.frame().quickNoteEffect?.status === "searching"');
    await screenshot(page, `quick-note-${mobile ? 'mobile' : 'desktop'}-searching`);
    await until(page, `testScene.search.isOpened('${points[0].id}')`);
    await command(
      'Input.dispatchKeyEvent',
      { type: 'keyUp', key: 'e', code: 'KeyE', windowsVirtualKeyCode: 69 },
      page.id,
    );
    await until(
      page,
      '!testScene.frame().quickNoteEffect && !testScene.view.quickNoteEffect.ready.visible',
    );
    await screenshot(page, `quick-note-${mobile ? 'mobile' : 'desktop'}-finished`);
    // The following ordinary search does not retain the bonus.
    await standAt(page, points[1]);
    await interact(page, 1200);
    assert.equal(await evaluate(page, `testScene.search.isOpened('${points[1].id}')`), false);
    await interact(page, 2200);
    assert.equal(await evaluate(page, `testScene.search.isOpened('${points[1].id}')`), true);
    // A second successful card use can prepare another bonus; cancellation spends it as before.
    await click(page, '#inventory [data-item-id="quick-note-card"] button');
    await evaluate(
      page,
      `(() => {if(!document.querySelector('#inventory-panel').hidden)document.querySelector('#toggle-inventory').click();})()`,
    );
    await until(page, 'testScene.view.quickNoteEffect.ready.visible');
    await standAt(page, points[2]);
    await interact(page, 250);
    await until(
      page,
      '!testScene.frame().quickNoteEffect && !testScene.view.quickNoteEffect.ready.visible',
    );
    pass(
      `${mobile ? 'Mobile' : 'Desktop'} quick note: successful use, one-shot atlas, persistent ready badge, rejected duplicate, movement/camera follow, shortened search, completion cleanup, normal next search and interruption cleanup`,
    );
    await command('Target.disposeBrowserContext', { browserContextId: page.browserContextId });
  }
}

async function verifySpawningFlow() {
  const page = await newPage('spawning');
  await consent(page);
  await click(page, '#start');
  await until(page, 'document.querySelector("#app").dataset.phase === "active"');
  await until(
    page,
    '!document.querySelector(".explore-loader") || document.querySelector(".explore-loader").hidden',
  );
  await click(page, '#tutorial-skip');
  await attachScene(page);
  const initial = await evaluate(
    page,
    `(() => {
    const combat=testScene.combat; const savedSpawn=combat.updateSpawns.bind(combat);
    combat.updateSpawns=()=>[];
    combat.update=()=>({damage:0,calmed:[],slowHit:false,tinnitusHit:false,soundWaveHit:false,amplifierWindups:[]});
    const amps=combat.enemies.filter(e=>e.kind==='amplifier');
    globalThis.initialEnemies=combat.enemies; globalThis.spawnMap=combat.map(); globalThis.spawnBatch=savedSpawn;
    const library=amps.find(e=>e.id==='library-amplifier');
    testScene.position={x:library.home.x,y:library.home.y+200}; testScene.aim=-Math.PI/2; testScene.lighting.enabled=true;testScene.view.resetCamera();
    return {count:combat.enemies.length,amps:amps.map(e=>({id:e.id,home:e.home})),reachable:spawnMap.canSpawn(library.home)};
  })()`,
  );
  assert.equal(initial.count, 12);
  assert.equal(initial.amps.length, 2);
  assert.equal(initial.reachable, true);
  assert.deepEqual(initial.amps.find((e) => e.id === 'library-amplifier').home, {
    x: 2700,
    y: 1070,
  });
  assert.deepEqual(initial.amps.find((e) => e.id === 'central-amplifier').home, {
    x: 1060,
    y: 1520,
  });
  for (const [width, height] of [
    [1280, 720],
    [1440, 900],
    [1024, 576],
  ]) {
    await command(
      'Emulation.setDeviceMetricsOverride',
      { width, height, deviceScaleFactor: 1, mobile: false },
      page.id,
    );
    await delay(200);
    assert(
      await evaluate(
        page,
        'document.documentElement.scrollWidth===document.documentElement.clientWidth && document.documentElement.scrollHeight===document.documentElement.clientHeight',
      ),
    );
    await screenshot(page, 'library-amplifier-' + width + 'x' + height);
  }
  const batch = await evaluate(
    page,
    `(() => {
    const c=testScene.combat; c.enemies=[];c.spawnTimer=0;c.amplifierSpawnTimer=Infinity;c.hugSpawnTimer=80000;
    let cursor=0;const candidates=[];
    for(let y=100;y<spawnMap.height-100;y+=220)for(let x=100;x<spawnMap.width-100;x+=220){const p={x,y};if(spawnMap.canSpawn(p))candidates.push(p);}
    const find=()=>candidates[cursor++]??null;
    const ordinary=spawnBatch(0,find);c.spawnTimer=Infinity;
    const before=spawnBatch(79999,find); const hugs=spawnBatch(1,find); const repeated=spawnBatch(0,find);
    const result={ordinary:ordinary.map(e=>e.kind),before:before.length,hugs:hugs.map(e=>e.kind),repeated:repeated.length};
    c.enemies=initialEnemies;return result;
  })()`,
  );
  assert.deepEqual(batch.ordinary, Array(6).fill('patrol'));
  assert.equal(batch.before, 0);
  assert.deepEqual(batch.hugs, Array(3).fill('hug'));
  assert.equal(batch.repeated, 0);
  pass(
    'Initial library and central amplifiers; six ordinary spawns, three hugs at 80 seconds; three desktop viewports without scroll',
  );
}

async function verifyCatFlow() {
  for (const mobile of [false, true]) {
    const page = await newPage(mobile ? 'catmob' : 'catpc', { mobile });
    await consent(page);
    await click(page, '#start');
    await until(page, 'document.querySelector("#app").dataset.phase === "active"');
    await until(
      page,
      '!document.querySelector(".explore-loader") || document.querySelector(".explore-loader").hidden',
    );
    await click(page, '#tutorial-skip');
    await attachScene(page);
    await evaluate(
      page,
      `(() => {
      const combat = testScene.combat;
      const cat = combat.enemies.find(e => e.species === 'cat');
      if (!cat) throw Error('No cat generated');
      globalThis.catTest = cat;
      globalThis.catStep = combat.update.bind(combat);
      globalThis.catMap = combat.map();
      combat.updateSpawns = () => [];
      combat.enemies = [cat];
      combat.update = () => ({damage:0, calmed:[], slowHit:false, tinnitusHit:false, soundWaveHit:false, amplifierWindups:[]});
      const clear = p => !catMap.obstacles.some(r => p.x+20>r.x && p.x-20<r.x+r.width && p.y+20>r.y && p.y-20<r.y+r.height);
      const origin = testScene.position;
      let found;
      for(let dy=-200;dy<=200&&!found;dy+=40) for(let dx=-200;dx<=200&&!found;dx+=40) {
        const p={x:origin.x+dx,y:origin.y+dy};
        if(p.x<100||p.y<100||p.x>catMap.width-100||p.y>catMap.height-200) continue;
        if(Array.from({length:11},(_,i)=>({x:p.x,y:p.y+i*10})).every(clear)) found=p;
      }
      if(!found) throw Error('No open ambush test lane');
      cat.position={...found};cat.home={...found};cat.state='lurking';cat.cooldown=0;
      testScene.position={x:found.x,y:found.y+200};
      testScene.aim=-Math.PI/2;
      testScene.lighting.enabled=true;
      testScene.view.resetCamera();
      globalThis.stepCat = (ms) => {
        let damage=0;
        for(let t=0;t<ms;t+=20) damage+=catStep(Math.min(20,ms-t),testScene.position,true,false,true,catMap.obstacles,{x:0,y:0,width:catMap.width,height:catMap.height}).damage;
        return damage;
      };
      stepCat(1000);
    })()`,
    );
    assert.equal(await evaluate(page, 'catTest.state'), 'lurking');
    await until(
      page,
      'testScene.view.enemyView.visuals.get(catTest.id)?.body.material.opacity === 0.18',
    );
    assert.equal(
      await evaluate(page, 'testScene.view.enemyView.visuals.get(catTest.id).health.visible'),
      false,
    );
    assert.equal(
      await evaluate(page, 'testScene.view.enemyView.visuals.get(catTest.id).ring.visible'),
      false,
    );
    assert.equal(
      await evaluate(page, 'testScene.view.enemyView.visuals.get(catTest.id).billboard.scale.x'),
      0.65,
    );
    const sizes = mobile
      ? [[390, 844]]
      : [
          [1280, 720],
          [1440, 900],
          [1024, 576],
        ];
    for (const [width, height] of sizes) {
      await command(
        'Emulation.setDeviceMetricsOverride',
        { width, height, deviceScaleFactor: 1, mobile },
        page.id,
      );
      await delay(200);
      assert(
        await evaluate(
          page,
          'document.documentElement.scrollWidth===document.documentElement.clientWidth && document.documentElement.scrollHeight===document.documentElement.clientHeight',
        ),
      );
      await screenshot(page, 'cat-lurking-' + width + 'x' + height);
    }
    await evaluate(
      page,
      'testScene.position={x:catTest.position.x,y:catTest.position.y+100};testScene.view.resetCamera();stepCat(20)',
    );
    assert.equal(await evaluate(page, 'catTest.state'), 'windup');
    await until(page, 'testScene.view.enemyView.visuals.get(catTest.id).label.visible');
    await screenshot(page, mobile ? 'cat-mobile-warning' : 'cat-desktop-warning');
    await evaluate(page, 'stepCat(220)');
    assert.equal(await evaluate(page, 'catTest.state'), 'pouncing');
    assert.equal(await evaluate(page, 'stepCat(320)'), 14);
    assert.equal(await evaluate(page, 'catTest.state'), 'vanished');
    await until(page, '!testScene.view.enemyView.visuals.get(catTest.id).root.visible');
    await screenshot(page, mobile ? 'cat-mobile-vanished' : 'cat-desktop-vanished');
    await evaluate(page, 'stepCat(1200)');
    assert.equal(await evaluate(page, 'catTest.state'), 'lurking');
    await until(
      page,
      'testScene.view.enemyView.visuals.get(catTest.id).body.material.opacity===0.18',
    );
    pass(
      (mobile ? 'Mobile' : 'Desktop') +
        ' cat: proximity ambush, small silhouette, hidden markers, telegraph, fast pounce, single damage, invisibility and return; zero page scroll',
    );
    await command('Target.disposeBrowserContext', { browserContextId: page.browserContextId });
  }
}

async function verifyCompassFlow() {
  for (const mobile of [false, true]) {
    const label = mobile ? 'mobile' : 'desktop';
    const page = await newPage(mobile ? 'compmob' : 'comppc', { mobile, touchLandscape: mobile });
    await consent(page);
    await click(page, '#start');
    await until(page, 'document.querySelector("#app").dataset.phase === "active"');
    await until(
      page,
      '!document.querySelector(".explore-loader") || document.querySelector(".explore-loader").hidden',
    );
    await click(page, '#tutorial-skip');
    await attachScene(page);
    if (!mobile)
      await command(
        'Emulation.setDeviceMetricsOverride',
        {
          width: 1280,
          height: 720,
          deviceScaleFactor: 1,
          mobile: false,
        },
        page.id,
      );
    await evaluate(
      page,
      `(() => {
      testScene.combat.enemies=[]; testScene.combat.updateSpawns=()=>[];
      globalThis.compassClock=Date.now(); testScene.clock=()=>compassClock;
      for(const id of ['compass-a','compass-b']) testScene.services.inventory.addLoot({
        instanceId:id,itemId:'star-compass',origin:{kind:'raid-loot',obtainedInRaidId:testScene.services.controller.getView().raidId}});
    })()`,
    );
    assert.equal(await evaluate(page, 'testScene.view.compassEffect.questMarker.visible'), false);
    await click(page, '#inventory [data-item-id="star-compass"] button');
    await evaluate(
      page,
      `(() => { compassClock+=450; if(!document.querySelector('#inventory-panel').hidden) document.querySelector('#toggle-inventory').click(); })()`,
    );
    await until(
      page,
      'testScene.view.compassEffect.activation.sprite.visible && testScene.view.compassEffect.questMarker.visible && testScene.view.compassEffect.extractionMarker.visible',
    );
    assert.deepEqual(
      await evaluate(
        page,
        `(() => {
      const v=testScene.view.compassEffect;
      return [v.activation.sprite.material.map.image.naturalWidth,v.questMarker.material.map.image.naturalWidth,v.extractionMarker.material.map.image.naturalWidth];
    })()`,
      ),
      [1024, 256, 256],
    );
    assert(
      await evaluate(
        page,
        'document.documentElement.scrollWidth===document.documentElement.clientWidth && document.documentElement.scrollHeight===document.documentElement.clientHeight',
      ),
    );
    assert.equal(await evaluate(page, 'document.documentElement.dataset.touch'), String(mobile));
    await screenshot(page, `compass-${label}-activation`);
    await click(page, '#inventory [data-item-id="star-compass"] button');
    assert.equal(
      await evaluate(
        page,
        `testScene.services.inventory.getCarriedItems().filter(i=>i.itemId==='star-compass').length`,
      ),
      1,
    );
    assert.equal(await evaluate(page, 'testScene.frame().compassEffect.elapsedMs'), 450);
    await evaluate(
      page,
      `(() => { compassClock+=1550; if(!document.querySelector('#inventory-panel').hidden) document.querySelector('#toggle-inventory').click(); })()`,
    );
    await until(
      page,
      '!testScene.view.compassEffect.activation.sprite.visible && testScene.view.compassEffect.questMarker.visible',
    );
    const before = await evaluate(
      page,
      'testScene.view.compassEffect.questMarker.material.rotation',
    );
    await evaluate(page, 'testScene.view.orbitCamera(240,0)');
    await delay(250);
    const after = await evaluate(
      page,
      'testScene.view.compassEffect.questMarker.material.rotation',
    );
    assert(Math.abs(after - before) > 0.2, 'compass rotates with the camera');
    assert(
      await evaluate(
        page,
        `(() => {
      const v=testScene.view.compassEffect,c=testScene.view.followCamera.matrixWorld.elements;
      const state=testScene.frame().compassEffect,p=testScene.position;
      return [[v.questMarker,state.questTarget],[v.extractionMarker,state.extractionTarget]].every(([m,t])=>{
        const x=(t.x-p.x)*c[0]+(t.y-p.y)*c[2],y=(t.x-p.x)*c[4]+(t.y-p.y)*c[6];
        return Math.abs(m.material.rotation-Math.atan2(-x,y))<0.001;
      });
    })()`,
      ),
      'both arrows project the actual world destinations',
    );
    await screenshot(page, `compass-${label}-navigation`);
    if (!mobile) {
      for (const [width, height] of [
        [1440, 900],
        [1024, 576],
      ]) {
        await command(
          'Emulation.setDeviceMetricsOverride',
          { width, height, deviceScaleFactor: 1, mobile: false },
          page.id,
        );
        await delay(250);
        assert(
          await evaluate(
            page,
            'document.documentElement.scrollWidth===document.documentElement.clientWidth && document.documentElement.scrollHeight===document.documentElement.clientHeight',
          ),
        );
        await screenshot(page, `compass-desktop-${width}x${height}`);
      }
    }
    await evaluate(
      page,
      `(() => {
      testScene.services.inventory.addLoot({instanceId:'compass-note',itemId:'torn-notebook',origin:{kind:'raid-loot',obtainedInRaidId:testScene.services.controller.getView().raidId}});
    })()`,
    );
    if (await evaluate(page, '!!document.querySelector("#story-dialog[open]")'))
      await click(page, '#story-skip');
    await until(page, '!!testScene.frame().compassEffect');
    assert(
      await evaluate(
        page,
        `(() => {
      const t=testScene.frame().compassEffect.questTarget,s=testScene.storyMarkers().find(m=>m.kind==='stele');
      return t.x===s.x && t.y===s.y;
    })()`,
      ),
      'gold updates to the next evidence destination',
    );
    await click(page, '#open-raid-settings');
    await until(
      page,
      '!testScene.view.compassEffect.questMarker.visible && !testScene.view.compassEffect.extractionMarker.visible',
    );
    await click(page, '#resume-raid');
    await until(page, 'testScene.view.compassEffect.questMarker.visible');
    await evaluate(page, 'compassClock+=28000');
    await until(
      page,
      '!testScene.frame().compassEffect && !testScene.view.compassEffect.questMarker.visible && !testScene.view.compassEffect.extractionMarker.visible',
    );
    await screenshot(page, `compass-${label}-expired`);
    await click(page, '#inventory [data-item-id="star-compass"] button');
    await evaluate(
      page,
      `(() => {compassClock+=300;if(!document.querySelector('#inventory-panel').hidden)document.querySelector('#toggle-inventory').click();})()`,
    );
    await until(page, 'testScene.view.compassEffect.activation.sprite.visible');
    await evaluate(page, 'testScene.services.controller.applyDamage(1000)');
    await until(
      page,
      '!testScene.view.compassEffect.activation.sprite.visible && !testScene.view.compassEffect.questMarker.visible && !testScene.view.compassEffect.extractionMarker.visible',
    );
    pass(
      `${label} compass: authorized sprites, consumption, rejected repeat, dual camera-relative navigation, evidence update, pause, thirty-second expiry and death cleanup`,
    );
  }
}

async function verifyDetectorFlow() {
  for (const mobile of [false, true]) {
    const page = await newPage(mobile ? 'detectmob' : 'detectpc', { mobile });
    await consent(page);
    await click(page, '#start');
    await until(page, 'document.querySelector("#app").dataset.phase === "active"');
    await until(
      page,
      '!document.querySelector(".explore-loader") || document.querySelector(".explore-loader").hidden',
    );
    await click(page, '#tutorial-skip');
    await attachScene(page);
    if (!mobile)
      await command(
        'Emulation.setDeviceMetricsOverride',
        {
          width: 1280,
          height: 720,
          deviceScaleFactor: 1,
          mobile: false,
        },
        page.id,
      );
    const nearest = await evaluate(
      page,
      `(() => {
      testScene.combat.enemies=[]; testScene.combat.updateSpawns=()=>[];
      const p=testScene.position;
      const target=[...testScene.searchPoints].filter(c=>!testScene.search.isOpened(c.id))
        .sort((a,b)=>Math.hypot(a.x-p.x,a.y-p.y)-Math.hypot(b.x-p.x,b.y-p.y))[0];
      for (const id of ['detector-a','detector-b']) testScene.services.inventory.addLoot({
        instanceId:id,itemId:'simple-detector',origin:{kind:'raid-loot',obtainedInRaidId:testScene.services.controller.getView().raidId}});
      return {x:target.x,y:target.y};
    })()`,
    );
    assert.equal(await evaluate(page, 'testScene.view.detectorEffect.marker.visible'), false);
    await click(page, '#inventory [data-item-id="simple-detector"] button');
    await evaluate(
      page,
      `(() => {if(!document.querySelector('#inventory-panel').hidden) document.querySelector('#toggle-inventory').click();})()`,
    );
    await until(
      page,
      'testScene.view.detectorEffect.activation.sprite.visible && testScene.view.detectorEffect.marker.visible',
    );
    const used = await evaluate(
      page,
      `(() => {
      const v=testScene.view.detectorEffect, state=testScene.frame().detectorEffect;
      return {target:state.target,remaining:state.remainingMs,count:testScene.services.inventory.getCarriedItems().filter(i=>i.itemId==='simple-detector').length,
        sizes:[v.activation.sprite.material.map.image.naturalWidth,v.marker.material.map.image.naturalWidth],
        headClearance:v.activation.sprite.position.y-v.activation.sprite.scale.y/2};
    })()`,
    );
    assert.deepEqual(used.target, nearest);
    assert.equal(used.count, 1);
    assert(used.remaining > 6500 && used.remaining <= 8000);
    assert.deepEqual(used.sizes, [1024, 256]);
    assert(used.headClearance > 1.44);
    await screenshot(page, `detector-${mobile ? 'mobile' : 'desktop'}-activation`);
    await until(page, '!testScene.view.detectorEffect.activation.sprite.visible');
    await click(page, '#inventory [data-item-id="simple-detector"] button');
    assert.equal(
      await evaluate(
        page,
        "testScene.services.inventory.getCarriedItems().filter(i=>i.itemId==='simple-detector').length",
      ),
      1,
    );
    assert(await evaluate(page, 'testScene.frame().detectorEffect.elapsedMs>=1200'));
    await evaluate(
      page,
      `(() => {if(!document.querySelector('#inventory-panel').hidden) document.querySelector('#toggle-inventory').click();})()`,
    );
    if (!mobile) await move(page, 120);
    const before = await evaluate(page, 'testScene.view.detectorEffect.marker.material.rotation');
    await evaluate(page, 'testScene.view.orbitCamera(240,0)');
    await delay(300);
    const after = await evaluate(page, 'testScene.view.detectorEffect.marker.material.rotation');
    assert(Math.abs(after - before) > 0.2, 'pointer responds to camera orbit');
    assert(
      await evaluate(
        page,
        `(() => {
      const v=testScene.view, m=v.detectorEffect.marker, c=v.followCamera.matrixWorld.elements;
      const p=testScene.position,t=testScene.frame().detectorEffect.target;
      const x=(t.x-p.x)*c[0]+(t.y-p.y)*c[2], y=(t.x-p.x)*c[4]+(t.y-p.y)*c[6];
      return Math.abs(m.material.rotation-Math.atan2(-x,y))<0.001;
    })()`,
      ),
      'screen arrow points toward target after orbit and movement',
    );
    await screenshot(page, `detector-${mobile ? 'mobile' : 'desktop'}-direction`);
    if (!mobile) {
      for (const [width, height] of [
        [1440, 900],
        [1024, 576],
      ]) {
        await command(
          'Emulation.setDeviceMetricsOverride',
          { width, height, deviceScaleFactor: 1, mobile: false },
          page.id,
        );
        await delay(120);
        assert(
          await evaluate(
            page,
            'document.documentElement.scrollWidth===document.documentElement.clientWidth && document.documentElement.scrollHeight===document.documentElement.clientHeight',
          ),
        );
        await screenshot(page, `detector-desktop-${width}x${height}`);
      }
    }
    await until(
      page,
      '!testScene.view.detectorEffect.marker.visible && !testScene.frame().detectorEffect',
    );
    await screenshot(page, `detector-${mobile ? 'mobile' : 'desktop'}-expired`);
    // The second detector is now usable. Investigating its selected box removes the pointer.
    await click(page, '#inventory [data-item-id="simple-detector"] button');
    await until(page, '!!testScene.frame().detectorEffect');
    await evaluate(
      page,
      `(() => {
      const target=testScene.frame().detectorEffect.target;
      const box=testScene.searchPoints.find(p=>p.x===target.x && p.y===target.y);
      testScene.search.markOpened(box.id);
    })()`,
    );
    await until(
      page,
      '!testScene.view.detectorEffect.marker.visible && !testScene.frame().detectorEffect',
    );
    // No targets: failed use must leave the item untouched and show no activation.
    await evaluate(
      page,
      `(() => {
      for(const box of testScene.searchPoints)testScene.search.markOpened(box.id);
      testScene.services.inventory.addLoot({instanceId:'no-target',itemId:'simple-detector',origin:{kind:'raid-loot',obtainedInRaidId:testScene.services.controller.getView().raidId}});
      testScene.detectorUntilMs=0;
    })()`,
    );
    await click(page, '#inventory [data-item-id="simple-detector"] button');
    assert(
      await evaluate(
        page,
        "testScene.services.inventory.getCarriedItems().some(i=>i.instanceId==='no-target') && !testScene.frame().detectorEffect",
      ),
    );
    pass(
      `${mobile ? 'Mobile' : 'Desktop'} detector: activation, nearest chest, successful consumption, rejected repeat, camera-relative direction, eight-second expiry, investigated target and no-target rejection`,
    );
    await command('Target.disposeBrowserContext', { browserContextId: page.browserContextId });
  }
}

async function verifyUtilityEffectsFlow(boostItem = 'yellow-bike') {
  const skates = boostItem === 'roller-skates';
  const visual = skates ? 'skates' : 'bike';
  const label = skates ? 'skates' : 'utility';
  for (const mobile of [false, true]) {
    const page = await newPage(`${skates ? 'skate' : 'util'}${mobile ? 'mob' : 'pc'}`, { mobile });
    await consent(page);
    await click(page, '#start');
    await until(page, 'document.querySelector("#app").dataset.phase === "active"');
    await click(page, '#tutorial-skip');
    await attachScene(page);
    await evaluate(
      page,
      `(() => {
      testScene.combat.enemies = [];
      testScene.combat.updateSpawns = () => [];
      for (const [instanceId,itemId] of [['bike-a','${boostItem}'],['bike-b','${boostItem}'],['jacket-a','thick-down-jacket']])
        testScene.services.inventory.addLoot({instanceId,itemId,
          origin:{kind:'raid-loot',obtainedInRaidId:testScene.services.controller.getView().raidId}});
    })()`,
    );
    await click(page, `#inventory [data-item-id="${boostItem}"] button`);
    assert.equal(
      await evaluate(page, 'testScene.services.controller.getMoveSpeedMultiplier()'),
      skates ? 1.15 : 1.3,
    );
    await click(page, `#inventory [data-item-id="${boostItem}"] button`);
    assert.equal(
      await evaluate(
        page,
        `testScene.services.inventory.getCarriedItems().filter(i => i.itemId === "${boostItem}").length`,
      ),
      1,
    );
    await click(page, '#inventory [data-item-id="thick-down-jacket"] button');
    await evaluate(
      page,
      `(() => {
      if (!document.querySelector('#inventory-panel').hidden) document.querySelector('#toggle-inventory').click();
    })()`,
    );
    await until(
      page,
      'testScene.frame().utilityEffects.length === 2 && testScene.frame().utilityEffects.every(e => e.phase === "loop")',
    );
    const active = await evaluate(
      page,
      `(() => {
      const v = testScene.view.utilityEffects;
      const image = v.shield.material.map.image;
      const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1024;
      const ctx = canvas.getContext('2d'); ctx.drawImage(image,0,0);
      return {bike:v.${visual}.visible, shield:v.shield.visible, badge:v.jacketBadge.visible,
        clearCenter:ctx.getImageData(128,384,1,1).data[3],
        image:[image.naturalWidth,image.naturalHeight],
        health:testScene.services.controller.getView().health,
        jacketConsumed:!testScene.services.inventory.getCarriedItems().some(i => i.itemId === 'thick-down-jacket')};
    })()`,
    );
    assert(active.bike && active.shield && !active.badge);
    assert(active.jacketConsumed);
    assert.equal(active.clearCenter, 0);
    assert.equal(active.health, 100);
    assert.deepEqual(active.image, [1024, 1024]);
    await screenshot(page, `${label}-${mobile ? 'mobile' : 'desktop'}-active`);
    if (!mobile) {
      await move(page, 150);
      const following = await evaluate(
        page,
        `(() => {
        const v=testScene.view.utilityEffects, p=testScene.position;
        return Math.abs(v.${visual}.position.x-p.x/32)<0.001 && Math.abs(v.shield.position.z-p.y/32)<0.001;
      })()`,
      );
      assert(following, 'both effects follow real movement');
    }
    await evaluate(page, 'testScene.services.controller.applyDamage(10)');
    assert.equal(
      await evaluate(
        page,
        'testScene.frame().utilityEffects.find(e => e.itemId === "thick-down-jacket").phase',
      ),
      'loop',
    );
    await evaluate(page, 'testScene.services.controller.applyDamage(20)');
    assert.equal(await evaluate(page, 'testScene.services.controller.getView().health'), 100);
    assert.equal(
      await evaluate(
        page,
        'testScene.frame().utilityEffects.find(e => e.itemId === "thick-down-jacket").phase',
      ),
      'end',
    );
    await screenshot(page, `${label}-${mobile ? 'mobile' : 'desktop'}-shield-break`);
    await until(page, '!testScene.view.utilityEffects.shield.visible');
    await until(
      page,
      `testScene.frame().utilityEffects.some(e => e.itemId === "${boostItem}" && e.phase === "end")`,
    );
    assert.equal(await evaluate(page, 'testScene.services.controller.getMoveSpeedMultiplier()'), 1);
    await until(
      page,
      `testScene.frame().utilityEffects.length === 0 && !testScene.view.utilityEffects.${visual}.visible`,
    );
    await screenshot(page, `${label}-${mobile ? 'mobile' : 'desktop'}-finished`);
    pass(
      `${mobile ? 'Mobile' : 'Desktop'} ${boostItem} effects: successful consumption, rejected repeat boost, simultaneous loops, clear shield center, depletion without health loss, and five-second expiry`,
    );
    await command('Target.disposeBrowserContext', { browserContextId: page.browserContextId });
  }
}

async function verifyChestTiersFlow() {
  for (const mobile of [false, true]) {
    const page = await newPage(mobile ? 'chestmob' : 'chestpc', { mobile });
    await click(page, '[data-lobby-tab="settings"]');
    await click(page, '#open-rules');
    const rulesText = await evaluate(page, 'document.querySelector("#game-rules").textContent');
    for (const expected of [
      '草稿纸、半块橡皮、靠窗座凭证、早八不困咖啡、校训徽章，各占 18%',
      'GPA 4.0 护符、图书馆占座券、猎手望远镜各约 32.67%',
      '银色手表 35%、大卫头雕像 30%、猎手望远镜 20%、叶脉奇怪的银杏叶 15%',
      '靠窗座凭证、早八不困咖啡、校训徽章仅在普通宝箱掉落',
    ])
      assert(rulesText.includes(expected), expected);
    assert(!rulesText.includes('40%／58%／2%'));
    assert(!rulesText.includes('90%／10%'));
    for (const [width, height] of mobile
      ? [[844, 390]]
      : [
          [1280, 720],
          [1024, 576],
          [1600, 900],
        ]) {
      await command(
        'Emulation.setDeviceMetricsOverride',
        { width, height, deviceScaleFactor: 1, mobile },
        page.id,
      );
      await delay(300);
      const bounds = await evaluate(
        page,
        `({
        pageWidth: document.documentElement.clientWidth,
        pageHeight: document.documentElement.clientHeight,
        scrollWidth: document.documentElement.scrollWidth,
        scrollHeight: document.documentElement.scrollHeight,
        dialog: (() => {
          const r = document.querySelector('#game-rules').getBoundingClientRect();
          return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
        })(),
      })`,
      );
      assert.equal(bounds.scrollWidth, bounds.pageWidth);
      assert.equal(bounds.scrollHeight, bounds.pageHeight);
      assert(bounds.dialog.left >= -1 && bounds.dialog.top >= -1);
      assert(bounds.dialog.right <= width + 1 && bounds.dialog.bottom <= height + 1);
      await screenshot(page, 'chest-rules-' + width + 'x' + height);
    }
    await click(page, '#close-rules');
    await click(page, '[data-lobby-panel="settings"] [data-lobby-tab="prepare"]');
    pass('Chest loot rules match the shared configuration and fit desktop/touch viewports');
    await consent(page);
    await click(page, '#start');
    await until(page, 'document.querySelector("#app").dataset.phase === "active"');
    await until(page, 'document.querySelector(".explore-loader").hidden');
    await click(page, '#tutorial-skip');
    await attachScene(page);
    const layout = await evaluate(
      page,
      `({
      threshold: testScene.services.controller.getView().threshold,
      progressMax: document.querySelector('#value-progress').max,
      points: testScene.searchPoints.filter(p => p.tier),
      textures: testScene.searchPoints.filter(p => p.tier).map(p => ({ tier:p.tier,
        src:testScene.view.chests.get(p.id).texture.image.src,
        size:[testScene.view.chests.get(p.id).texture.image.width,testScene.view.chests.get(p.id).texture.image.height],
        frame:testScene.view.chests.get(p.id).texture.offset.x }))
    })`,
    );
    assert.equal(layout.threshold, 200);
    assert.equal(layout.progressMax, 200);
    assert.deepEqual(
      ['normal', 'intermediate', 'advanced'].map(
        (t) => layout.points.filter((p) => p.tier === t).length,
      ),
      [6, 4, 1],
    );
    for (const texture of layout.textures) {
      assert(
        texture.src.includes(
          texture.tier === 'normal' ? 'treasure-chest.png' : `treasure-chest-${texture.tier}.png`,
        ),
      );
      assert.deepEqual(texture.size, [1536, 256]);
      assert.equal(texture.frame, 2 / 6);
    }
    for (const [tier, duration] of [
      ['normal', 2000],
      ['intermediate', 4000],
      ['advanced', 6000],
    ]) {
      const point = layout.points.find((p) => p.tier === tier);
      await standAt(page, point);
      await until(page, `testScene.frame().visibleChests.includes('${point.id}')`);
      assert((await evaluate(page, 'testScene.interaction')).includes(`${duration / 1000} 秒`));
      await screenshot(page, `chest-${tier}-${mobile ? 'mobile' : 'desktop'}-closed`);
      await interact(page, 2200);
      await delay(100);
      if (tier !== 'normal') {
        assert.equal(await evaluate(page, `testScene.search.isOpened('${point.id}')`), false);
        assert.equal(await evaluate(page, 'testScene.search.progress()'), 0);
        await interact(page, duration + 350);
      }
      await until(page, `testScene.search.isOpened('${point.id}')`);
      await delay(450);
      assert.equal(
        await evaluate(page, `testScene.view.chests.get('${point.id}').texture.offset.x`),
        5 / 6,
      );
      await screenshot(page, `chest-${tier}-${mobile ? 'mobile' : 'desktop'}-opened`);
      if (await evaluate(page, '!!document.querySelector("#story-dialog[open]")'))
        await click(page, '#story-skip');
      await evaluate(page, 'testScene.services.inventory.clear()');
    }
    const remaining = layout.points.find(
      (p) =>
        p.tier === 'intermediate' &&
        p.id !== layout.points.find((p) => p.tier === 'intermediate').id,
    );
    await standAt(page, remaining);
    await evaluate(
      page,
      `(() => {
      for(let i=0;i<6;i++) testScene.services.inventory.addLoot({instanceId:'full-'+i,itemId:'school-badge',origin:{kind:'raid-loot',obtainedInRaidId:testScene.services.controller.getView().raidId}});
    })()`,
    );
    await interact(page, 200);
    assert.equal(await evaluate(page, `testScene.search.isOpened('${remaining.id}')`), false);
    assert((await evaluate(page, 'testScene.interaction')).includes('背包已满'));
    await evaluate(page, 'testScene.services.inventory.clear(); testScene.lighting.enabled=false');
    await delay(150);
    assert.equal(
      await evaluate(page, `testScene.view.chests.get('${remaining.id}').mesh.visible`),
      false,
    );
    await standAt(page, geometry.spawn, 0);
    await evaluate(
      page,
      `(() => {
      const {inventory,controller}=testScene.services;
      for(let i=0;i<4;i++) inventory.addLoot({instanceId:'value-'+i,itemId:'school-badge',origin:{kind:'raid-loot',obtainedInRaidId:controller.getView().raidId}});
    })()`,
    );
    assert.equal(
      await evaluate(page, 'testScene.services.controller.startExtraction().error'),
      'VALUE_TOO_LOW',
    );
    await evaluate(
      page,
      `(() => {
      const {inventory,controller}=testScene.services;
      for(let i=0;i<2;i++) inventory.addLoot({instanceId:'epic-'+i,itemId:'gpa-charm',origin:{kind:'raid-loot',obtainedInRaidId:controller.getView().raidId}});
    })()`,
    );
    assert.equal(await evaluate(page, 'testScene.services.controller.getView().value'), 200);
    await interact(page, 200);
    await until(page, 'document.querySelector("#app").dataset.phase === "success"');
    assert.equal(await evaluate(page, 'testScene.services.controller.getView().result.value'), 200);
    await screenshot(page, `chests-${mobile ? 'mobile' : 'desktop'}-200-extraction`);
    const storyChest = await evaluate(
      page,
      `(() => {
      const point=testScene.searchPoints.find(p=>p.itemId==='torn-notebook');
      return {point,src:testScene.view.chests.get(point.id).texture.image.src};
    })()`,
    );
    assert.deepEqual(storyChest.point, { ...geometry.questChest, itemId: 'torn-notebook' });
    assert(storyChest.src.includes('treasure-chest.png'));
    await click(page, '#next');
    await consent(page);
    await click(page, '#start');
    await until(
      page,
      'document.querySelector("#app").dataset.phase === "active" && testScene.lastRaidId === testScene.services.controller.getView().raidId',
    );
    await delay(200);
    const nextRound = await evaluate(
      page,
      `testScene.searchPoints.filter(p=>p.tier).map(p=>({
      tier:p.tier,src:testScene.view.chests.get(p.id).texture.image.src,
      frame:testScene.view.chests.get(p.id).texture.offset.x,
      openedAt:testScene.view.chests.get(p.id).openedAt,
      delta:Math.hypot(testScene.view.chests.get(p.id).mesh.position.x*32-p.x,testScene.view.chests.get(p.id).mesh.position.z*32-p.y)
    }))`,
    );
    for (const chest of nextRound) {
      assert(
        chest.src.includes(
          chest.tier === 'normal' ? 'treasure-chest.png' : `treasure-chest-${chest.tier}.png`,
        ),
      );
      assert.equal(chest.frame, 2 / 6);
      assert.equal(chest.openedAt, null);
      assert(chest.delta < 0.001);
    }
    pass(
      `${mobile ? 'Mobile' : 'Desktop'} tiered chests: correct textures, 2/4/6 second searches, interruption, full bag, flashlight visibility, 200-value extraction, preserved story chest, and fresh-round texture reset`,
    );
    await command('Target.disposeBrowserContext', { browserContextId: page.browserContextId });
  }
}

async function verifyInvestigationFlow() {
  const chapters = ['siyuan-code', 'siyuan-key', 'soothe-monster'];
  for (const [mapId, width, height, count] of [
    ['campus', 1280, 720, 1],
    ['east-campus', 1440, 900, 2],
    ['teaching-sports', 1024, 576, 2],
  ]) {
    const page = await newPage(`inv${count}${width}`, { chapters, currency: 1000 });
    await command(
      'Emulation.setDeviceMetricsOverride',
      { width, height, deviceScaleFactor: 1, mobile: false },
      page.id,
    );
    await attachScene(page);
    if (mapId !== 'campus') {
      await click(page, '#v19-map-open');
      await click(page, `[data-play-map=${mapId}]`);
      await until(page, 'document.querySelector("#game-load-status").dataset.state === "ready"');
      await click(page, '[data-map-close]');
    }
    await consent(page);
    await until(page, 'document.querySelector("#risk-consent").checked');
    await click(page, '#start');
    await until(
      page,
      'document.querySelector("#app").dataset.phase === "active" && document.querySelector(".explore-loader").hidden',
    );
    if (await evaluate(page, 'document.querySelector("#tutorial-skip").checkVisibility()'))
      await click(page, '#tutorial-skip');
    await attachScene(page);
    await until(page, 'testScene.lastRaidId === testScene.services.controller.getView().raidId');
    const sites = await evaluate(page, 'testScene.mapStoryMarkers()');
    assert.equal(sites.length, count);
    for (const { id, x, y, title } of sites) {
      await standAt(page, { x, y }, 25);
      await until(
        page,
        '!document.querySelector("#key-prompt").hidden && document.querySelector("#key-prompt-label").textContent === "调查"',
      );
      await interact(page);
      await until(page, 'document.querySelector("#story-dialog").open');
      assert.equal(
        await evaluate(page, 'document.querySelector("#story-label").textContent'),
        title,
      );
      assert(
        await evaluate(
          page,
          `(() => {
            const box = document.querySelector('.story-box').getBoundingClientRect();
            const root = document.documentElement;
            return !!testScene.view.renderer.domElement.width && testScene.services.controller.isPaused() &&
              root.scrollWidth === root.clientWidth && root.scrollHeight === root.clientHeight &&
              box.width > 0 && box.x >= 0 && box.y >= 0 && box.right <= innerWidth && box.bottom <= innerHeight;
          })()`,
        ),
      );
      await screenshot(page, `investigation-${id}`);
      await click(page, '#story-skip');
      await until(page, '!testScene.services.controller.isPaused()');
      await interact(page);
      assert(await evaluate(page, '!document.querySelector("#story-dialog").open'));
      assert.equal(
        await evaluate(
          page,
          `testScene.mapStoryMarkers().find(p => p.id === ${JSON.stringify(id)}).status`,
        ),
        'done',
      );
      pass(`${title} → E → paused story → completed for this raid`);
    }
    if (mapId === 'east-campus') {
      const { extraction } = JSON.parse(
        await readFile('src/config/formal-east-campus.json', 'utf8'),
      );
      await standAt(
        page,
        { x: extraction.x + extraction.width / 2, y: extraction.y + extraction.height / 2 },
        0,
      );
      await until(page, 'testScene.services.controller.getView().inExtractionZone');
      assert((await evaluate(page, 'testScene.frame().prompt')).includes('撤离未解锁'));
      pass('Outside road investigation does not override the south gate extraction prompt');
    }
    assert.deepEqual(page.errors, []);
    await command('Target.disposeBrowserContext', { browserContextId: page.browserContextId });
  }
}

async function verifySteleFlow() {
  const page = await newPage('stele');
  await consent(page);
  await click(page, '#start');
  await until(page, 'document.querySelector("#app").dataset.phase === "active"');
  await click(page, '#tutorial-skip');
  await attachScene(page);
  await standAt(page, geometry.stone, 100);
  const before = await evaluate(
    page,
    `(() => {
    const stele = testScene.view.stele;
    const meshes = [];
    stele.traverse(o => { if(o.isMesh) meshes.push(o); });
    return {solid:!!stele.getObjectByName('Minghu_SolidStele'), position:stele.position.toArray(),rotation:stele.quaternion.toArray(),
      names:meshes.map(o => o.name), opaque:meshes.every(o =>
        (Array.isArray(o.material) ? o.material : [o.material]).every(m => !m.transparent && m.isMeshStandardMaterial)),
      textures:[...testScene.view.textures].some(t => /minghu-stele.png/.test(t.image?.currentSrc ?? ''))};
  })()`,
  );
  assert(before.solid);
  assert.equal(before.names.length, 6, 'two body materials plus four foot rocks');
  assert.equal(before.opaque, true, 'stone uses opaque PBR lighting rather than cutout shading');
  assert.equal(before.textures, false, 'legacy billboard image is not loaded');
  for (const [name, yaw, dx, dy] of [
    ['front', 0, 0, 140],
    ['side', Math.PI / 2, 140, 0],
    ['back', Math.PI, 0, -140],
  ]) {
    await evaluate(
      page,
      `(() => {
      testScene.clearInteractions();
      testScene.position = {x:${geometry.stone.x + dx},y:${geometry.stone.y + dy}};
      const rig = testScene.view.cameraRig;
      rig.yaw = rig.viewYaw = ${yaw};
      rig.pitch = rig.viewPitch = 0.30;
      rig.distance = 5;
    })()`,
    );
    await delay(600);
    await screenshot(page, `minghu-3d-${name}-night`);
    assert.deepEqual(
      await evaluate(page, 'testScene.view.stele.quaternion.toArray()'),
      before.rotation,
      'orbit never rotates the landmark to face the camera',
    );
    assert.deepEqual(
      await evaluate(page, 'testScene.view.stele.position.toArray()'),
      before.position,
    );
  }
  await click(page, '#camera-overview');
  assert.deepEqual(
    await evaluate(page, 'testScene.view.stele.quaternion.toArray()'),
    before.rotation,
  );
  await click(page, '#camera-overview');
  await standAt(page, geometry.stone, 65);
  await interact(page);
  await until(page, 'document.querySelector("#story-dialog").open');
  await screenshot(page, 'minghu-3d-investigation');
  assert.equal(
    await evaluate(page, 'testScene.services.controller.getView().steleInvestigated'),
    false,
    '3D replacement preserves the notebook prerequisite',
  );
  await click(page, '#story-skip');
  await searchEvidence(page, 'torn-notebook');
  await standAt(page, geometry.stone, 65);
  await interact(page);
  await until(page, 'testScene.services.controller.getView().steleInvestigated');
  await screenshot(page, 'minghu-3d-investigated');
  await command('Target.disposeBrowserContext', { browserContextId: page.browserContextId });
  pass(
    'Solid photo-referenced Minghu model, front/side/back fixed orientation, overview and original investigation',
  );
}
async function verifyMapNavigationFlow() {
  for (const variant of ['desktop', 'mobile', 'east']) {
    const mobile = variant === 'mobile',
      east = variant === 'east';
    const map = east
      ? JSON.parse(await readFile('src/config/formal-east-campus.json', 'utf8'))
      : geometry;
    const page = await newPage(`map${variant}`, {
      currency: 1000,
      mobile,
      touchLandscape: mobile,
      chapters: east ? ['siyuan-code', 'siyuan-key', 'soothe-monster'] : [],
    });
    if (east) {
      await click(page, '#v19-map-open');
      await click(page, '[data-play-map=east-campus]');
      await until(page, 'document.querySelector("#game-load-status").dataset.state === "ready"');
      await click(page, '[data-map-close]');
    }
    if (variant === 'desktop') {
      await click(page, '#v19-map-open');
      await click(page, '[data-map-preview]');
      await until(page, 'document.querySelector("#campus-map-dialog").open');
      const preview = await evaluate(
        page,
        `(() => {
        const d=document.querySelector('#campus-map-dialog').getBoundingClientRect(),c=document.querySelector('#campus-map-expanded').getBoundingClientRect(),b=document.querySelector('#clear-map-waypoint').getBoundingClientRect();
        return {cx:c.x,cy:c.y,cr:c.right,cb:c.bottom,dx:d.x,dy:d.y,dr:d.right,db:d.bottom,buttonBottom:b.bottom,status:document.querySelector('#map-navigation-status').textContent};
      })()`,
      );
      assert(
        preview.cx >= preview.dx &&
          preview.cy >= preview.dy &&
          preview.cr <= preview.dr &&
          preview.cb <= preview.db &&
          preview.buttonBottom <= preview.db,
        JSON.stringify(preview),
      );
      assert(preview.status.includes('进入探索后'));
      await screenshot(page, 'map-navigation-preparation-preview');
      await click(page, '#close-campus-map');
    }
    await consent(page);
    await click(page, '#start');
    await until(
      page,
      'document.querySelector("#app").dataset.phase === "active" && document.querySelector(".explore-loader").hidden',
    );
    if (await evaluate(page, 'document.querySelector("#tutorial-skip").checkVisibility()'))
      await click(page, '#tutorial-skip');
    await attachScene(page);
    await evaluate(
      page,
      'testScene.combat.enemies=[]; testScene.combat.updateSpawns=()=>[]; testScene.releaseMouse()',
    );
    await until(page, '!document.pointerLockElement');
    const select = async (id, target) => {
      const point = await evaluate(
        page,
        `(() => {
        const c=document.getElementById(${JSON.stringify(id)}), b=c.getBoundingClientRect();
        const compact=${id === 'campus-overview'}, p=testScene.position;
        const scale=compact?Math.min(c.width,c.height)/640:Math.min(c.width/${map.width},c.height/${map.height});
        const cx=compact?Math.max(320,Math.min(${map.width}-320,p.x)):${map.width}/2;
        const cy=compact?Math.max(320,Math.min(${map.height}-320,p.y)):${map.height}/2;
        return {x:b.x+(c.width/2+(${target.x}-cx)*scale)*b.width/c.width,y:b.y+(c.height/2+(${target.y}-cy)*scale)*b.height/c.height};
      })()`,
      );
      if (mobile) {
        await command(
          'Input.dispatchTouchEvent',
          { type: 'touchStart', touchPoints: [{ ...point, id: 1 }] },
          page.id,
        );
        await command('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }, page.id);
      } else {
        await command(
          'Input.dispatchMouseEvent',
          { type: 'mousePressed', ...point, button: 'left', clickCount: 1 },
          page.id,
        );
        await command(
          'Input.dispatchMouseEvent',
          { type: 'mouseReleased', ...point, button: 'left', clickCount: 1 },
          page.id,
        );
      }
    };
    await select('campus-overview', { x: map.spawn.x + 96, y: map.spawn.y - 96 });
    await until(page, 'document.querySelector("#notice").textContent.includes("请先探索")');
    assert.equal(
      await evaluate(page, 'testScene.navigation?.snapshot().target ?? null'),
      null,
      'fogged radar clicks do not create a pin',
    );
    await select('campus-overview', { x: map.spawn.x + 30, y: map.spawn.y - 30 });
    await until(page, '!!testScene.navigation?.snapshot().target');
    assert.equal(
      await evaluate(page, 'document.querySelector("#campus-map-dialog").open'),
      false,
      'small-map surface places a pin without opening the panel',
    );
    const compactPin = await evaluate(page, 'testScene.navigation.snapshot().target');
    await click(page, '#open-campus-map');
    await until(
      page,
      'document.querySelector("#campus-map-dialog").open && !document.pointerLockElement',
    );
    assert.equal(await evaluate(page, 'testScene.services.controller.isPaused()'), true);
    assert.deepEqual(
      await evaluate(page, 'testScene.navigation.snapshot().target'),
      compactPin,
      'opening the overview preserves the radar pin',
    );
    const target = east ? { x: 2100, y: 3000 } : geometry.stone;
    await select('campus-map-expanded', target);
    assert.deepEqual(
      await evaluate(page, 'testScene.navigation.snapshot().target'),
      compactPin,
      'fogged full-map and visible story-marker clicks preserve the old pin',
    );
    // Reveal by visiting the real destination, then return; no fog data is mutated by the test.
    await evaluate(page, `testScene.position=${JSON.stringify(target)}; testScene.refreshMaps()`);
    await delay(200);
    await evaluate(
      page,
      `testScene.position=${JSON.stringify(map.spawn)}; testScene.refreshMaps()`,
    );
    await delay(200);
    await select('campus-map-expanded', target);
    await until(page, 'testScene.navigation.snapshot().status === "guiding"');
    const route = await evaluate(
      page,
      '({...testScene.navigation.snapshot(),clear:testScene.navigation.snapshot().points.every((p,i,a)=>!i||testScene.navigation.clearSegment(a[i-1],p))})',
    );
    assert(route.clear, 'all actual route segments avoid production collision geometry');
    const pickTolerance = () =>
      evaluate(
        page,
        `(() => { const b=document.querySelector('#campus-map-expanded').getBoundingClientRect(); return 2/Math.min(b.width/${map.width},b.height/${map.height}); })()`,
      );
    assert(
      Math.hypot(route.target.x - target.x, route.target.y - target.y) <= (await pickTolerance()),
      'click lands within two screen pixels of the displayed full-map coordinate: ' +
        JSON.stringify({ route, target }),
    );
    const layouts = mobile
      ? [[844, 390]]
      : east
        ? [[1280, 720]]
        : [
            [1280, 720],
            [1440, 900],
            [1024, 576],
          ];
    for (const [width, height] of layouts) {
      await command(
        'Emulation.setDeviceMetricsOverride',
        { width, height, deviceScaleFactor: width === 1440 ? 2 : 1, mobile },
        page.id,
      );
      await delay(180);
      const layout = await evaluate(
        page,
        `(() => {
        const d=document.querySelector('#campus-map-dialog'),b=d.getBoundingClientRect(),c=document.querySelector('#campus-map-expanded'),r=c.getBoundingClientRect();
        const style=getComputedStyle(d),root=document.documentElement;
        return {x:b.x,y:b.y,right:b.right,bottom:b.bottom,width:b.width,height:b.height,cWidth:r.width,cHeight:r.height,opacity:Number(getComputedStyle(c).opacity),background:style.backgroundColor,scroll:[root.scrollWidth,root.scrollHeight],client:[root.clientWidth,root.clientHeight]};
      })()`,
      );
      assert(
        layout.x >= width / 2 - 1 &&
          layout.right <= width &&
          layout.bottom <= height &&
          layout.y >= 0,
        JSON.stringify(layout),
      );
      assert(
        layout.width <= width / 2 && layout.cWidth > 100 && layout.cHeight > 100,
        JSON.stringify(layout),
      );
      assert(layout.opacity > 0.5 && layout.opacity < 1, JSON.stringify(layout));
      assert.deepEqual(layout.scroll, layout.client);
      // Repeat actual pointer picking after resize and at DPR 2.
      await select('campus-map-expanded', target);
      const picked = await evaluate(page, 'testScene.navigation.snapshot().target');
      assert(Math.hypot(picked.x - target.x, picked.y - target.y) <= (await pickTolerance()));
      await screenshot(page, `map-navigation-${variant}-${width}`);
    }
    await click(page, '#clear-map-waypoint');
    assert.equal(await evaluate(page, 'testScene.navigation.snapshot().status'), 'idle');
    await select('campus-map-expanded', target);
    await click(page, '#close-campus-map');
    await until(
      page,
      '!document.querySelector("#campus-map-dialog").open && !testScene.services.controller.isPaused()',
    );
    await until(
      page,
      `(() => {
      const c=document.querySelector('#campus-overview'),p=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
      for(let i=0;i<p.length;i+=4)if(p[i]===117&&p[i+1]===234&&p[i+2]===255)return true;
      return false;
    })()`,
    );
    await screenshot(page, `map-navigation-${variant}-radar`);
    if (!mobile) {
      const beforeMove = await evaluate(page, '({...testScene.position})');
      await move(page, 500);
      await until(
        page,
        `Math.hypot(testScene.position.x-${beforeMove.x},testScene.position.y-${beforeMove.y})>24`,
      );
      await until(
        page,
        `Math.hypot(testScene.navigation.snapshot().points[0].x-${beforeMove.x},testScene.navigation.snapshot().points[0].y-${beforeMove.y})>24`,
      );

      assert.equal(
        await evaluate(page, 'document.pointerLockElement===testScene.view.renderer.domElement'),
        true,
      );
      await press(page, 'm', 'KeyM', 77);
      await until(page, 'document.querySelector("#campus-map-dialog").open');
      await press(page, 'Escape', 'Escape', 27);
      await until(
        page,
        '!document.querySelector("#campus-map-dialog").open && !testScene.services.controller.isPaused()',
      );
    }
    await evaluate(
      page,
      `testScene.position=${JSON.stringify(target)}; testScene.clearInteractions()`,
    );
    await until(page, 'testScene.navigation.snapshot().status === "arrived"');
    await abandon(page);
    await until(page, 'testScene.navigation.snapshot().status === "idle"');
    await consent(page);
    await click(page, '#start');
    await until(
      page,
      'document.querySelector("#app").dataset.phase === "active" && document.querySelector(".explore-loader").hidden',
    );
    assert.equal(
      await evaluate(page, 'testScene.navigation.snapshot().target'),
      null,
      'a new raid clears the old pin',
    );
    pass(
      `${variant} map navigation: radar and full-map pointer picking, collision-safe route, right-half translucent panel, DPR/resize, clear, arrival, modal input, explored-only pins and raid reset`,
    );
    await command('Target.disposeBrowserContext', { browserContextId: page.browserContextId });
  }
}

const marker = `(() => {
  const canvas = document.querySelector('#campus-overview');
  const pixels = canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
  let x=0,y=0,n=0;
  for(let i=0;i<pixels.length;i+=4) if(pixels[i]===255 && pixels[i+1]===199 && pixels[i+2]===103){x+=(i/4)%canvas.width;y+=Math.floor(i/4/canvas.width);n++;}
  return n ? {x:x/n,y:y/n} : null;
})()`;

async function navigateEast(page, target, aimAt = target) {
  const mapId = await evaluate(page, 'testScene.view.config.map.id');
  const geometry = JSON.parse(await readFile(`src/config/formal-${mapId}.json`, 'utf8'));
  const step = 16,
    columns = Math.ceil(geometry.width / step),
    rows = Math.ceil(geometry.height / step);
  const clear = (p) =>
    p.x >= 42 &&
    p.y >= 47 &&
    p.x <= geometry.width - 42 &&
    p.y <= geometry.height - 47 &&
    !geometry.obstacles.some(
      (w) =>
        p.x + 12 > w.x && p.x - 12 < w.x + w.width && p.y + 12 > w.y && p.y - 12 < w.y + w.height,
    );
  const center = (i) => ({
    x: ((i % columns) + 0.5) * step,
    y: (Math.floor(i / columns) + 0.5) * step,
  });
  const cells = new Uint8Array(columns * rows);
  const from = await evaluate(page, '({...testScene.position})');
  let start = 0,
    end = 0,
    fromDistance = Infinity,
    toDistance = Infinity;
  for (let i = 0; i < cells.length; i++) {
    const p = center(i);
    if (!clear(p)) continue;
    cells[i] = 1;
    const a = Math.hypot(p.x - from.x, p.y - from.y),
      b = Math.hypot(p.x - target.x, p.y - target.y);
    if (a < fromDistance) {
      fromDistance = a;
      start = i;
    }
    if (b < toDistance) {
      toDistance = b;
      end = i;
    }
  }
  const parents = new Int32Array(cells.length).fill(-1),
    queue = [start];
  parents[start] = start;
  for (let head = 0; head < queue.length && parents[end] === -1; head++) {
    const i = queue[head];
    for (const [dx, dy] of [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ]) {
      const x = (i % columns) + dx,
        y = Math.floor(i / columns) + dy,
        n = y * columns + x;
      if (x < 0 || y < 0 || x >= columns || y >= rows || !cells[n] || parents[n] !== -1) continue;
      parents[n] = i;
      queue.push(n);
    }
  }
  assert(parents[end] !== -1, 'reachable east-campus network route');
  const route = [];
  for (let i = end; ; i = parents[i]) {
    route.push(center(i));
    if (i === start) break;
  }
  route.reverse();
  await evaluate(
    page,
    '(()=>{globalThis.eastRoute=' +
      JSON.stringify(route) +
      ';globalThis.eastAim=' +
      JSON.stringify(aimAt) +
      ';if(!testScene.originalEastRead)testScene.originalEastRead=testScene.controls.read.bind(testScene.controls);testScene.controls.read=(...args)=>{const input=testScene.originalEastRead(...args),p=testScene.position;while(eastRoute.length&&Math.hypot(eastRoute[0].x-p.x,eastRoute[0].y-p.y)<10)eastRoute.shift();const t=eastRoute[0];return {...input,move:t?{x:t.x-p.x,y:t.y-p.y}:{x:0,y:0},aim:Math.atan2(eastAim.y-p.y,eastAim.x-p.x)};};})()',
  );
  await until(page, 'eastRoute.length===0', 900);
  await delay(200);
}
async function verifyTeachingSportsFlow() {
  const mapId = 'teaching-sports';
  const chapters = ['siyuan-code', 'siyuan-key', 'soothe-monster'];
  const geo = JSON.parse(await readFile('src/config/formal-teaching-sports.json', 'utf8'));
  const locked = await newPage('tslocked', { chapters: chapters.slice(0, 2) });
  await click(locked, '#v19-map-open');
  assert(
    await evaluate(locked, 'document.querySelector("[data-play-map=teaching-sports]").disabled'),
  );
  assert(
    (
      await evaluate(
        locked,
        'document.querySelector("[data-play-map=teaching-sports] small").textContent',
      )
    ).includes('2/3'),
  );
  await screenshot(locked, 'teaching-sports-locked');
  await click(locked, '[data-map-close]');
  const page = await newPage('tshost', { chapters });
  const select = async (member, id = mapId) => {
    await click(member, '#v19-map-open');
    await click(member, '[data-play-map=' + id + ']');
    await until(member, 'document.querySelector("#game-load-status").dataset.state === "ready"');
    await click(member, '[data-map-close]');
    await attachScene(member);
    assert.equal(await evaluate(member, 'testScene.view.config.map.id'), id);
  };
  await select(page);
  await click(page, '#v19-map-open');
  for (const [width, height] of [
    [1280, 720],
    [1440, 900],
    [1024, 576],
  ]) {
    await command(
      'Emulation.setDeviceMetricsOverride',
      { width, height, deviceScaleFactor: 1, mobile: false },
      page.id,
    );
    await delay(250);
    assert(
      await evaluate(
        page,
        'document.documentElement.scrollWidth===document.documentElement.clientWidth && document.documentElement.scrollHeight===document.documentElement.clientHeight',
      ),
    );
    const boxes = await evaluate(
      page,
      'Array.from(document.querySelectorAll("#map-select-dialog, [data-play-map]")).map(b=>{const r=b.getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,bottom:r.bottom};})',
    );
    assert(
      boxes.every((b) => b.x >= 0 && b.y >= 0 && b.right <= width + 1 && b.bottom <= height + 1),
      JSON.stringify({ width, height, boxes }),
    );
    await screenshot(page, 'teaching-sports-selector-' + width);
  }
  await click(page, '[data-map-close]');
  const protect = async (member) => {
    await attachScene(member);
    if (await evaluate(member, 'document.querySelector("#tutorial-skip").checkVisibility()'))
      await click(member, '#tutorial-skip');
    await evaluate(
      member,
      'testScene.services.controller.activateInvulnerability(600000);testScene.combat.enemies=[];testScene.combat.updateSpawns=()=>[]',
    );
  };
  const begin = async (member) => {
    await consent(member);
    await click(member, '#start');
    await until(
      member,
      'document.querySelector("#app").dataset.phase === "active" && document.querySelector(".explore-loader").hidden',
    );
    await protect(member);
  };
  const addValue =
    '(()=>{const {inventory,controller}=testScene.services;const raidId=controller.getView().raidId;for(let i=0;i<2;i++)inventory.addLoot({instanceId:raidId+":ts-value:"+i,itemId:"strange-veined-ginkgo-leaf",origin:{kind:"raid-loot",obtainedInRaidId:raidId}});})()';
  await begin(page);
  assert.equal(await evaluate(page, 'testScene.searchPoints.length'), 14);
  assert.equal(await evaluate(page, 'testScene.services.controller.getView().threshold'), 300);
  assert.equal(await evaluate(page, 'document.querySelector("#value-progress").max'), 300);
  assert.equal(
    await evaluate(page, 'document.querySelector("#raid-threshold").textContent'),
    '300',
  );
  assert.deepEqual(
    await evaluate(
      page,
      'Object.fromEntries(["normal","intermediate","advanced"].map(tier=>[tier,testScene.searchPoints.filter(p=>p.tier===tier).length]))',
    ),
    { normal: 6, intermediate: 5, advanced: 3 },
  );
  assert.equal(await evaluate(page, 'testScene.storyMarkers().length'), 0);
  // Real movement and collision along both authored pieces, with only combat isolated.
  for (const [label, filter] of [
    ['west', 'p.x<1504 && p.y>2800'],
    ['sports', 'p.y<2500'],
  ]) {
    const chest = await evaluate(
      page,
      'testScene.searchPoints.filter(p=>' +
        filter +
        ').sort((a,b)=>Math.hypot(a.x-testScene.position.x,a.y-testScene.position.y)-Math.hypot(b.x-testScene.position.x,b.y-testScene.position.y))[0]',
    );
    assert(chest, label + ' chest distribution');
    await navigateEast(page, { x: chest.x, y: chest.y + 35 }, chest);
    await interact(
      page,
      ({ normal: 2000, intermediate: 4000, advanced: 6000 }[chest.tier] ?? 6000) + 700,
    );
    await until(page, 'testScene.search.isOpened(' + JSON.stringify(chest.id) + ')');
    await screenshot(page, 'teaching-sports-solo-' + label);
  }
  await click(page, '#camera-overview');
  await screenshot(page, 'teaching-sports-overview');
  await click(page, '#camera-overview');
  for (const [width, height] of [
    [1280, 720],
    [1440, 900],
    [1024, 576],
  ]) {
    await command(
      'Emulation.setDeviceMetricsOverride',
      { width, height, deviceScaleFactor: 1, mobile: false },
      page.id,
    );
    await delay(250);
    assert(
      await evaluate(
        page,
        'document.documentElement.scrollWidth===document.documentElement.clientWidth && document.documentElement.scrollHeight===document.documentElement.clientHeight',
      ),
    );
    await screenshot(page, 'teaching-sports-formal-' + width);
    await click(page, '#open-campus-map');
    await screenshot(page, 'teaching-sports-map-' + width);
    await press(page, 'Escape', 'Escape', 27);
  }
  const values = {
    'window-seat': 25,
    'morning-coffee': 25,
    'school-badge': 25,
    'gpa-charm': 50,
    'library-reward-ticket': 50,
    'hunter-binoculars': 60,
    'david-head-statue': 80,
    'silver-watch': 100,
    'strange-veined-ginkgo-leaf': 150,
  };
  for (
    let i = 0;
    i < 9 &&
    (await evaluate(
      page,
      'testScene.services.controller.getView().value < testScene.services.controller.getView().threshold',
    ));
    i++
  ) {
    const chest = await evaluate(
      page,
      'testScene.searchPoints.filter(p=>!testScene.search.isOpened(p.id)).sort((a,b)=>(' +
        JSON.stringify(values) +
        '[b.itemId]??0)-(' +
        JSON.stringify(values) +
        '[a.itemId]??0))[0]',
    );
    assert(chest, 'remaining valuable chest');
    const discardId = await evaluate(
      page,
      '(()=>{const items=testScene.services.inventory.getCarriedItems();if(items.length<6)return null;return [...items].sort((a,b)=>(' +
        JSON.stringify(values) +
        '[a.itemId]??0)-(' +
        JSON.stringify(values) +
        '[b.itemId]??0))[0].instanceId;})()',
    );
    if (discardId)
      await click(
        page,
        '#inventory [data-instance-id=' +
          JSON.stringify(discardId) +
          '] button[aria-label^="丢弃"]',
      );
    await navigateEast(page, { x: chest.x, y: chest.y + 35 }, chest);
    await interact(
      page,
      ({ normal: 2000, intermediate: 4000, advanced: 6000 }[chest.tier] ?? 6000) + 700,
    );
    await until(page, 'testScene.search.isOpened(' + JSON.stringify(chest.id) + ')');
  }
  assert(
    await evaluate(
      page,
      'testScene.services.controller.getView().value>=testScene.services.controller.getView().threshold',
    ),
  );
  await screenshot(page, 'teaching-sports-earned-threshold');
  await navigateEast(page, geo.spawn);
  await interact(page);
  await until(page, 'document.querySelector("#app").dataset.phase === "success"');
  assert.equal(
    await evaluate(page, 'testScene.services.controller.getView().result.questComplete'),
    false,
  );
  await screenshot(page, 'teaching-sports-solo-settlement');
  await click(page, '#next');
  await command('Page.reload', {}, page.id);
  await until(page, 'document.querySelector("#game-load-status")?.dataset.state === "ready"');
  await select(page);
  pass(
    'Third map: existing three-chapter unlock, selector/scene/map in three sizes, connected cross-area movement, real searches to the 300 threshold and extraction; combat isolated',
  );
  const guest = await newPage('tsguest', { chapters });
  await click(page, '#mode-room');
  await until(page, '!document.querySelector("#network-create").disabled');
  await click(page, '#network-create');
  await until(
    page,
    '/^[1-9][0-9]{5}$/.test(document.querySelector("#room-state-title").textContent)',
  );
  const code = await evaluate(page, 'document.querySelector("#room-state-title").textContent');
  for (const member of [locked, guest]) {
    await click(member, '#mode-room');
    await until(member, '!document.querySelector("#network-join").disabled');
    await evaluate(member, 'document.querySelector("#network-room").value=' + JSON.stringify(code));
    await click(member, '#network-join');
    if (member === locked)
      await until(
        member,
        'document.querySelector("#network-status").textContent.includes("三个剧情")',
      );
  }
  await until(
    guest,
    'document.querySelector("#network-map-name").textContent.includes("教学运动区") && document.querySelector("#game-load-status").dataset.state === "ready"',
  );
  await consent(page);
  await consent(guest);
  await click(guest, '#network-ready');
  await until(page, '!document.querySelector("#network-start").disabled');
  await screenshot(page, 'teaching-sports-room-ready');
  await click(page, '#network-start');
  for (const member of [page, guest]) {
    await until(
      member,
      'document.querySelector("#app").dataset.phase === "active" && document.querySelector(".explore-loader").hidden',
    );
    await protect(member);
  }
  for (const member of [page, guest]) {
    assert.equal(await evaluate(member, 'testScene.services.controller.getView().threshold'), 300);
    assert.deepEqual(
      await evaluate(
        member,
        'Object.fromEntries(["normal","intermediate","advanced"].map(tier=>[tier,testScene.searchPoints.filter(p=>p.tier===tier).length]))',
      ),
      { normal: 6, intermediate: 5, advanced: 3 },
    );
  }
  assert.deepEqual(
    await evaluate(page, 'testScene.searchPoints.map(p=>[p.id,p.x,p.y])'),
    await evaluate(guest, 'testScene.searchPoints.map(p=>[p.id,p.x,p.y])'),
  );
  const shared = await evaluate(
    page,
    'testScene.searchPoints.filter(p=>p.tier==="normal").sort((a,b)=>Math.hypot(a.x-testScene.position.x,a.y-testScene.position.y)-Math.hypot(b.x-testScene.position.x,b.y-testScene.position.y))[0]',
  );
  await navigateEast(page, { x: shared.x, y: shared.y + 35 }, shared);
  await interact(page, 2700);
  await until(
    page,
    'testScene.services.inventory.getCarriedItems().some(i=>i.instanceId.endsWith(' +
      JSON.stringify(':' + shared.id) +
      '))',
  );
  await until(guest, 'testScene.search.isOpened(' + JSON.stringify(shared.id) + ')');
  assert.equal(
    await evaluate(
      guest,
      'testScene.services.inventory.getCarriedItems().some(i=>i.instanceId.endsWith(' +
        JSON.stringify(':' + shared.id) +
        '))',
    ),
    false,
  );
  await screenshot(page, 'teaching-sports-room-shared-search');
  await screenshot(guest, 'teaching-sports-room-teammates');
  for (const member of [page, guest]) {
    await evaluate(member, addValue);
    await navigateEast(member, geo.spawn);
    await interact(member);
    await until(member, 'document.querySelector("#app").dataset.phase === "success"');
    await screenshot(member, 'teaching-sports-room-settlement-' + member.name);
    await click(member, '#next');
  }
  pass(
    'Third map: two registered accounts load the room, share authoritative loot once and both extract; incomplete account rejected',
  );
  // Existing map regressions use the same formal scene loader and labels.
  await click(page, '#network-leave');
  await click(page, '#close-room');
  await select(page, 'east-campus');
  await screenshot(page, 'teaching-sports-regression-east');
  await select(page, 'campus');
  await screenshot(page, 'teaching-sports-regression-campus');
}

async function verifyTeachingSportsRecoveryFlow() {
  const page = await newPage('tsrecover', {
    chapters: ['siyuan-code', 'siyuan-key', 'soothe-monster'],
  });
  await consent(page);
  await click(page, '#v19-map-open');
  await command(
    'Fetch.enable',
    { patterns: [{ urlPattern: '*bjtu-teaching-sports/teaching-sports.glb*' }] },
    page.id,
  );
  await click(page, '[data-play-map=teaching-sports]');
  await until(page, 'document.querySelector("#game-load-status").dataset.state === "error"');
  assert(await evaluate(page, 'document.querySelector("#start").disabled'));
  assert.equal(await evaluate(page, 'document.querySelector("[data-map-retry]").hidden'), false);
  await screenshot(page, 'teaching-sports-load-error');
  await command('Fetch.disable', {}, page.id);
  await click(page, '[data-map-retry]');
  await until(page, 'document.querySelector("#game-load-status").dataset.state === "ready"');
  await evaluate(
    page,
    'for(const id of ["campus","east-campus","teaching-sports","campus","teaching-sports"])document.querySelector("[data-play-map="+id+"]").click()',
  );
  await until(page, 'document.querySelector("#game-load-status").dataset.state === "ready"');
  await delay(1000);
  assert.equal(await evaluate(page, 'document.querySelectorAll("#game-canvas canvas").length'), 1);
  await attachScene(page);
  assert.equal(await evaluate(page, 'testScene.view.config.map.id'), 'teaching-sports');
  await screenshot(page, 'teaching-sports-retry-rapid-switch');
  for (const [area, time] of [
    ['teaching-sports', 'day'],
    ['teaching-sports', 'night'],
    ['district', 'day'],
    ['east', 'day'],
  ]) {
    await command(
      'Page.navigate',
      { url: origin + '/campus-3d.html?area=' + area + '&time=' + time },
      page.id,
    );
    await until(page, 'document.querySelector("#loading")?.textContent.includes("校园已准备好")');
    assert.equal(await evaluate(page, 'document.querySelectorAll("#world canvas").length'), 1);
    await screenshot(page, 'preview-regression-' + area + '-' + time);
  }
  pass(
    'Third-map failed GLB load blocks start, retry recovers, rapid map changes leave one live scene; day/night third preview and south/east previews still load',
  );
}

async function verifyEastRecoveryFlow() {
  const chapters = ['siyuan-code', 'siyuan-key', 'soothe-monster'];
  const page = await newPage('easterr', { chapters });
  await consent(page);
  await click(page, '#v19-map-open');
  await command(
    'Fetch.enable',
    { patterns: [{ urlPattern: '*bjtu-east-campus/east-campus.glb*' }] },
    page.id,
  );
  await click(page, '[data-play-map=east-campus]');
  await until(page, 'document.querySelector("#game-load-status").dataset.state === "error"');
  assert.equal(await evaluate(page, 'document.querySelector("#start").disabled'), true);
  assert.equal(await evaluate(page, 'document.querySelector("[data-map-retry]").hidden'), false);
  assert(
    (await evaluate(page, 'document.querySelector("#map-select-status").textContent')).includes(
      '加载失败',
    ),
  );
  assert.equal(await evaluate(page, 'document.querySelector("#app").dataset.phase'), 'preparing');
  await screenshot(page, 'east-load-failed');
  await command('Fetch.disable', {}, page.id);
  await click(page, '[data-map-retry]');
  await until(page, 'document.querySelector("#game-load-status").dataset.state === "ready"');
  assert.equal(
    await evaluate(page, 'document.querySelector("#lobby-map-name").textContent'),
    '东校区',
  );
  await evaluate(
    page,
    'for(const id of ["campus","east-campus","campus","east-campus"])document.querySelector("[data-play-map="+id+"]").click()',
  );
  await until(page, 'document.querySelector("#game-load-status").dataset.state === "ready"');
  await delay(1000);
  assert.equal(await evaluate(page, 'document.querySelectorAll("#game-canvas canvas").length'), 1);
  await attachScene(page);
  assert.equal(await evaluate(page, 'testScene.view.config.map.id'), 'east-campus');
  assert.equal(await evaluate(page, 'testScene.services.controller.getView().phase'), 'preparing');
  await screenshot(page, 'east-retry-and-rapid-switch');
  await click(page, '[data-map-close]');
  await command(
    'Emulation.setDeviceMetricsOverride',
    { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false },
    page.id,
  );
  await click(page, '#start');
  await until(
    page,
    'document.querySelector("#app").dataset.phase === "active" && document.querySelector(".explore-loader").hidden',
  );
  if (await evaluate(page, 'document.querySelector("#tutorial-skip").checkVisibility()'))
    await click(page, '#tutorial-skip');
  await screenshot(page, 'east-recovered-exploration');
  await abandon(page);
  pass(
    'East GLB failure blocks launch, in-dialog retry preserves selection, rapid switching retains one live scene, and recovered exploration starts',
  );
  await verifyEastTouchFlow();
}
async function verifyEastTouchFlow() {
  const chapters = ['siyuan-code', 'siyuan-key', 'soothe-monster'];
  const mobile = await newPage('easttouch', { mobile: true, chapters });
  await command(
    'Emulation.setDeviceMetricsOverride',
    { width: 844, height: 390, deviceScaleFactor: 1, mobile: true },
    mobile.id,
  );
  await click(mobile, '#v19-map-open');
  assert(
    await evaluate(
      mobile,
      'document.documentElement.scrollWidth===document.documentElement.clientWidth && document.documentElement.scrollHeight===document.documentElement.clientHeight',
    ),
  );
  const card = await evaluate(
    mobile,
    '(()=>{const r=document.querySelector("[data-play-map=east-campus]").getBoundingClientRect();return {width:r.width,height:r.height};})()',
  );
  assert(
    card.width > 150 && card.height > 80,
    'touch map choices remain readable after stage scaling',
  );
  await screenshot(mobile, 'east-selector-touch-landscape');
  await click(mobile, '[data-play-map=east-campus]');
  await until(mobile, 'document.querySelector("#game-load-status").dataset.state === "ready"');
  await click(mobile, '[data-map-close]');
  await consent(mobile);
  await click(mobile, '#start');
  await until(
    mobile,
    'document.querySelector("#app").dataset.phase === "active" && document.querySelector(".explore-loader").hidden',
  );
  await attachScene(mobile);
  if (await evaluate(mobile, 'document.querySelector("#tutorial-skip").checkVisibility()'))
    await click(mobile, '#tutorial-skip');
  assert.equal(await evaluate(mobile, 'document.documentElement.dataset.touch'), 'true');
  const before = await evaluate(mobile, '({...testScene.position})');
  await touchDrag(mobile, '.touch-stick', 25, 0);
  const after = await evaluate(mobile, '({...testScene.position})');
  assert(
    Math.hypot(after.x - before.x, after.y - before.y) > 1,
    'the real touch movement control moves the player',
  );
  await screenshot(mobile, 'east-exploration-touch-landscape');
  await abandon(mobile);
  pass('Landscape touch simulation: east-campus selector, exploration and movement controls');
}
async function verifyEastCampusFlow() {
  const chapters = ['siyuan-code', 'siyuan-key', 'soothe-monster'];
  const page = await newPage('eaststory', { chapters: chapters.slice(0, 2) });
  await attachScene(page);
  await click(page, '#v19-map-open');
  assert.equal(
    await evaluate(page, 'document.querySelector("[data-play-map=east-campus]").disabled'),
    true,
  );
  assert(
    (
      await evaluate(
        page,
        'document.querySelector("[data-play-map=east-campus] small").textContent',
      )
    ).includes('2/3'),
  );
  await screenshot(page, 'east-locked-two-chapters');
  await click(page, '[data-map-close]');
  await consent(page);
  await click(page, '#start');
  await until(
    page,
    'document.querySelector("#app").dataset.phase === "active" && document.querySelector(".explore-loader").hidden',
  );
  if (await evaluate(page, 'document.querySelector("#tutorial-skip").checkVisibility()'))
    await click(page, '#tutorial-skip');
  await searchEvidence(page, 'soothe-charm');
  await searchEvidence(page, 'complete-record');
  const addValue =
    '(()=>{const {inventory,controller}=testScene.services;const raidId=controller.getView().raidId;for(let i=0;i<4;i++)inventory.addLoot({instanceId:raidId+":east-value:"+i,itemId:"gpa-charm",origin:{kind:"raid-loot",obtainedInRaidId:raidId}});})()';
  await evaluate(page, addValue);
  await standAt(page, geometry.spawn, 0);
  await interact(page);
  await until(
    page,
    'document.querySelector("#app").dataset.phase === "success" && document.querySelector("#story-dialog").open',
  );
  await click(page, '#story-skip');
  await until(page, '!!document.querySelector("[data-chapter-story=soothe-monster]")');
  await click(page, '#next');
  await click(page, '#v19-map-open');
  await until(page, '!document.querySelector("[data-play-map=east-campus]").disabled');
  for (const [width, height] of [
    [1280, 720],
    [1440, 900],
    [1024, 576],
  ]) {
    await command(
      'Emulation.setDeviceMetricsOverride',
      { width, height, deviceScaleFactor: 1, mobile: false },
      page.id,
    );
    assert(
      await evaluate(
        page,
        'document.documentElement.scrollWidth===document.documentElement.clientWidth && document.documentElement.scrollHeight===document.documentElement.clientHeight',
      ),
    );
    const box = await evaluate(
      page,
      '(()=>{const b=document.querySelector("#map-select-dialog").getBoundingClientRect();return {x:b.x,y:b.y,right:b.right,bottom:b.bottom};})()',
    );
    assert(box.x >= 0 && box.y >= 0 && box.right <= width + 1 && box.bottom <= height + 1);
    await screenshot(page, 'east-selector-' + width);
  }
  const chooseEast = async (target) => {
    await click(target, '[data-play-map=east-campus]');
    await until(
      target,
      'document.querySelector("#game-load-status").dataset.state === "ready" && document.querySelector("#lobby-map-name").textContent === "东校区"',
    );
    await click(target, '[data-map-close]');
    await attachScene(target);
  };
  await chooseEast(page);
  await consent(page);
  await click(page, '#start');
  await until(
    page,
    'document.querySelector("#app").dataset.phase === "active" && document.querySelector(".explore-loader").hidden',
  );
  assert.equal(await evaluate(page, 'testScene.searchPoints.length'), 11);
  assert.equal(await evaluate(page, 'testScene.storyMarkers().length'), 0);
  const point = await evaluate(page, 'testScene.searchPoints.find(p=>p.tier==="normal")');
  await standAt(page, point);
  await interact(page, 2300);
  await until(page, 'testScene.search.isOpened(' + JSON.stringify(point.id) + ')');
  await screenshot(page, 'east-solo-exploration');
  await evaluate(page, addValue);
  await standAt(page, { x: 2100, y: 4890 }, 0);
  await interact(page);
  await until(page, 'document.querySelector("#app").dataset.phase === "success"');
  assert.equal(
    await evaluate(page, 'testScene.services.controller.getView().result.questComplete'),
    false,
  );
  await screenshot(page, 'east-solo-settlement');
  await click(page, '#next');
  await command('Page.reload', {}, page.id);
  await until(page, 'document.querySelector("#game-load-status")?.dataset.state === "ready"');
  await click(page, '#v19-map-open');
  await chooseEast(page);
  pass(
    'Third chapter interactions, ending-gated unlock, east solo search/extraction, reload persistence, and three desktop selector sizes',
  );
  const guest = await newPage('eastguest', { chapters });
  const locked = await newPage('eastlocked');
  await click(page, '#mode-room');
  await until(page, '!document.querySelector("#network-create").disabled');
  await click(page, '#network-create');
  await until(page, '/^[0-9]{6}$/.test(document.querySelector("#room-state-title").textContent)');
  const code = await evaluate(page, 'document.querySelector("#room-state-title").textContent');
  for (const other of [locked, guest]) {
    await click(other, '#mode-room');
    await until(other, '!document.querySelector("#network-join").disabled');
    await evaluate(other, 'document.querySelector("#network-room").value=' + JSON.stringify(code));
    await click(other, '#network-join');
    if (other === locked)
      await until(
        other,
        'document.querySelector("#network-status").textContent.includes("三个剧情")',
      );
  }
  await until(
    guest,
    'document.querySelector("#network-map-name").textContent.includes("东校区") && document.querySelector("#game-load-status").dataset.state === "ready"',
  );
  await consent(page);
  await consent(guest);
  await click(guest, '#network-ready');
  await until(page, '!document.querySelector("#network-start").disabled');
  await screenshot(page, 'east-room-ready');
  await click(page, '#network-start');
  for (const member of [page, guest]) {
    await until(
      member,
      'document.querySelector("#app").dataset.phase === "active" && document.querySelector(".explore-loader").hidden',
    );
    await attachScene(member);
    if (await evaluate(member, 'document.querySelector("#tutorial-skip").checkVisibility()'))
      await click(member, '#tutorial-skip');
    await evaluate(
      member,
      'testScene.services.controller.activateInvulnerability(120000);testScene.combat.enemies=[];testScene.combat.updateSpawns=()=>[]',
    );
  }
  assert.equal(
    await evaluate(page, 'testScene.services.network.getRoomState().mapId'),
    'east-campus',
  );
  assert.deepEqual(
    await evaluate(page, 'testScene.searchPoints.map(p=>[p.id,p.x,p.y])'),
    await evaluate(guest, 'testScene.searchPoints.map(p=>[p.id,p.x,p.y])'),
  );
  const before = await evaluate(page, '({...testScene.position})');
  await move(page, 550);
  await delay(250);
  const after = await evaluate(page, '({...testScene.position})');
  assert(Math.hypot(after.x - before.x, after.y - before.y) > 10);
  const selfId = await evaluate(page, 'testScene.services.network.getPlayerId()');
  assert(await evaluate(guest, 'testScene.teammates.has(' + JSON.stringify(selfId) + ')'));
  await screenshot(guest, 'east-room-teammates');
  const shared = await evaluate(
    page,
    'testScene.searchPoints.filter(p=>p.tier==="normal").sort((a,b)=>Math.hypot(a.x-testScene.position.x,a.y-testScene.position.y)-Math.hypot(b.x-testScene.position.x,b.y-testScene.position.y))[0]',
  );
  const standing = { x: shared.x, y: shared.y + 35 };
  await navigateEast(page, standing, shared);
  await interact(page, 2500);
  await until(
    page,
    'testScene.services.inventory.getCarriedItems().some(i=>i.instanceId.endsWith(' +
      JSON.stringify(':' + shared.id) +
      '))',
  );
  await until(guest, 'testScene.search.isOpened(' + JSON.stringify(shared.id) + ')');
  assert.equal(
    await evaluate(
      guest,
      'testScene.services.inventory.getCarriedItems().some(i=>i.instanceId.endsWith(' +
        JSON.stringify(':' + shared.id) +
        '))',
    ),
    false,
  );
  await screenshot(page, 'east-room-shared-search');
  for (const member of [page, guest]) {
    await evaluate(member, addValue);
    await navigateEast(member, { x: 2100, y: 4890 });
    await interact(member);
    await until(member, 'document.querySelector("#app").dataset.phase === "success"');
    await screenshot(member, 'east-room-settlement-' + member.name);
  }
  for (const member of [page, guest]) await click(member, '#next');
  pass(
    'Unlocked duo loads east campus, synchronizes movement, collects a server-confirmed shared chest once, and extracts successfully; an incomplete account is rejected',
  );
  await verifyEastTouchFlow();
}

try {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (server.exitCode !== null) throw new Error(logs);
    try {
      if ((await fetch(`${origin}/health`)).ok) break;
    } catch {
      /* starting */
    }
    await delay(100);
  }
  browser = spawn(
    executable,
    [
      '--headless=new',
      '--no-first-run',
      '--no-default-browser-check',
      '--autoplay-policy=no-user-gesture-required',
      '--remote-debugging-port=0',
      `--user-data-dir=${join(directory, 'profile')}`,
      'about:blank',
    ],
    { windowsHide: true, stdio: 'ignore' },
  );
  let debuggerPort;
  for (let attempt = 0; attempt < 100; attempt++) {
    try {
      debuggerPort = (await readFile(join(directory, 'profile/DevToolsActivePort'), 'utf8')).split(
        '\n',
      )[0];
      break;
    } catch {
      await delay(100);
    }
  }
  assert(debuggerPort, 'headless browser started');
  const version = await (await fetch(`http://127.0.0.1:${debuggerPort}/json/version`)).json();
  socket = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((done) => socket.addEventListener('open', done, { once: true }));
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    if (message.id && pending.has(message.id)) {
      const request = pending.get(message.id);
      pending.delete(message.id);
      clearTimeout(request.timer);
      if (message.error) request.reject(new Error(JSON.stringify(message.error)));
      else request.done(message.result);
    }
    const page = pages.get(message.sessionId);
    if (!page) return;
    if (message.method === 'Runtime.exceptionThrown')
      page.errors.push(message.params.exceptionDetails);
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error')
      console.error(
        'BROWSER',
        page.name,
        message.params.args.map((arg) => arg.description ?? arg.value),
      );
    if (message.method === 'Page.javascriptDialogOpening')
      void command('Page.handleJavaScriptDialog', { accept: true }, page.id);
    if (message.method === 'Fetch.requestPaused')
      void command(
        'Fetch.failRequest',
        { requestId: message.params.requestId, errorReason: 'Failed' },
        page.id,
      );
    if (message.method === 'Network.webSocketFrameReceived') {
      try {
        page.frames.push(JSON.parse(message.params.response.payloadData));
      } catch {
        /* non-game frame */
      }
    }
  });

  if (investigationsOnly) {
    await verifyInvestigationFlow();
  } else if (teachingSportsRecoveryOnly) {
    await verifyTeachingSportsRecoveryFlow();
  } else if (teachingSportsOnly) {
    await verifyTeachingSportsFlow();
  } else if (eastRecoveryOnly) {
    await verifyEastRecoveryFlow();
  } else if (eastOnly) {
    await verifyEastCampusFlow();
  } else if (lobbySkinOnly) {
    const page = await newPage('lobbyskin', { currency: 1376 });
    assert.equal(
      await evaluate(page, 'document.querySelector("#mail-unread-badge").textContent'),
      '1',
    );
    await click(page, '[data-lobby-tab="mail"]');
    await until(page, 'document.querySelector(".campaign-mail-item") !== null');
    assert.equal(
      await evaluate(page, 'document.querySelector(".campaign-mail-item .mail-body").textContent'),
      '亲爱的探险者：\n\n欢迎来到《交大摸金录 · 思源密码》。\n从这一刻起，你已正式获得“思源探秘者”资格。校园里的建筑、碑刻、门牌与角落，都可能藏着未被发现的线索；而你要做的，是循着蛛丝马迹，解开属于交大的“思源密码”。',
    );
    await click(page, '[data-campaign-mail-claim="siyuan-explorer-welcome-2026"]');
    await until(
      page,
      'document.querySelector("#lobby-currency").textContent === "2376" && document.querySelector("[data-campaign-mail-claim=siyuan-explorer-welcome-2026]").textContent === "已领取"',
    );
    await click(page, '[data-lobby-panel="mail"] .v19-back-button');
    assert.equal(
      await evaluate(page, 'document.querySelector("#lobby-canvas").dataset.playerSkin'),
      'school-uniform',
    );
    assert.equal(
      await evaluate(page, 'document.querySelector("#lobby-player-avatar").hidden'),
      true,
    );

    await click(page, '#v19-skin-open');
    await click(page, '#v19-skin-dialog [data-skin-action="red-trailblazer"]');
    await until(
      page,
      'document.querySelector("#v19-skin-dialog [data-skin-action=red-trailblazer]").textContent === "穿戴"',
    );
    await click(page, '#v19-skin-dialog [data-skin-action="red-trailblazer"]');
    await until(
      page,
      'document.querySelector("#lobby-player-avatar").src.includes("red-trailblazer-lobby.png") && !document.querySelector("#lobby-player-avatar").hidden',
    );
    await click(page, '#v19-skin-dialog [data-v19-close]');
    await screenshot(page, 'lobby-equipped-skin');
    await click(page, '#v19-skin-open');
    await click(page, '#v19-skin-dialog [data-skin-action="school-uniform"]');
    await until(
      page,
      'document.querySelector("#lobby-canvas").dataset.playerSkin === "school-uniform" && document.querySelector("#lobby-player-avatar").hidden',
    );
    pass(
      'New players receive the welcome mail and reward; the lobby avatar follows the equipped skin',
    );
  } else if (mallOnly) {
    const item = (instanceId, itemId) => ({
      instanceId,
      itemId,
      origin: { kind: 'raid-loot', obtainedInRaidId: 'test-extraction' },
    });
    const page = await newPage('mall', {
      warehouse: [
        item('badge-a', 'school-badge'),
        item('badge-b', 'school-badge'),
        item('medkit', 'portable-medkit'),
        item('bat', 'training-bat'),
      ],
    });
    await consent(page);
    await click(page, '#start');
    await until(page, 'document.querySelector("#app").dataset.phase === "active"');
    await evaluate(page, 'document.querySelector("#tutorial-skip").click()');
    await attachScene(page);
    await standAt(page, geometry.spawn, 0);
    await evaluate(
      page,
      `(() => {
      const { inventory, controller } = testScene.services;
      const raidId = controller.getView().raidId;
      for (let index = 0; index < 4; index++) {
        const result = inventory.addLoot({
          instanceId: 'extracted-charm-' + index,
          itemId: 'gpa-charm',
          origin: { kind: 'raid-loot', obtainedInRaidId: raidId },
        });
        if (!result.ok) throw new Error('Unable to add extraction test loot');
      }
    })()`,
    );
    await interact(page);
    await until(page, 'document.querySelector("#app").dataset.phase === "success"');
    await click(page, '#next');
    await click(page, '.v19-shop-bottom');
    await until(page, 'document.querySelector("#shop-buy-panel").checkVisibility()');
    await click(page, '[data-shop-mode="sell"]');
    await until(page, 'document.querySelector("#shop-sell-panel").checkVisibility()');
    assert.equal(
      await evaluate(page, 'document.querySelector("#shop-buy-panel").checkVisibility()'),
      false,
    );
    assert.equal(
      await evaluate(page, 'document.querySelectorAll("#shop-sell-list input").length'),
      7,
    );
    await click(page, '.shop-sell-card:has(input[value="badge-a"])');
    await click(page, '.shop-sell-card:has(input[value="medkit"])');
    assert.equal(
      await evaluate(page, 'document.querySelectorAll(".shop-sell-card input:checked").length'),
      2,
    );
    assert.equal(
      await evaluate(page, 'document.querySelectorAll(".shop-sell-card .shop-effect").length'),
      0,
    );
    await click(page, '#shop-sell');
    await until(page, 'document.querySelector("#confirm-message").textContent.includes("40 交子")');
    await click(page, '#confirm-cancel');
    await until(page, '!document.querySelector("#shop-sell").disabled');
    assert.equal(await evaluate(page, 'document.querySelector("#shop-balance").textContent'), '0');
    for (const [width, height] of [
      [1280, 720],
      [1440, 900],
      [1024, 576],
    ]) {
      await command(
        'Emulation.setDeviceMetricsOverride',
        { width, height, deviceScaleFactor: 1, mobile: false },
        page.id,
      );
      await evaluate(
        page,
        'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))',
      );
      const layout = await evaluate(
        page,
        `(() => {
        const box = document.querySelector('#shop-sell').getBoundingClientRect();
        const card = document.querySelector('.shop-sell-card').getBoundingClientRect();
        const root = document.documentElement;
        return {
          width: innerWidth, height: innerHeight, button: box.toJSON(), card: card.toJSON(),
          fits: box.left >= -1 && box.top >= -1 && box.right <= innerWidth + 1 && box.bottom <= innerHeight + 1,
          scroll: [root.scrollWidth, root.scrollHeight], client: [root.clientWidth, root.clientHeight],
        };
      })()`,
      );
      assert(layout.fits, JSON.stringify(layout));
      assert(Math.abs(layout.card.width - layout.card.height) <= 1, JSON.stringify(layout));
      assert.deepEqual(layout.scroll, layout.client, JSON.stringify(layout));
      if (width === 1280) await screenshot(page, 'shop-sell-1280');
    }
    await click(page, '#shop-sell');
    await click(page, '#confirm-ok');
    await until(
      page,
      'document.querySelector("#shop-sell-status").dataset.state === "success" && document.querySelector("#shop-balance").textContent === "40"',
    );
    assert.deepEqual(
      await evaluate(
        page,
        '[...document.querySelectorAll("#shop-sell-list input")].map(input => input.value)',
      ),
      [
        'badge-b',
        'extracted-charm-0',
        'extracted-charm-1',
        'extracted-charm-2',
        'extracted-charm-3',
      ],
    );
    await command('Page.reload', {}, page.id);
    await until(page, 'document.querySelector("#game-load-status")?.dataset.state === "ready"');
    if (await evaluate(page, 'document.querySelector("#prologue-skip")?.checkVisibility()'))
      await click(page, '#prologue-skip');
    await click(page, '#v19-loadout-open');
    await click(page, '[data-bp-nav="sell"]');
    await until(page, 'document.querySelector("#shop-sell-panel").checkVisibility()');
    await until(page, 'document.querySelector("#shop-balance").textContent === "40"');
    assert.deepEqual(
      await evaluate(
        page,
        '[...document.querySelectorAll("#shop-sell-list input")].map(input => input.value)',
      ),
      [
        'badge-b',
        'extracted-charm-0',
        'extracted-charm-1',
        'extracted-charm-2',
        'extracted-charm-3',
      ],
    );
    pass(
      'Extraction retains every instance without payout, shop and backpack sale entries work, sale filters weapons, cancels, persists and fits three desktop viewports',
    );
  } else if (spawningOnly) {
    await verifySpawningFlow();
  } else if (reflectiveFilterOnly) {
    await verifyReflectiveFilterFlow();
  } else if (medkitOnly) {
    await verifyMedkitFlow();
  } else if (helmetOnly) {
    await verifyHelmetFlow();
  } else if (silentCloakOnly) {
    await verifySilentCloakFlow();
  } else if (broomOnly) {
    await verifyBroomEffectFlow();
  } else if (rulerOnly) {
    await verifyRulerEffectFlow();
  } else if (catOnly) {
    await verifyCatFlow();
  } else if (quickNoteOnly) {
    await verifyQuickNoteFlow();
  } else if (compassOnly) {
    await verifyCompassFlow();
  } else if (detectorOnly) {
    await verifyDetectorFlow();
  } else if (chestsOnly) {
    await verifyChestTiersFlow();
  } else if (durabilityOnly) {
    await verifyWeaponDurabilityFlow();
  } else if (inventoryDragOnly) {
    await verifyInventoryDragFlow();
    await verifyHotbarRebindingFlow();
  } else if (hotbarOnly) {
    await verifyHotbarFlow();
    await verifyHotbarRebindingFlow();
  } else if (utilityEffectsOnly) {
    await verifyUtilityEffectsFlow();
    await verifyUtilityEffectsFlow('roller-skates');
    await verifyHealingFlow();
    await verifyHealingFlow('morning-coffee');
  } else if (healingOnly) {
    await verifyHealingFlow();
  } else if (steleOnly) {
    await verifySteleFlow();
  } else if (mapNavigationOnly) {
    await verifyMapNavigationFlow();
  } else if (controlsOnly) {
    await verifyControlsFlow();
  } else if (immersiveOnly) {
    await verifyImmersiveFlow();
  } else {
    if (!roomsOnly) {
      const upgraded = await newPage('upgraded', { legacyCache: true });
      await consent(upgraded);
      await click(upgraded, '#start');
      await until(
        upgraded,
        'document.querySelector("#app").dataset.phase === "active" && document.querySelector("#timer").textContent !== "10:00"',
      );
      assert(await evaluate(upgraded, marker), 'upgraded browser has a working minimap');
      await screenshot(upgraded, '08-cache-upgrade');
      await abandon(upgraded);
      await command('Target.disposeBrowserContext', {
        browserContextId: upgraded.browserContextId,
      });
      pass('Cached 128px sprites → new 176px release → solo launch without clearing browser data');
    }

    const host = await newPage('host', { currency: 1376 });
    assert.equal(await evaluate(host, 'document.querySelector("#start").disabled'), true);
    assert.equal(await evaluate(host, '!!document.querySelector("#room-panel")'), false);
    assert.equal(
      await evaluate(host, 'document.querySelector("#lobby-canvas").dataset.playerSkin'),
      'school-uniform',
      'the lobby background initially shows the default uniform',
    );
    assert.equal(
      await evaluate(host, 'document.querySelector("#lobby-player-avatar").hidden'),
      true,
      'the default uniform is not redundantly overlaid',
    );
    await screenshot(host, '01-lobby');
    await click(host, '.v19-shop-bottom');
    await click(host, '[data-shop-category="support"]');
    await until(
      host,
      '!document.querySelector("#shop-support").hidden && document.querySelector("#shop-weapons").hidden',
    );
    assert.equal(
      await evaluate(host, 'document.querySelectorAll("#shop-support [data-shop-item]").length'),
      12,
    );
    await click(host, '[data-shop-category="weapons"]');
    await until(
      host,
      '!document.querySelector("#shop-weapons").hidden && document.querySelector("#shop-support").hidden',
    );
    await click(host, '[data-shop-category="skins"]');
    await until(
      host,
      '!document.querySelector("#shop-skins").hidden && document.querySelector("#shop-weapons").hidden',
    );
    assert.equal(await evaluate(host, 'document.querySelectorAll("[data-skin-shop]").length'), 6);
    await screenshot(host, '37-shop-skins');
    await click(host, '#shop-skins [data-skin-action="red-trailblazer"]');
    await until(
      host,
      'document.querySelector("#shop-balance").textContent === "688" && document.querySelector("#shop-skins [data-skin-action=red-trailblazer]").textContent === "已拥有"',
    );
    await click(host, '.shop-back');
    await click(host, '#v19-skin-open');
    await until(host, 'document.querySelector("#v19-skin-dialog").open');
    assert.equal(
      await evaluate(
        host,
        'document.querySelectorAll("#v19-skin-dialog [data-skin-action]").length',
      ),
      7,
    );
    await click(host, '#v19-skin-dialog [data-skin-action="red-trailblazer"]');
    await until(host, 'document.querySelector("#wardrobe-status").textContent.includes("已穿上")');
    await click(host, '#v19-skin-dialog [data-skin-action="lavender-mage"]');
    await until(
      host,
      'document.querySelector("#v19-skin-dialog [data-skin-action=lavender-mage]").textContent === "穿戴"',
    );
    await until(
      host,
      'document.querySelector("#lobby-player-avatar").src.includes("lavender-mage-preview.png") && !document.querySelector("#lobby-player-avatar").hidden',
    );
    await screenshot(host, '34-wardrobe');
    await click(host, '#v19-skin-dialog [data-v19-close]');
    await click(host, '.v19-shop-bottom');
    await until(
      host,
      'document.querySelector("#shop-balance").textContent === "0" && document.querySelector("#shop-skins [data-skin-action=lavender-mage]").textContent === "已拥有"',
    );
    await click(host, '.shop-back');
    pass('Buy in the shop, equip and buy in the wardrobe, and share the wallet and ownership');
    await consent(host);
    if (!roomsOnly) {
      await click(host, '#start');
      await until(
        host,
        'document.querySelector("#app").dataset.phase === "active" && document.querySelector("#timer").textContent !== "10:00"',
      );
      const before = await evaluate(host, marker);
      assert(before, 'minimap initialized with player');
      await attachScene(host);
      const initialPosition = await evaluate(host, '({...testScene.position})');
      await move(host);
      await delay(300);
      const after = await evaluate(host, marker);
      assert(after, 'player-centred minimap remains visible');
      assert(
        await evaluate(host, `testScene.position.x > ${initialPosition.x} + 8`),
        'keyboard moves the player in the 3D world',
      );
      await screenshot(host, '02-single-game');
      await press(host, 'Tab', 'Tab', 9);
      await until(host, '!document.querySelector("#inventory-panel").hidden');
      await screenshot(host, '14-tab-inventory');
      await press(host, 'Escape', 'Escape', 27);
      await until(
        host,
        'document.querySelector("#inventory-panel").hidden && !document.querySelector("#raid-settings").open',
      );
      await press(host, 'Escape', 'Escape', 27);
      await until(host, 'document.querySelector("#raid-settings").open');
      await screenshot(host, '15-esc-settings');
      const settingsTime = await evaluate(host, 'document.querySelector("#timer").textContent');
      await delay(1100);
      assert.equal(
        await evaluate(host, 'document.querySelector("#timer").textContent'),
        settingsTime,
        'Esc settings pause the clock',
      );
      await click(host, '#hud-rules');
      const pausedTime = await evaluate(host, 'document.querySelector("#timer").textContent');
      await delay(1100);
      assert.equal(
        await evaluate(host, 'document.querySelector("#timer").textContent'),
        pausedTime,
        'rules pause the raid',
      );
      await click(host, '#close-rules');
      await press(host, 'Escape', 'Escape', 27);
      await until(host, '!document.querySelector("#raid-settings").open');
      await press(host, 'Tab', 'Tab', 9);
      await until(host, '!document.querySelector("#inventory-panel").hidden');
      await press(host, 'Tab', 'Tab', 9);
      await until(host, 'document.querySelector("#inventory-panel").hidden');
      pass(
        'Tab backpack and Esc settings retain their original panels, close order and pause rules',
      );
      const typingPosition = await evaluate(
        host,
        `(() => {
    const input = document.createElement('input'); input.id='browser-typing-probe';
    document.body.append(input); input.focus(); return {...testScene.position};
  })()`,
      );
      for (const [key, code, vk] of [
        ['w', 'KeyW', 87],
        ['e', 'KeyE', 69],
        ['q', 'KeyQ', 81],
        [' ', 'Space', 32],
        ['l', 'KeyL', 76],
        ['r', 'KeyR', 82],
        ['g', 'KeyG', 71],
        ['Escape', 'Escape', 27],
        ['Tab', 'Tab', 9],
      ])
        await press(host, key, code, vk);
      assert.deepEqual(
        await evaluate(host, '({...testScene.position})'),
        typingPosition,
        'typing never moves the player',
      );
      assert.equal(
        await evaluate(
          host,
          'testScene.lighting.enabled && testScene.lighting.spareBatteries === 2 && testScene.lighting.flareCount === 2 && testScene.combat.attackCooldown === 0 && document.querySelector("#inventory-panel").hidden && !document.querySelector("#raid-settings").open',
        ),
        true,
        'typing suppresses all gameplay and panel shortcuts',
      );
      await evaluate(host, 'document.querySelector("#browser-typing-probe").remove()');
      await click(host, '#tutorial-skip');
      await screenshot(host, '23-formal-entry');
      await command('Page.bringToFront', {}, host.id);
      await click(host, '#game-canvas canvas');
      await until(host, 'document.pointerLockElement === testScene.view.renderer.domElement');
      await press(host, 'Escape', 'Escape', 27);
      await until(
        host,
        '!document.pointerLockElement && document.querySelector("#raid-settings").open',
      );
      await press(host, 'Escape', 'Escape', 27);
      await until(host, '!document.querySelector("#raid-settings").open');
      // Chromium enforces a short recapture cooldown after native Esc unlock.
      await delay(1500);
      await click(host, '#game-canvas canvas');
      await until(host, 'document.pointerLockElement === testScene.view.renderer.domElement');
      await press(host, 'Tab', 'Tab', 9);
      await until(
        host,
        '!document.pointerLockElement && !document.querySelector("#inventory-panel").hidden',
      );
      await press(host, 'Escape', 'Escape', 27);
      await until(
        host,
        'document.querySelector("#inventory-panel").hidden && !document.querySelector("#raid-settings").open',
      );
      pass(
        'Pointer lock: Esc opens one settings panel, Tab releases capture, closing bag preserves panel order, clicking map recaptures',
      );
      await click(host, '#camera-overview');
      assert.equal(await evaluate(host, 'testScene.view.canOrbit()'), false);
      await delay(400);
      assert.equal(
        await evaluate(host, 'testScene.view.scene.fog'),
        null,
        'overview remains visible beyond night fog distance',
      );
      await screenshot(host, '16-formal-overview');
      await click(host, '#camera-overview');
      const cameraBefore = await evaluate(host, 'testScene.view.cameraInfo()');
      await evaluate(host, 'testScene.view.orbitCamera(140, -30); testScene.view.zoomCamera(120)');
      await delay(350);
      assert.notEqual(await evaluate(host, 'testScene.view.cameraInfo()'), cameraBefore);
      await click(host, '#camera-reset');
      await delay(350);
      assert.equal(await evaluate(host, 'testScene.view.cameraInfo()'), cameraBefore);
      await evaluate(
        host,
        `(() => {
    globalThis.lostExtension = testScene.view.renderer.getContext().getExtension('WEBGL_lose_context');
    if (!lostExtension) throw Error('Context loss extension unavailable');
    lostExtension.loseContext();
  })()`,
      );
      await until(host, 'testScene.contextLost && document.querySelector("#raid-settings").open');
      await click(host, '#resume-raid');
      await delay(300);
      assert.equal(
        await evaluate(host, 'testScene.services.controller.isPaused()'),
        true,
        'lost context cannot resume through a closed panel',
      );
      await evaluate(host, 'lostExtension.restoreContext()');
      await until(host, '!testScene.contextLost && document.querySelector("#raid-settings").open');
      assert.equal(await evaluate(host, 'testScene.services.controller.isPaused()'), true);
      await screenshot(host, '17-context-restored');
      await click(host, '#resume-raid');
      await until(host, '!testScene.services.controller.isPaused()');
      pass('Formal camera overview/reset and real WebGL context loss require manual resume');
      await abandon(host);
      await screenshot(host, '03-result');
      await click(host, '#next');
      await until(host, 'document.querySelector("#app").dataset.phase === "preparing"');
      pass(
        'Single player: consent → start → running timer → movement → pause → settlement → lobby',
      );

      await command(
        'Emulation.setDeviceMetricsOverride',
        { width: 900, height: 500, deviceScaleFactor: 1, mobile: false },
        host.id,
      );
      await delay(300);
      await click(host, '#start');
      await until(host, 'document.querySelector("#app").dataset.phase === "active"');
      await abandon(host);
      await click(host, '#next');
      await command(
        'Emulation.setDeviceMetricsOverride',
        { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false },
        host.id,
      );
      pass('Second solo round and short desktop window remain usable');
      await click(host, '#start');
      await until(
        host,
        'testScene.lastRaidId === testScene.services.controller.getView().raidId && testScene.searchPoints.length > 0',
      );
      assert.equal(
        await evaluate(
          host,
          `testScene.searchPoints.every(p => {
    const chest = testScene.view.chests.get(p.id);
    return Math.abs(chest.mesh.position.x*32-p.x)<0.001 && Math.abs(chest.mesh.position.z*32-p.y)<0.001;
  })`,
        ),
        true,
        'reused scene moves every chest mesh to the current round layout',
      );
      await evaluate(
        host,
        `(() => {
    const s = testScene;
    s.controls.pointer = undefined;
    globalThis.battleEnemy = s.combat.enemies.find(e => e.kind === 'patrol');
    globalThis.calmEnemy = s.combat.enemies.find(e => e.kind === 'hug');
    battleEnemy.position = {x:s.position.x,y:s.position.y-48};
    battleEnemy.home = {...battleEnemy.position}; battleEnemy.route = [{...battleEnemy.position}];
    battleEnemy.state = 'windup'; battleEnemy.timer = 10000; battleEnemy.wanders = false;
    s.combat.enemies = [battleEnemy]; s.clearInteractions();
  })()`,
      );
      await press(host, ' ', 'Space', 32);
      await until(host, 'battleEnemy.health < 70');
      await screenshot(host, '20-formal-combat');
      await evaluate(host, 'battleEnemy.timer=1; testScene.combat.invulnerability=0');
      await until(host, 'testScene.services.controller.getView().health < 100');
      await evaluate(
        host,
        `(() => {
    calmEnemy.position = {x:testScene.position.x,y:testScene.position.y-40};
    calmEnemy.state='request'; calmEnemy.timer=10000; calmEnemy.hugProgress=0;
    testScene.combat.enemies=[calmEnemy]; testScene.clearInteractions();
  })()`,
      );
      await command(
        'Input.dispatchKeyEvent',
        { type: 'keyDown', key: 'q', code: 'KeyQ', windowsVirtualKeyCode: 81 },
        host.id,
      );
      await until(host, 'calmEnemy.state === "calmed"');
      await command(
        'Input.dispatchKeyEvent',
        { type: 'keyUp', key: 'q', code: 'KeyQ', windowsVirtualKeyCode: 81 },
        host.id,
      );
      await screenshot(host, '21-formal-calming');
      await evaluate(host, 'testScene.services.controller.applyDamage(1000)');
      await until(host, 'document.querySelector("#app").dataset.phase === "failed"');
      await screenshot(host, '22-formal-failure');
      await click(host, '#next');
      await click(host, '#start');
      await until(host, 'document.querySelector("#app").dataset.phase === "active"');
      await command('Page.reload', {}, host.id);
      await until(
        host,
        'typeof globalThis.testScene === "undefined" && document.querySelector("#game-load-status")?.dataset.state === "ready"',
      );
      await attachScene(host);
      assert.equal(
        await evaluate(host, 'testScene.services.controller.getView().phase'),
        'preparing',
      );
      pass(
        'Formal combat: Space damages enemies, enemy windup hurts player, Q calms, death settles and active reload recovers',
      );

      const storyPage = await newPage('story');
      await consent(storyPage);
      await click(storyPage, '#start');
      await until(storyPage, 'document.querySelector("#app").dataset.phase === "active"');
      await click(storyPage, '#tutorial-skip');
      await attachScene(storyPage);
      assert.equal(
        await evaluate(storyPage, 'testScene.view.treeView.mesh.count'),
        198,
        'pixel trees are loaded in the formal scene',
      );
      await standAt(storyPage, geometry.stone, 65);
      await screenshot(storyPage, '10-minghu-stele-world');
      await interact(storyPage);
      assert.equal(
        await evaluate(storyPage, 'testScene.services.controller.getView().steleInvestigated'),
        false,
        'stele still requires this raid notebook',
      );
      await searchEvidence(storyPage, 'torn-notebook', '09-notebook-search');
      await until(storyPage, 'document.querySelector("#quest-count").textContent === "1 / 2"');
      const notebook = await evaluate(
        storyPage,
        'testScene.services.inventory.getCarriedItems().find(i => i.itemId === "torn-notebook")',
      );
      await click(storyPage, '#inventory [data-item-id="torn-notebook"] button:last-child');
      await click(storyPage, '#confirm-ok');
      await until(storyPage, `testScene.ground.has(${JSON.stringify(notebook.instanceId)})`);
      await screenshot(storyPage, '19-dropped-quest-item');
      await press(storyPage, 'Tab', 'Tab', 9);
      await interact(storyPage);
      await until(
        storyPage,
        `testScene.services.inventory.getCarriedItems().some(i => i.instanceId === ${JSON.stringify(notebook.instanceId)})`,
      );
      assert.deepEqual(
        await evaluate(
          storyPage,
          'testScene.services.inventory.getCarriedItems().find(i => i.itemId === "torn-notebook")',
        ),
        notebook,
        'drop/pickup preserves quest instance and raid provenance',
      );
      await standAt(storyPage, geometry.stone, 0);
      await interact(storyPage);
      await until(storyPage, 'document.querySelector("#story-dialog").open');
      assert(
        await evaluate(
          storyPage,
          'document.querySelector("#story-label").textContent.includes("石碑")',
        ),
      );
      await screenshot(storyPage, '10-stele-story');
      await click(storyPage, '#story-skip');
      await until(storyPage, 'document.querySelector("#quest-count").textContent === "2 / 2"');
      // Ordinary valuables only supply the extraction threshold; all story evidence
      // above and below is obtained through the actual world interactions.
      const addValuables = `(() => {
    const {inventory, controller} = testScene.services;
    const raidId = controller.getView().raidId;
    for (let i = 0; i < 2; i++) inventory.addLoot({instanceId: raidId + ':test-value:' + i, itemId: 'gpa-charm', origin: {kind:'raid-loot', obtainedInRaidId:raidId}});
  })()`;
      const finishChapter = async (expectedChapter, nextChapter) => {
        await evaluate(storyPage, addValuables);
        await standAt(storyPage, geometry.spawn, 0);
        await interact(storyPage);
        await until(
          storyPage,
          'document.querySelector("#app").dataset.phase === "success" && document.querySelector("#story-dialog").open',
        );
        assert.equal(
          await evaluate(storyPage, 'testScene.services.controller.getView().result.questComplete'),
          true,
        );
        assert.equal(
          await evaluate(
            storyPage,
            `document.querySelector('[data-chapter-story="${expectedChapter}"]') !== null`,
          ),
          false,
          'ending must close before chapter unlock',
        );
        await click(storyPage, '#story-skip');
        await until(
          storyPage,
          `!!document.querySelector('[data-chapter-story="${expectedChapter}"]')`,
        );
        await click(storyPage, '#next');
        await until(
          storyPage,
          `!!document.querySelector('#lobby-missions [data-chapter="${nextChapter}"]')`,
        );
      };
      await finishChapter('siyuan-code', 'siyuan-key');
      await click(storyPage, '[data-lobby-tab="warehouse"]');
      await click(storyPage, '.archive-story > summary');
      await click(storyPage, '[data-chapter-story="siyuan-code"]');
      await until(storyPage, 'document.querySelector("#story-dialog").open');
      await click(storyPage, '#story-skip');
      await click(storyPage, '[data-lobby-tab="prepare"]');
      await click(storyPage, '#start');
      await until(storyPage, 'document.querySelector("#app").dataset.phase === "active"');
      await searchEvidence(storyPage, 'marked-campus-map');
      await searchEvidence(storyPage, 'siyuan-key');
      await until(storyPage, 'document.querySelector("#quest-count").textContent === "2 / 2"');
      await finishChapter('siyuan-key', 'soothe-monster');
      await screenshot(storyPage, '11-chapter-three-unlocked');
      await click(storyPage, '#start');
      await until(storyPage, 'document.querySelector("#app").dataset.phase === "active"');
      await searchEvidence(storyPage, 'soothe-charm', '18-third-chapter-search');
      await searchEvidence(storyPage, 'complete-record');
      await until(storyPage, 'document.querySelector("#quest-count").textContent === "2 / 2"');
      await finishChapter('soothe-monster', 'soothe-monster');
      pass(
        'All three chapters: notebook/stele → map/key → charm/record → extraction → ending-gated cloud unlock and archive replay',
      );

      await click(storyPage, '.v19-shop-bottom');
      await click(storyPage, '[data-shop-mode="sell"]');
      assert.equal(
        await evaluate(storyPage, 'document.querySelector("#shop-balance").textContent'),
        '0',
        'settlement never adds currency',
      );
      const charms = await evaluate(
        storyPage,
        '[...document.querySelectorAll("#shop-sell-list label")].filter(row => row.textContent.includes("GPA 4.0 护符")).map(row => row.querySelector("input").value)',
      );
      assert.equal(charms.length, 6, 'all duplicate loot instances were stored');
      for (const id of charms.slice(0, 4))
        await click(storyPage, `#shop-sell-list input[value=${JSON.stringify(id)}]`);
      await click(storyPage, '#shop-sell');
      await click(storyPage, '#confirm-ok');
      await until(storyPage, 'document.querySelector("#shop-balance").textContent === "200"');
      await click(storyPage, '[data-shop-mode="buy"]');
      await click(storyPage, '[data-shop-category="support"]');
      const initialBalance = await evaluate(
        storyPage,
        'Number(document.querySelector("#shop-balance").textContent)',
      );
      assert.equal(initialBalance, 200, 'manual sale funded the shop');
      for (const itemId of ['bandage', 'yellow-bike', 'thick-down-jacket']) {
        await click(storyPage, `[data-shop-buy="${itemId}"]`);
        await until(
          storyPage,
          'document.querySelector("#shop-status").dataset.state === "success"',
        );
        await until(
          storyPage,
          `document.querySelector('[data-shop-item="${itemId}"] [data-shop-stock]').textContent === '1'`,
        );
      }
      const afterPurchase = initialBalance - 160;
      assert.equal(
        await evaluate(storyPage, 'Number(document.querySelector("#shop-balance").textContent)'),
        afterPurchase,
      );
      assert.equal(
        await evaluate(
          storyPage,
          'document.querySelector("[data-shop-buy=thick-down-jacket]").disabled',
        ),
        true,
      );
      await screenshot(storyPage, '12-shop-purchases');
      await command('Fetch.enable', { patterns: [{ urlPattern: '*/api/save' }] }, storyPage.id);
      await click(storyPage, '[data-shop-buy="bandage"]');
      await until(storyPage, 'document.querySelector("#shop-status").dataset.state === "error"');
      assert.equal(
        await evaluate(storyPage, 'Number(document.querySelector("#shop-balance").textContent)'),
        afterPurchase,
        'failed cloud save keeps balance',
      );
      assert.equal(
        await evaluate(
          storyPage,
          'document.querySelector("[data-shop-item=bandage] [data-shop-stock]").textContent',
        ),
        '1',
        'failed cloud save grants no item',
      );
      await command('Fetch.disable', {}, storyPage.id);
      await evaluate(
        storyPage,
        'document.querySelector("[data-shop-buy=bandage]").click(); document.querySelector("[data-shop-buy=bandage]").click()',
      );
      await until(storyPage, 'document.querySelector("#shop-status").dataset.state === "success"');
      assert.equal(
        await evaluate(storyPage, 'Number(document.querySelector("#shop-balance").textContent)'),
        afterPurchase - 10,
        'double click buys exactly one',
      );
      await command('Page.reload', {}, storyPage.id);
      await until(
        storyPage,
        'typeof globalThis.testScene === "undefined" && document.querySelector("#game-load-status")?.dataset.state === "ready"',
      );
      if (await evaluate(storyPage, 'document.querySelector("#prologue-skip").checkVisibility()'))
        await click(storyPage, '#prologue-skip');
      assert.equal(
        await evaluate(storyPage, 'document.querySelector("#story-dialog").open'),
        false,
        'completed third chapter does not reopen its ending on reload',
      );
      await click(storyPage, '[data-lobby-tab="shop"]');
      assert.equal(
        await evaluate(storyPage, 'Number(document.querySelector("#shop-balance").textContent)'),
        afterPurchase - 10,
        'wallet persists on reload',
      );
      assert.equal(
        await evaluate(
          storyPage,
          'document.querySelector("[data-shop-item=bandage] [data-shop-stock]").textContent',
        ),
        '2',
        'purchases persist on reload',
      );
      await click(storyPage, '#shop-prepare');
      await evaluate(
        storyPage,
        `document.querySelectorAll('#loadout input').forEach(input => { if (input.closest('label').textContent.match(/创可贴|小黄车|羽绒服/)) { input.checked = true; input.dispatchEvent(new Event('change')); } })`,
      );
      assert.equal(
        await evaluate(storyPage, 'document.querySelector("#loadout-slots").textContent'),
        '已选 6 / 6 格（含初始武器）',
      );
      await consent(storyPage);
      await click(storyPage, '#start');
      await until(storyPage, 'document.querySelector("#app").dataset.phase === "active"');
      await attachScene(storyPage);
      await click(storyPage, '#inventory [data-item-id="bandage"] button');
      assert.equal(
        await evaluate(
          storyPage,
          'testScene.services.inventory.getCarriedItems().filter(i => i.itemId === "bandage").length',
        ),
        2,
        'full health does not consume healing',
      );
      await evaluate(storyPage, 'testScene.services.controller.applyDamage(20)');
      await click(storyPage, '#inventory [data-item-id="bandage"] button');
      assert.equal(
        await evaluate(storyPage, 'testScene.services.controller.getView().health'),
        90,
        'purchased bandage heals',
      );
      await click(storyPage, '#inventory [data-item-id="yellow-bike"] button');
      assert.equal(
        await evaluate(storyPage, 'testScene.services.controller.getMoveSpeedMultiplier()'),
        1.3,
        'purchased bike applies speed',
      );
      await click(storyPage, '#inventory [data-item-id="thick-down-jacket"] button');
      await evaluate(storyPage, 'testScene.services.controller.applyDamage(20)');
      assert.equal(
        await evaluate(storyPage, 'testScene.services.controller.getView().health'),
        90,
        'purchased jacket shield absorbs damage',
      );
      await until(
        storyPage,
        '!document.querySelector("#inventory [data-item-id=yellow-bike]") && !document.querySelector("#inventory [data-item-id=thick-down-jacket]")',
      );
      await screenshot(storyPage, '13-purchased-items-used');
      await abandon(storyPage);
      pass(
        'Standalone shop: balance, all three purchases, insufficient funds, failed save rollback, duplicate click, cloud reload, carry-in, healing, speed and shield effects',
      );
    }

    await click(host, '.v19-teammate-one');
    await until(host, '!document.querySelector("#network-create").disabled');
    await screenshot(host, '38-room-entry');
    await click(host, '#network-create');
    await until(host, '/^[0-9]{6}$/.test(document.querySelector("#room-state-title").textContent)');
    const code = await evaluate(host, 'document.querySelector("#room-state-title").textContent');
    const guest = await newPage('guest');
    await click(guest, '#mode-room');
    await until(guest, '!document.querySelector("#network-join").disabled');
    await evaluate(guest, `document.querySelector('#network-room').value=${JSON.stringify(code)}`);
    await click(guest, '#network-join');
    await until(host, 'document.querySelector("#room-count").textContent.startsWith("2 /")');
    await consent(host);
    assert.equal(
      await evaluate(host, 'document.querySelector("#network-start").disabled'),
      true,
      'host waits for guest readiness',
    );
    await consent(guest);
    await click(guest, '#network-ready');
    await until(host, '!document.querySelector("#network-start").disabled');
    assert.equal(await evaluate(guest, 'document.querySelector("#room-settings").disabled'), true);
    await evaluate(
      host,
      `(() => { const select = document.querySelector('#network-capacity'); select.value = '2'; select.dispatchEvent(new Event('change')); })()`,
    );
    await until(guest, 'document.querySelector("#room-count").textContent === "2 / 2 人"');
    await until(host, 'document.querySelector("#network-start").disabled');
    await until(
      guest,
      'document.querySelector("#network-ready").getAttribute("aria-pressed") === "false"',
    );
    await evaluate(
      host,
      `(() => { const select = document.querySelector('#network-admission'); select.value = 'closed'; select.dispatchEvent(new Event('change')); })()`,
    );
    await until(guest, 'document.querySelector("#network-admission").value === "closed"');
    await until(host, '/ms/.test(document.querySelector("#network-quality").textContent)');
    await click(guest, '#network-ready');
    await until(host, '!document.querySelector("#network-start").disabled');
    pass(
      'Room rules: host-only capacity and admission, synchronized changes, readiness reset and live latency',
    );
    assert(
      await evaluate(
        host,
        `(() => { const box = document.querySelector('#network-start').getBoundingClientRect(); return box.top >= 0 && box.bottom <= innerHeight; })()`,
      ),
      'room launch button stays inside the desktop frame',
    );
    await screenshot(host, '04-room-ready');
    await click(host, '#network-start');
    for (const page of [host, guest])
      await until(
        page,
        'document.querySelector("#app").dataset.phase === "active" && document.querySelector("#room-page").hidden',
      );
    const hostId = host.frames.find((frame) => frame.type === 'welcome').playerId;
    for (const page of [host, guest]) {
      assert.equal(await evaluate(page, 'document.querySelector("#team-status").hidden'), false);
      assert.equal(await evaluate(page, 'document.querySelectorAll("#team-players li").length'), 2);
      assert.equal(await evaluate(page, 'document.querySelector("#room-settings").disabled'), true);
      await until(page, 'document.querySelector(".explore-loader").hidden');
      if (await evaluate(page, 'document.querySelector("#tutorial-skip").checkVisibility()'))
        await click(page, '#tutorial-skip');
      await attachScene(page);
      await until(
        page,
        'testScene.lastRaidId === testScene.services.controller.getView().raidId && testScene.view.teammates.size === 1',
      );
    }
    const chestLayout = 'testScene.searchPoints.map(({id,x,y}) => ({id,x,y}))';
    assert.deepEqual(
      await evaluate(host, chestLayout),
      await evaluate(guest, chestLayout),
      'room members render the same seeded chest layout',
    );
    const roomBefore = guest.frames.findLast(
      (frame) => frame.type === 'room-state' && frame.started,
    );
    const hostX = roomBefore.players.find((player) => player.playerId === hostId).position.x;
    await move(host);
    await delay(500);
    const roomAfter = guest.frames.findLast(
      (frame) => frame.type === 'room-state' && frame.started,
    );
    assert(
      roomAfter.players.find((player) => player.playerId === hostId).position.x > hostX,
      'peer receives actual server movement',
    );
    await screenshot(host, '05-room-game');
    // Place the test death within pickup range of the guest using the room's real positions.
    const guestPosition = roomAfter.players.find(
      (player) =>
        player.playerId === guest.frames.find((frame) => frame.type === 'welcome').playerId,
    ).position;
    const hostPosition = roomAfter.players.find((player) => player.playerId === hostId).position;
    if (Math.hypot(hostPosition.x - guestPosition.x, hostPosition.y - guestPosition.y) >= 55) {
      await evaluate(
        host,
        `(() => {
        const network = testScene.services.network;
        const goal = ${JSON.stringify(guestPosition)};
        return new Promise((done, reject) => {
          const interval = setInterval(() => {
            const current = network.getLocalPlayer().position;
            const x = goal.x - current.x, y = goal.y - current.y;
            if (Math.hypot(x, y) < 45) { clearInterval(interval); clearTimeout(timeout); done(); }
            else network.sendInput({ x, y }, 0);
          }, 70);
          const timeout = setTimeout(() => { clearInterval(interval); reject(Error('Relic test could not approach teammate')); }, 6000);
        });
      })()`,
      );
    }
    const guestId = guest.frames.find((frame) => frame.type === 'welcome').playerId;
    await evaluate(
      host,
      `(() => {
      const { controller, inventory } = testScene.services;
      const raidId = controller.getView().raidId;
      for (const itemId of ['school-badge', 'morning-coffee']) {
        const item = { instanceId: raidId + ':test:' + itemId, itemId,
          origin: { kind: 'raid-loot', obtainedInRaidId: raidId } };
        if (!inventory.addLoot(item).ok) throw Error('Could not seed test loot');
      }
      controller.applyDamage(1000);
    })()`,
    );
    await until(
      host,
      '!document.querySelector(".spectator-controls").hidden && !!testScene.frame().cameraTarget',
    );
    await until(host, 'document.querySelector("#app").dataset.phase === "failed"');
    assert.equal(
      await evaluate(
        host,
        `testScene.frame().cameraTarget === testScene.teammates.get(${JSON.stringify(guestId)}).position`,
      ),
      true,
    );
    await until(guest, 'testScene.teammates.size === 0 && testScene.view.teammates.size === 0');
    await command('Page.bringToFront', {}, guest.id);
    if (await evaluate(guest, 'document.querySelector("#raid-settings").open'))
      await press(guest, 'Escape', 'Escape', 27);
    await evaluate(guest, 'testScene.view.orbitCamera(95, 40); testScene.view.zoomCamera(500)');
    await until(
      host,
      'testScene.frame().camera?.yaw < -0.45 && testScene.frame().camera?.pitch > 0.4 && testScene.frame().camera?.distance > 8',
    );
    await until(host, 'testScene.view.cameraInfo().includes("缩放 8.2")');
    await click(guest, '#camera-overview');
    await until(
      host,
      'testScene.frame().camera?.overview && testScene.view.cameraInfo() === "镜头：区域总览"',
    );
    await click(guest, '#camera-overview');
    await until(
      host,
      'testScene.frame().camera?.overview === false && testScene.view.cameraInfo().includes("缩放 8.2")',
    );
    const flashlight = await evaluate(guest, 'testScene.lighting.enabled');
    await press(guest, 'l', 'KeyL', 76);
    await until(
      host,
      `testScene.frame().camera?.flashlight === ${!flashlight} && testScene.frame().night.flashlight === ${!flashlight}`,
    );
    await press(guest, 'l', 'KeyL', 76);
    await screenshot(host, '39-spectator');
    await until(guest, '!!testScene.nearbyRelic()');
    await press(guest, 'e', 'KeyE', 69);
    await until(guest, 'document.querySelector("dialog[aria-label=队友遗物箱]").open');
    await screenshot(guest, '35-relic-chest');
    await click(guest, 'dialog[aria-label=队友遗物箱] .relic-slots button:first-child');
    await until(
      guest,
      'testScene.services.inventory.getCarriedItems().some((item) => item.itemId === "school-badge")',
    );
    await until(
      guest,
      'document.querySelectorAll("dialog[aria-label=队友遗物箱] .relic-slots button").length === 1',
    );
    await click(guest, 'dialog[aria-label=队友遗物箱] header button');
    await click(host, '.spectator-controls button:last-child');
    await click(host, '#next');
    await until(host, '!document.querySelector("#room-page").hidden');
    assert.equal(
      await evaluate(host, 'document.querySelector("#network-start").disabled'),
      true,
      'wait for remaining player to finish',
    );
    await abandon(guest);
    await click(guest, '#next');
    await until(guest, '!document.querySelector("#network-ready").disabled');
    await click(guest, '#network-ready');
    await until(host, '!document.querySelector("#network-start").disabled');
    await click(host, '#network-start');
    for (const page of [host, guest])
      await until(
        page,
        'document.querySelector("#app").dataset.phase === "active" && document.querySelector(".explore-loader").hidden',
      );
    await abandon(host);
    await abandon(guest);
    await click(host, '#next');
    await click(guest, '#next');
    await click(host, '.room-transfer');
    await click(host, '#confirm-ok');
    await until(guest, '!document.querySelector("#network-start").hidden');
    await until(host, '!document.querySelector("#network-ready").hidden');
    pass('Host transfer updates permissions in both browsers');
    await click(host, '#network-leave');
    await click(host, '#close-room');
    await click(host, '#mode-solo');
    await click(host, '#start');
    await until(host, 'document.querySelector("#app").dataset.phase === "active"');
    await until(host, 'document.querySelector(".explore-loader").hidden');
    await abandon(host);
    pass(
      'Two accounts: join → ready → start together → sync movement → finish → next round → return to solo',
    );
    pass(
      'Online death: mirror a surviving teammate’s camera and flashlight, and allow selective relic pickup',
    );

    const mobile = await newPage('mobile', { mobile: true });
    await consent(mobile);
    await click(mobile, '#start');
    await until(
      mobile,
      'document.querySelector("#app").dataset.phase === "active" && document.querySelector("#timer").textContent !== "10:00"',
    );
    assert.equal(await evaluate(mobile, 'document.documentElement.dataset.touch'), 'true');
    assert(await evaluate(mobile, 'document.querySelector("#game-canvas").clientHeight > 100'));
    await until(mobile, 'document.querySelector(".explore-loader").hidden');
    await click(mobile, '#tutorial-skip');
    await attachScene(mobile);
    const mobileCamera = await evaluate(mobile, 'testScene.view.cameraInfo()');
    const mobilePosition = await evaluate(mobile, '({...testScene.position})');
    await touchDrag(mobile, '.touch-stick', 24, 0);
    const mobileMoved = await evaluate(mobile, '({...testScene.position})');
    assert(
      Math.hypot(mobileMoved.x - mobilePosition.x, mobileMoved.y - mobilePosition.y) > 5,
      'mobile stick moves the player',
    );
    assert.equal(
      await evaluate(mobile, 'testScene.view.cameraInfo()'),
      mobileCamera,
      'left joystick does not rotate camera',
    );
    await touchDrag(mobile, '.touch-aim', 15, 5);
    await touchDrag(mobile, '[data-touch-action="SPACE"]', 0, 0);
    assert.equal(
      await evaluate(mobile, 'testScene.view.cameraInfo()'),
      mobileCamera,
      'aim stick and attack do not rotate camera',
    );
    await touchDrag(mobile, '#game-canvas', 20, 40);
    assert.notEqual(
      await evaluate(mobile, 'testScene.view.cameraInfo()'),
      mobileCamera,
      'empty map drag rotates camera',
    );
    await screenshot(mobile, '06-mobile-game');
    pass(
      'Landscape touch device: landscape layout, movement and aim sticks, attack isolation and map camera drag',
    );

    const failed = await newPage('missing', { failAsset: true });
    await consent(failed);
    assert.equal(await evaluate(failed, 'document.querySelector("#start").disabled'), true);
    assert.equal(await evaluate(failed, 'document.querySelector("#reload-game").hidden'), false);
    assert.equal(
      await evaluate(failed, 'document.querySelector("#app").dataset.phase'),
      'preparing',
    );
    await screenshot(failed, '07-load-error');
    pass('Missing sprite: visible recovery action and no raid started');
  }

  const errors = [...pages.values()].flatMap((page) =>
    page.errors.map((error) => ({ page: page.name, error })),
  );
  assert.deepEqual(errors, [], 'no uncaught browser exceptions');
  await writeFile(
    join(directory, 'result.json'),
    JSON.stringify({ origin, passed, errors }, null, 2),
  );
  console.log(`Browser verification passed. Evidence: ${directory}`);
} catch (error) {
  for (const page of pages.values()) {
    await screenshot(page, `failure-${page.name}`).catch(() => {});
    console.error(page.name, JSON.stringify(page.errors));
  }
  throw error;
} finally {
  if (socket?.readyState === WebSocket.OPEN) {
    await command('Browser.close').catch(() => {});
    socket.close();
  }
  for (const request of pending.values()) clearTimeout(request.timer);
  browser?.kill();
  server.kill();
  await writeFile(join(directory, 'server.log'), logs);
}
