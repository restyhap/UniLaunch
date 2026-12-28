#!/usr/bin/env node
/**
 * UniLaunch 浏览器端 E2E 冒烟测试（开发态示例数据 + localStorage）。
 *
 * 覆盖：分页与布局、搜索与启动反馈、文件夹、键盘导航与翻页、
 * 右键菜单 / 重命名 / 隐藏与撤销、拖放排序、设置抽屉与持久化。
 *
 * 依赖：本机已安装 Chrome / Chromium / Edge（playwright-core 不下载浏览器）。
 * 运行：npm run test:e2e
 * 指定浏览器：PLAYWRIGHT_CHROME_PATH=/path/to/chrome npm run test:e2e
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import process from 'node:process';
import { chromium } from 'playwright-core';

const PORT = 1420;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const STORAGE_KEY = 'unilaunch.preview.state.v1';

function delay(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function findChrome() {
  const fromEnv = process.env.PLAYWRIGHT_CHROME_PATH;
  if (fromEnv && existsSync(fromEnv)) {
    return fromEnv;
  }
  const candidates =
    process.platform === 'darwin'
      ? [
          '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
          '/Applications/Chromium.app/Contents/MacOS/Chromium',
          '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
        ]
      : process.platform === 'win32'
        ? [
            'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
            'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
            'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
          ]
        : [
            '/usr/bin/google-chrome',
            '/usr/bin/google-chrome-stable',
            '/usr/bin/chromium',
            '/usr/bin/chromium-browser',
          ];
  return candidates.find((candidate) => existsSync(candidate)) ?? null;
}

async function waitForServer(url, timeoutMs = 20000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok) {
        return;
      }
    } catch (error) {
      if (Date.now() - started >= timeoutMs) {
        throw error;
      }
    }
    await delay(200);
  }
  throw new Error(`等待开发服务器超时：${url}`);
}

function stopProcessTree(child) {
  if (!child || child.exitCode !== null) {
    return;
  }
  try {
    if (process.platform === 'win32') {
      spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      process.kill(-child.pid, 'SIGTERM');
    }
  } catch (error) {
    console.warn('停止开发服务器时出错（可能已自行退出）：', error instanceof Error ? error.message : error);
  }
}

async function waitForSettings(page, predicate, message) {
  await page.waitForFunction(
    ({ key, source }) => {
      const raw = window.localStorage.getItem(key);
      if (!raw) {
        return false;
      }
      try {
        const settings = JSON.parse(raw).settings;
        // eslint 不参与；这里用 Function 构造仅用于本地测试代码。
        const check = new Function('settings', `return (${source})(settings);`);
        return Boolean(check(settings));
      } catch {
        return false;
      }
    },
    { key: STORAGE_KEY, source: predicate.toString() },
    { timeout: 4000 },
  );
}

async function dragTile(page, sourceId, targetId, placement = 'center') {
  const source = page.locator(`[data-tile-id="${sourceId}"]`);
  const target = page.locator(`[data-tile-id="${targetId}"]`);
  // 等待上一轮实时预览的 FLIP 让位动画结束，避免按动画中的视觉坐标计算落点。
  await page.waitForFunction(() => {
    const slots = [...document.querySelectorAll('.pages-slide.is-active .tile-slot')];
    return slots.every((slot) =>
      slot.getAnimations().every((animation) => animation.playState !== 'running'),
    );
  });
  const sourceBox = await source.boundingBox();
  const targetBox = await target.boundingBox();
  if (!sourceBox || !targetBox) {
    throw new Error(`找不到拖动源/目标 ${sourceId} → ${targetId}`);
  }
  // center 稍偏右（仍在 30%–70% 中央合并区），避免文件夹按 50% 分界时浮点误差落到 before。
  const ratio = placement === 'left' ? 0.12 : placement === 'right' ? 0.88 : 0.62;
  const sx = sourceBox.x + sourceBox.width / 2;
  const sy = sourceBox.y + sourceBox.height / 2;
  const tx = targetBox.x + targetBox.width * ratio;
  const ty = targetBox.y + targetBox.height * 0.4;
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  await page.mouse.move(sx + 10, sy, { steps: 3 });
  await page.mouse.move(tx, ty, { steps: 8 });
  if (placement === 'center') {
    const sourceKind = await source.getAttribute('data-kind');
    if (sourceKind === 'app') {
      // 与 LaunchOS 的 dropActionHoverDelay 一致：中央合并需稳定停留 190ms。
      await page.locator(`.tile-slot.is-drop-combine [data-tile-id="${targetId}"]`).waitFor();
    }
  }
  await page.mouse.up();
}

async function main() {
  const executablePath = findChrome();
  if (!executablePath) {
    console.error('未找到 Chrome / Chromium。请安装浏览器，或设置 PLAYWRIGHT_CHROME_PATH 后重试。');
    process.exitCode = 2;
    return;
  }

  const server = spawn('npm', ['run', 'dev', '--', '--host', '127.0.0.1', '--port', String(PORT)], {
    cwd: process.cwd(),
    detached: process.platform !== 'win32',
    stdio: 'ignore',
    env: { ...process.env, BROWSER: 'none' },
  });

  let browser;
  try {
    await waitForServer(BASE_URL);
    browser = await chromium.launch({
      executablePath,
      headless: true,
      args: ['--no-first-run', '--disable-extensions'],
    });
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      locale: 'zh-CN',
      colorScheme: 'light',
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(`pageerror: ${String(error)}`));
    page.on('console', (message) => {
      if (message.type() === 'error') {
        errors.push(`console: ${message.text()}`);
      }
    });

    let checks = 0;
    const ok = (condition, message) => {
      assert.ok(condition, message);
      checks += 1;
    };

    // ------------------------------------------------------------------
    // 1. 首屏：8 列 × 6 行，每页 48，共 2 页
    // ------------------------------------------------------------------
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    const grid = page.locator('.pages-slide.is-active .launcher-grid');
    await grid.waitFor({ state: 'visible', timeout: 10000 });
    ok((await page.locator('.pages-slide.is-active .tile').count()) === 48, '首页应显示 8×6=48 个位置');
    ok((await page.locator('.page-dot').count()) === 2, '57 个示例应用在 8×6 下应分 2 页');
    const frost = await page.locator('.wallpaper-frost').evaluate((node) => {
      const style = getComputedStyle(node);
      const grain = document.querySelector('.wallpaper-grain');
      return {
        opacity: Number.parseFloat(style.opacity),
        hasMist: getComputedStyle(node, '::after').backgroundImage.includes('radial-gradient'),
        hasFrostTexture: getComputedStyle(node, '::before').backgroundImage.includes('data:image/svg+xml'),
        grainOpacity: grain ? Number.parseFloat(getComputedStyle(grain).opacity) : 0,
      };
    });
    ok(
      frost.opacity === 1 && frost.hasMist && frost.hasFrostTexture && frost.grainOpacity > 0,
      `默认透明磨砂应包含独立雾面亮度层与霜纹/颗粒质感（${JSON.stringify(frost)}）`,
    );
    const firstFrame = await page.evaluate(() => {
      const app = document.querySelector('.app');
      return {
        animatedGrids: document.querySelectorAll('.launcher-grid.animate-in').length,
        appOverflow: app ? getComputedStyle(app).overflow : '',
      };
    });
    ok(firstFrame.animatedGrids === 0, '分页网格首屏不应播放逐项/整页入场动画以免掉帧');
    ok(firstFrame.appOverflow === 'clip', '根容器应使用 overflow: clip，避免聚焦/拖拽造成横向偷滚');
    const notchSafe = await page.evaluate(() => {
      const app = document.querySelector('.app');
      const topbar = document.querySelector('.topbar');
      const field = document.querySelector('.search-field');
      if (!app || !topbar || !field) {
        return null;
      }
      const inlineSafe = app.style.getPropertyValue('--safe-top');
      const before = {
        barHeight: topbar.getBoundingClientRect().height,
        searchTop: field.getBoundingClientRect().top,
        inlineSafe,
      };
      app.style.setProperty('--safe-top', '38px');
      const barRect = topbar.getBoundingClientRect();
      const fieldRect = field.getBoundingClientRect();
      const after = {
        barHeight: barRect.height,
        searchTop: fieldRect.top,
        searchBottom: fieldRect.bottom,
      };
      if (inlineSafe) {
        app.style.setProperty('--safe-top', inlineSafe);
      } else {
        app.style.removeProperty('--safe-top');
      }
      return { before, after };
    });
    ok(
      notchSafe !== null &&
        notchSafe.before.inlineSafe.trim() === '0px' &&
        notchSafe.before.barHeight === 84 &&
        notchSafe.after.barHeight === 122 &&
        notchSafe.after.searchTop >= 38 &&
        notchSafe.after.searchBottom <= 122,
      `刘海安全区 38px 应使顶栏增高到 122px 并把搜索框完整移到刘海下方（${JSON.stringify(notchSafe)}）`,
    );
    const cols = await grid.evaluate((node) => getComputedStyle(node).getPropertyValue('--cols').trim());
    ok(cols === '8', `网格 --cols 应为 8（实际 ${cols}）`);
    ok(
      (await page.locator('[data-tile-id="demo-activity-monitor"] .tile-label').textContent()) ===
        '活动监视器',
      '中文设置下系统应用名称应本地化为中文（Activity Monitor → 活动监视器）',
    );
    const alignment = await page.evaluate(() => {
      const layer = document.querySelector('.pages-slide.is-active');
      const gridNode = layer?.querySelector('.launcher-grid');
      if (!layer || !gridNode) {
        return null;
      }
      const layerRect = layer.getBoundingClientRect();
      const gridRect = gridNode.getBoundingClientRect();
      const style = getComputedStyle(gridNode);
      return {
        layer: getComputedStyle(layer).alignItems,
        grid: style.alignContent,
        configuredHeight: parseFloat(style.getPropertyValue('--grid-height')),
        actualHeight: gridRect.height,
        topGap: gridRect.top - layerRect.top,
        bottomGap: layerRect.bottom - gridRect.bottom,
      };
    });
    ok(
      alignment !== null &&
        alignment.layer === 'center' &&
        alignment.grid === 'start' &&
        Math.abs(alignment.actualHeight - alignment.configuredHeight) <= 0.5,
      `分页网格应使用配置行数的固定高度并在应用块内顶部排列（${JSON.stringify(alignment)}）`,
    );
    ok(
      alignment !== null &&
        alignment.topGap > 0 &&
        Math.abs(alignment.topGap - alignment.bottomGap) <= 1,
      `配置高度的分页网格应在顶栏与底栏之间上下居中（top=${alignment?.topGap}, bottom=${alignment?.bottomGap}）`,
    );
    const clipping = await page.locator('.pages-view').evaluate((node) => {
      const style = getComputedStyle(node);
      return { overflow: style.overflow, clipPath: style.clipPath };
    });
    ok(
      clipping.overflow !== 'hidden' && clipping.clipPath.includes('-32px'),
      `分页容器应仅在水平方向裁剪，顶部留出悬停放大余量（overflow=${clipping.overflow}, clip=${clipping.clipPath}）`,
    );
    const figmaIcon = page.locator('[data-tile-id="demo-figma"] .tile-icon-wrap');
    const notionIcon = page.locator('[data-tile-id="demo-notion"] .tile-icon-wrap');
    await page.locator('[data-tile-id="demo-figma"]').hover();
    await page.waitForTimeout(170);
    const hoverMotion = await figmaIcon.evaluate((node) => {
      const style = getComputedStyle(node);
      const tile = node.closest('.tile');
      return {
        transform: style.transform,
        duration: style.transitionDuration,
        cursor: tile ? getComputedStyle(tile).cursor : null,
        outlineStyle: style.outlineStyle,
        outlineWidth: style.outlineWidth,
        outlineOffset: style.outlineOffset,
        boxShadow: style.boxShadow,
        iconSize: style.getPropertyValue('--icon-size').trim(),
      };
    });
    ok(
      hoverMotion.transform !== 'none' &&
        hoverMotion.duration.includes('0.13s') &&
        hoverMotion.cursor === 'default' &&
        hoverMotion.outlineStyle === 'solid' &&
        hoverMotion.outlineWidth === '2px',
      `悬停应快速放大、显示跟随悬停的焦点环且仅显示普通箭头（${JSON.stringify(hoverMotion)}）`,
    );
    const appIconSize = Number.parseFloat(hoverMotion.iconSize);
    const appRingOffset = Number.parseFloat(hoverMotion.outlineOffset);
    ok(
      Number.isFinite(appIconSize) &&
        appIconSize > 0 &&
        Number.isFinite(appRingOffset) &&
        Math.abs(appRingOffset - Math.round(5 - appIconSize / 12)) <= 0.5 &&
        hoverMotion.boxShadow.includes('inset'),
      `应用焦点环应按可见图标尺寸内缩（icon=${appIconSize}, offset=${hoverMotion.outlineOffset}, shadow=${hoverMotion.boxShadow}）`,
    );
    await page.locator('[data-tile-id="demo-notion"]').hover();
    await page.waitForTimeout(170);
    const switchedHover = await page.evaluate(() => {
      const read = (id) => {
        const tile = document.querySelector(`[data-tile-id="${id}"]`);
        const icon = tile?.querySelector('.tile-icon-wrap');
        return {
          transform: icon ? getComputedStyle(icon).transform : null,
          cursor: tile ? getComputedStyle(tile).cursor : null,
        };
      };
      return { figma: read('demo-figma'), notion: read('demo-notion') };
    });
    ok(
      switchedHover.notion.transform !== 'none' &&
        switchedHover.notion.transform !== 'matrix(1, 0, 0, 1, 0, 0)' &&
        (switchedHover.figma.transform === 'none' ||
          switchedHover.figma.transform === 'matrix(1, 0, 0, 1, 0, 0)') &&
        switchedHover.figma.cursor === 'default' &&
        switchedHover.notion.cursor === 'default',
      `指针从一个应用移到另一个应用后悬停动画应及时切换，悬停不出现手型光标（${JSON.stringify(switchedHover)}）`,
    );
    await page.mouse.move(10, 10);
    await page.waitForTimeout(60);
    const afterLeaveFocus = await page.evaluate(() => {
      const icon = document.querySelector('[data-tile-id="demo-figma"] .tile-icon-wrap');
      const active = document.activeElement;
      return {
        outlineStyle: icon ? getComputedStyle(icon).outlineStyle : null,
        keyboardNav: document.querySelector('.app')?.classList.contains('is-keyboard-nav') ?? false,
        activeIsTile: active?.classList.contains('tile') ?? false,
      };
    });
    ok(
      afterLeaveFocus.outlineStyle === 'none' && !afterLeaveFocus.keyboardNav,
      `鼠标移开应用后焦点环应立即消失，不残留在已点击应用上（${JSON.stringify(afterLeaveFocus)}）`,
    );

    // ------------------------------------------------------------------
    // 2. 搜索 + Enter 启动 + 使用计数落盘
    // ------------------------------------------------------------------
    await page.locator('.search-input').fill('fig');
    await page.locator('.search-view').waitFor();
    ok((await page.locator('.search-view .tile').count()) === 1, '搜索 fig 应仅命中 Figma');
    ok(
      ((await page.locator('.search-view .tile').first().getAttribute('aria-label')) ?? '').includes('Figma'),
      '搜索结果应为 Figma',
    );
    await page.keyboard.press('Enter');
    const launchIcon = page.locator('.tile-slot.is-launching .tile-icon-wrap').first();
    await launchIcon.waitFor({ timeout: 900 });
    const launchFeedback = await launchIcon.evaluate((node) => {
      const style = getComputedStyle(node);
      return { name: style.animationName, duration: style.animationDuration };
    });
    ok(
      launchFeedback.name.includes('launch-feedback') && Number.parseFloat(launchFeedback.duration) <= 0.2,
      `点击应用后应先播放一次短促的启动反馈动画（${JSON.stringify(launchFeedback)}）`,
    );
    await page.locator('.toast').filter({ hasText: '已启动「Figma」' }).waitFor();
    checks += 1;
    await waitForSettings(page, (s) => s.usage['demo-figma']?.count === 1, 'Figma 使用计数保存');
    ok(true, '启动后使用计数应写入持久化状态');


    // Esc 清空搜索，回到分页视图
    await page.keyboard.press('Escape');
    await page.locator('.pages-slide.is-active .launcher-grid').waitFor();
    ok((await page.locator('.search-view').count()) === 0, 'Esc 应清空搜索并返回分页视图');
    // 点击兜底：模拟浏览器/WebView 没有补发 click 事件，仅 pointerdown→pointerup 也应启动。
    await page.locator('[data-tile-id="demo-notes"]').evaluate((tile) => {
      const rect = tile.getBoundingClientRect();
      const base = {
        bubbles: true,
        cancelable: true,
        pointerId: 77,
        pointerType: 'mouse',
        button: 0,
        isPrimary: true,
        clientX: rect.left + rect.width / 2,
        clientY: rect.top + rect.height / 2,
      };
      tile.dispatchEvent(new PointerEvent('pointerdown', { ...base, buttons: 1 }));
      tile.dispatchEvent(new PointerEvent('pointerup', { ...base, buttons: 0 }));
    });
    await page.locator('.toast').filter({ hasText: '已启动「备忘录」' }).waitFor();
    ok(true, '即使 WebView 未补发 click 事件，pointerup 也应在同一应用上触发启动');

    // 搜索框默认聚焦时，单击应用图块应一次生效，且不把焦点从搜索框切走导致首次点击只聚焦。
    await page.locator('.search-input').focus();
    await page.locator('[data-tile-id="demo-calendar"]').click();
    await page.locator('.toast').filter({ hasText: '已启动「日历」' }).waitFor();
    await waitForSettings(page, (s) => s.usage['demo-calendar']?.count === 1, '日历单击一次即启动');
    const clickFocus = await page.evaluate(() => ({
      activeClass: document.activeElement?.className ?? '',
      usage: JSON.parse(window.localStorage.getItem('unilaunch.preview.state.v1') ?? '{}')?.settings?.usage?.['demo-calendar']?.count ?? 0,
    }));
    ok(
      clickFocus.activeClass.includes('search-input') && clickFocus.usage === 1,
      `搜索框聚焦时单击应用应一次启动且焦点不被图块抢走（${JSON.stringify(clickFocus)}）`,
    );

    // 拖动浮层 + Esc 取消：不改变顺序、不误启动、不隐藏窗口
    const orderBeforeCancel = await page
      .locator('.pages-slide.is-active .tile')
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-tile-id') ?? ''));
    const cancelBox = await page.locator('[data-tile-id="demo-notion"]').boundingBox();
    const cancelIconBox = await page
      .locator('[data-tile-id="demo-notion"] .tile-icon-wrap')
      .boundingBox();
    if (!cancelBox || !cancelIconBox) {
      throw new Error('找不到用于 Esc 取消拖动的 Notion 图块');
    }
    await page.mouse.move(cancelBox.x + cancelBox.width / 2, cancelBox.y + cancelBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(cancelBox.x + cancelBox.width / 2 + 14, cancelBox.y + cancelBox.height / 2, {
      steps: 3,
    });
    const dragGhost = page.locator('.drag-ghost');
    await page.locator('.drag-ghost-card').waitFor();
    ok(
      (await page.locator('.drag-ghost-label').textContent()) === 'Notion',
      '拖动开始后应出现跟随指针的图标浮层并显示应用名',
    );
    const dragCursor = await page.evaluate(() => {
      const app = document.querySelector('.app');
      const target = document.querySelector('[data-tile-id="demo-figma"]');
      return {
        dragging: app?.classList.contains('is-dragging-item') === true,
        appCursor: app ? getComputedStyle(app).cursor : null,
        otherTileCursor: target ? getComputedStyle(target).cursor : null,
      };
    });
    ok(
      dragCursor.dragging &&
        dragCursor.appCursor === 'grabbing' &&
        dragCursor.otherTileCursor === 'grabbing',
      `只有拖动开始后才显示抓取手型并覆盖整个界面（${JSON.stringify(dragCursor)}）`,
    );
    const ghostIconBox = await page.locator('.drag-ghost-icon').boundingBox();
    const expectedGhostCenterX = cancelIconBox.x + cancelIconBox.width / 2 + 14;
    const expectedGhostCenterY = cancelIconBox.y + cancelIconBox.height / 2;
    ok(
      ghostIconBox !== null &&
        Math.abs(ghostIconBox.x + ghostIconBox.width / 2 - expectedGhostCenterX) <= 1.5 &&
        Math.abs(ghostIconBox.y + ghostIconBox.height / 2 - expectedGhostCenterY) <= 1.5,
      `拖动浮层应保持源图标中心与抓取偏移，不向下偏移（ghost=${ghostIconBox?.x},${ghostIconBox?.y}）`,
    );
    await page.keyboard.press('Escape');
    await dragGhost.waitFor({ state: 'detached' });
    await page.mouse.up();
    await page.waitForFunction(() => !document.querySelector('.app')?.classList.contains('is-dragging-item'));
    const cursorAfterCancel = await page.evaluate(() => {
      const tile = document.querySelector('[data-tile-id="demo-notion"]');
      return tile ? getComputedStyle(tile).cursor : null;
    });
    ok(cursorAfterCancel === 'default', `取消拖动后光标应恢复普通箭头（实际 ${cursorAfterCancel}）`);
    const orderAfterCancel = await page
      .locator('.pages-slide.is-active .tile')
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-tile-id') ?? ''));
    ok(
      JSON.stringify(orderAfterCancel) === JSON.stringify(orderBeforeCancel) &&
        (await page.locator('.toast').filter({ hasText: '已启动「Notion」' }).count()) === 0,
      'Esc 应取消当前拖动且不改变顺序、不误启动应用',
    );

    // ------------------------------------------------------------------
    // 3. 自定义文件夹：默认平铺 → 拖到应用中央动态提示 → 默认名/命名 → 添加到文件夹 → 打开/返回
    // ------------------------------------------------------------------
    ok(
      (await page.locator('[data-tile-id^="folder:"]').count()) === 0 &&
        (await page.locator('.pages-slide.is-active .tile[data-kind="app"]').count()) === 48,
      '初始默认应全部平铺，不自动生成系统文件夹',
    );
    const initialOrder = await page
      .locator('.pages-slide.is-active .tile')
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-tile-id') ?? ''));
    const notionBox = await page.locator('[data-tile-id="demo-notion"]').boundingBox();
    const obsidianBox = await page.locator('[data-tile-id="demo-obsidian"]').boundingBox();
    if (!notionBox || !obsidianBox) {
      throw new Error('找不到 Notion / Obsidian 图块');
    }
    await page.mouse.move(notionBox.x + notionBox.width / 2, notionBox.y + notionBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(notionBox.x + notionBox.width / 2 + 12, notionBox.y + notionBox.height / 2, {
      steps: 3,
    });
    await page.mouse.move(obsidianBox.x + obsidianBox.width / 2, obsidianBox.y + obsidianBox.height * 0.4, {
      steps: 2,
    });
    ok(
      (await page.locator('.tile-slot.is-drop-combine').count()) === 0,
      '刚进入应用中央时应先按最近一侧排序，不能立即吸附新建文件夹',
    );
    const combineHint = page.locator('.tile-slot.is-drop-combine .drop-combine-hint');
    await combineHint.waitFor();
    ok(
      (await combineHint.textContent())?.includes('新建文件夹') ?? false,
      '拖到另一个应用图标中央时应动态显示「新建文件夹」效果',
    );
    await page.mouse.up();
    await page.locator('.modal-card').waitFor();
    const folderNameInput = page.locator('.text-input[aria-label="文件夹名称"]');
    ok(
      (await folderNameInput.inputValue()) === '效率办公',
      '新建文件夹弹窗应按应用类别预填默认名称「效率办公」',
    );
    ok(
      (await page.locator('.modal-desc').textContent())?.includes('不会移动应用或修改系统布局') ?? false,
      '弹窗应明确分组只在本程序内生效',
    );
    await folderNameInput.fill('效率办公');
    await page.getByRole('button', { name: '创建文件夹' }).click();
    await page.locator('.modal-card').waitFor({ state: 'detached' });
    await page.locator('.toast').filter({ hasText: '已创建文件夹「效率办公」' }).waitFor();
    const customFolderTile = page.locator('.pages-slide.is-active .tile[data-kind="folder"]').filter({
      hasText: '效率办公',
    });
    await customFolderTile.waitFor();
    ok(
      (await page.locator('[data-tile-id="demo-notion"]').count()) === 0 &&
        (await page.locator('[data-tile-id="demo-obsidian"]').count()) === 0,
      '创建文件夹后两个应用应从顶层平铺中收起',
    );
    const readFocusRing = async (tileLocator) => {
      await tileLocator.hover();
      await page.waitForTimeout(150);
      return tileLocator.locator('.tile-icon-wrap').evaluate((node) => {
        const style = getComputedStyle(node);
        return {
          iconSize: Number.parseFloat(style.getPropertyValue('--icon-size')),
          outlineOffset: Number.parseFloat(style.outlineOffset),
          outlineStyle: style.outlineStyle,
        };
      });
    };
    const firstAppOnPage = page.locator('.pages-slide.is-active .tile[data-kind="app"]').first();
    const focusRingFit = {
      folder: await readFocusRing(customFolderTile),
      app: await readFocusRing(firstAppOnPage),
    };
    ok(
      focusRingFit.folder.outlineStyle === 'solid' &&
        focusRingFit.app.outlineStyle === 'solid' &&
        Math.abs(focusRingFit.folder.outlineOffset - 5) < 0.05 &&
        focusRingFit.app.outlineOffset < focusRingFit.folder.outlineOffset &&
        Math.abs(
          focusRingFit.folder.outlineOffset -
            focusRingFit.app.outlineOffset -
            focusRingFit.app.iconSize / 12,
        ) <= 0.75,
      `文件夹焦点环保持原尺寸，应用焦点环应适配缩小一圈（${JSON.stringify(focusRingFit)}）`,
    );

    // 拖第三个应用到已有自定义文件夹
    const customFolderId = await customFolderTile.getAttribute('data-tile-id');
    if (!customFolderId) {
      throw new Error('自定义文件夹缺少 data-tile-id');
    }
    await dragTile(page, 'demo-linear', customFolderId, 'center');
    await page.locator('.toast').filter({ hasText: '添加到文件夹「效率办公」' }).waitFor();
    ok(true, '拖到已有文件夹上应把应用加入该文件夹');

    // 自定义文件夹本身也应能拖动改变排序（向右拖过自身成员 token 后仍必须真正换位）
    const orderBeforeFolderMove = await page
      .locator('.pages-slide.is-active .tile')
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-tile-id') ?? ''));
    const folderIndexBefore = orderBeforeFolderMove.indexOf(customFolderId);
    const raycastIndexBefore = orderBeforeFolderMove.indexOf('demo-raycast');
    if (folderIndexBefore < 0 || raycastIndexBefore < 0 || folderIndexBefore >= raycastIndexBefore) {
      throw new Error(
        `预期自定义文件夹初始在 Raycast 之前（folder=${folderIndexBefore}, raycast=${raycastIndexBefore}）`,
      );
    }
    await dragTile(page, customFolderId, 'demo-raycast', 'center');
    await waitForSettings(
      page,
      (s) =>
        Array.isArray(s.customOrder) &&
        s.customOrder.some((token) => typeof token === 'string' && token.startsWith('custom:')),
      '文件夹拖动后写入自定义顺序 token',
    );
    await delay(120);
    const reordered = await page.locator('.pages-slide.is-active .tile').evaluateAll(
      (nodes, folderId) => {
        const ids = nodes.map((node) => node.getAttribute('data-tile-id') ?? '');
        return { folder: ids.indexOf(folderId), raycast: ids.indexOf('demo-raycast') };
      },
      customFolderId,
    );
    ok(
      reordered.raycast >= 0 &&
        reordered.folder === reordered.raycast + 1 &&
        reordered.folder > folderIndexBefore,
      `自定义文件夹应能向右拖到 Raycast 之后真正换位（before=${folderIndexBefore}, after=${reordered.folder}, raycast=${reordered.raycast}）`,
    );

    await customFolderTile.click();
    await page.locator('.folder-modal-card').waitFor();
    const openFolderAnimation = await page.evaluate(() => {
      const card = document.querySelector('.folder-modal-card');
      const animations = card?.getAnimations() ?? [];
      const frames = animations[0]?.effect?.getKeyframes?.() ?? [];
      return { count: animations.length, firstTransform: String(frames[0]?.transform ?? '') };
    });
    ok(
      openFolderAnimation.count > 0 &&
        openFolderAnimation.firstTransform.includes('translate3d') &&
        openFolderAnimation.firstTransform.includes('scale'),
      `文件夹弹窗应从源图标位置 FLIP 放大展开（${JSON.stringify(openFolderAnimation)}）`,
    );
    await page.waitForTimeout(320);
    ok(
      (await page.locator('.folder-modal-card .tile').count()) === 3 &&
        (await page.locator('.folder-modal-layer').count()) === 1,
      '点击文件夹应弹出弹窗并包含 Notion、Obsidian、Linear 三个应用',
    );
    const folderShape = await page.evaluate(() => {
      const card = document.querySelector('.folder-modal-card');
      const grid = document.querySelector('.folder-modal-card .launcher-grid');
      const slots = Array.from(document.querySelectorAll('.folder-modal-card .tile-slot'));
      return {
        cols: grid ? Number.parseInt(getComputedStyle(grid).getPropertyValue('--cols'), 10) : 0,
        rows: new Set(slots.map((slot) => Math.round(slot.getBoundingClientRect().top))).size,
        cardWidth: card ? card.getBoundingClientRect().width : 0,
      };
    });
    ok(
      folderShape.cols === 2 && folderShape.rows === 2 && folderShape.cardWidth < 760,
      `3 个成员的文件夹弹窗应按 2 列布局且不被固定宽卡片限制（${JSON.stringify(folderShape)}）`,
    );
    await page.waitForFunction(() => document.activeElement?.getAttribute('data-grid-index') === '0');
    checks += 1;
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(() => document.activeElement?.getAttribute('data-grid-index') === '1');
    checks += 1;
    // 文件夹内部调整顺序：弹窗必须保持同一个 DOM/打开状态，不能因 activeFolder 刷新而重播 FLIP 展开动画。
    await page.evaluate(() => {
      const card = document.querySelector('.folder-modal-card');
      if (!card) return;
      card.dataset.persist = 'kept';
      window.__folderCardAnimations = 0;
      const originalAnimate = card.animate.bind(card);
      card.animate = (...args) => {
        window.__folderCardAnimations += 1;
        return originalAnimate(...args);
      };
    });
    const folderLinearBox = await page
      .locator('.folder-modal-card [data-tile-id="demo-linear"]')
      .boundingBox();
    const folderObsidianBox = await page
      .locator('.folder-modal-card [data-tile-id="demo-obsidian"]')
      .boundingBox();
    if (!folderLinearBox || !folderObsidianBox) {
      throw new Error('找不到文件夹内部排序测试图块');
    }
    await page.mouse.move(
      folderLinearBox.x + folderLinearBox.width / 2,
      folderLinearBox.y + folderLinearBox.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
      folderLinearBox.x + folderLinearBox.width / 2 + 10,
      folderLinearBox.y + folderLinearBox.height / 2,
      { steps: 3 },
    );
    await page.mouse.move(
      folderObsidianBox.x + folderObsidianBox.width * 0.15,
      folderObsidianBox.y + folderObsidianBox.height * 0.4,
      { steps: 4 },
    );
    await page.mouse.up();
    await waitForSettings(
      page,
      (s) => s.customFolders?.[0]?.appIds?.[0] === 'demo-linear',
      '文件夹内部排序写入持久化',
    );
    ok(
      await page.evaluate(() => {
        const card = document.querySelector('.folder-modal-card');
        return (
          card?.dataset.persist === 'kept' &&
          card.querySelector('.tile')?.getAttribute('data-tile-id') === 'demo-linear'
        );
      }),
      '文件夹内部拖动应实时换位并保持同一个弹窗 DOM，不重新打开',
    );
    ok(
      (await page.evaluate(() => window.__folderCardAnimations ?? -1)) === 0,
      '文件夹内部排序后不应重播从源图标展开的 FLIP 动画',
    );
    // 先验证拖出滞回：只离开卡片 8px（在 24px 缓冲内）松手，不应误移出应用。
    const folderCardBox = await page.locator('.folder-modal-card').boundingBox();
    const edgeNotionBox = await page
      .locator('.folder-modal-card [data-tile-id="demo-notion"]')
      .boundingBox();
    if (!folderCardBox || !edgeNotionBox) {
      throw new Error('找不到文件夹弹窗或其中的 Notion 图块');
    }
    await page.mouse.move(
      edgeNotionBox.x + edgeNotionBox.width / 2,
      edgeNotionBox.y + edgeNotionBox.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
      edgeNotionBox.x + edgeNotionBox.width / 2 + 10,
      edgeNotionBox.y + edgeNotionBox.height / 2,
      { steps: 3 },
    );
    await page.mouse.move(folderCardBox.x + folderCardBox.width + 8, folderCardBox.y + folderCardBox.height / 2, {
      steps: 8,
    });
    await page.waitForTimeout(80);
    ok(
      (await page.locator('.folder-drop-out-hint').count()) === 0 &&
        (await page.locator('.folder-modal-card.is-drop-out').count()) === 0,
      '拖出卡片仅 8px 时应处于 24px 滞回区，不显示移出提示',
    );
    await page.mouse.up();
    await page.locator('.folder-modal-card').waitFor();
    ok(
      (await page.locator('.folder-modal-card .tile').count()) === 3,
      '在卡片边缘滞回区内松手不应把应用移出文件夹',
    );

    // 从文件夹弹窗内把 Notion 拖出卡片外：应删除成员并回到它原本的排序位置。
    const notionTileInFolder = page.locator('.folder-modal-card [data-tile-id="demo-notion"]');
    const notionTileBox = await notionTileInFolder.boundingBox();
    if (!notionTileBox) {
      throw new Error('找不到文件夹弹窗内的 Notion 图块');
    }
    await page.mouse.move(
      notionTileBox.x + notionTileBox.width / 2,
      notionTileBox.y + notionTileBox.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
      notionTileBox.x + notionTileBox.width / 2 + 10,
      notionTileBox.y + notionTileBox.height / 2,
      { steps: 3 },
    );
    await page.mouse.move(36, 360, { steps: 14 });
    await page.locator('.folder-modal-card.is-drop-out').waitFor();
    await page.locator('.folder-drop-out-hint').waitFor();
    ok(true, '把应用拖出文件夹卡片时应出现移出提示并弱化卡片');
    await page.mouse.up();
    await page.locator('.folder-modal-layer').waitFor({ state: 'detached' });
    await page.locator('[data-tile-id="demo-notion"]').waitFor();
    const restoredOrder = await page
      .locator('.pages-slide.is-active .tile')
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-tile-id') ?? ''));
    const restoredNotion = restoredOrder.indexOf('demo-notion');
    const initialNotion = initialOrder.indexOf('demo-notion');
    ok(
      restoredNotion >= 0 &&
        restoredOrder[restoredNotion - 2] === initialOrder[initialNotion - 2] &&
        restoredOrder[restoredNotion - 1] === initialOrder[initialNotion - 1] &&
        restoredOrder[restoredNotion + 1] === initialOrder[initialNotion + 1],
      `拖出文件夹的应用应按原本相对顺序插回原位置（原始前后=${initialOrder.slice(initialNotion - 1, initialNotion + 2).join(' → ')}；拖出后=${restoredOrder.slice(restoredNotion - 1, restoredNotion + 2).join(' → ')}）`,
    );
    await waitForSettings(
      page,
      (s) =>
        s.customFolders?.[0]?.appIds?.length === 2 &&
        !s.customFolders[0].appIds.includes('demo-notion'),
      '拖出后文件夹成员移除并持久化',
    );
    await page.locator('.toast').filter({ hasText: '移出文件夹' }).waitFor();
    ok(true, '拖出成功后应提示并关闭文件夹弹窗');

    // 再次打开弹窗（剩 2 个应用），Esc 关闭后焦点回到文件夹图标。
    await customFolderTile.click();
    await page.locator('.folder-modal-card').waitFor();
    await page.waitForTimeout(320);
    ok(
      (await page.locator('.folder-modal-card .tile').count()) === 2,
      '拖出后文件夹弹窗应只剩 2 个应用',
    );
    await page.keyboard.press('Escape');
    await page.waitForFunction(() =>
      document.querySelector('.folder-modal-card')?.classList.contains('is-closing'),
    );
    const closeFolderAnimation = await page.evaluate(() => {
      const card = document.querySelector('.folder-modal-card');
      const animations = card?.getAnimations() ?? [];
      const frames = animations[0]?.effect?.getKeyframes?.() ?? [];
      return {
        count: animations.length,
        lastTransform: String(frames[frames.length - 1]?.transform ?? ''),
      };
    });
    ok(
      closeFolderAnimation.count > 0 &&
        closeFolderAnimation.lastTransform.includes('translate3d') &&
        closeFolderAnimation.lastTransform.includes('scale'),
      `关闭文件夹弹窗应收回到源图标位置（${JSON.stringify(closeFolderAnimation)}）`,
    );
    await page.locator('.folder-modal-layer').waitFor({ state: 'detached' });
    await page.waitForFunction(
      () =>
        document.activeElement?.getAttribute('data-kind') === 'folder' &&
        (document.activeElement.textContent ?? '').includes('效率办公'),
    );
    ok(true, '关闭文件夹弹窗后焦点应回到自定义文件夹图标');

    // ------------------------------------------------------------------
    // 4. 键盘：⌘K → 方向键 → Enter 启动；PageUp/PageDown 翻页
    // ------------------------------------------------------------------
    await page.locator('button[aria-label="第 1 页"]').click();
    await page.locator('.pages-slide.is-active .tile').first().waitFor();
    await page.locator('body').click({ position: { x: 20, y: 400 } });
    await page.keyboard.press('Meta+k');
    await page.waitForFunction(() => document.activeElement?.classList.contains('search-input'));
    checks += 1;
    await page.keyboard.press('ArrowDown');
    await page.waitForFunction(() => document.activeElement?.classList.contains('tile'));
    const keyboardFocus = await page.evaluate(() => {
      const active = document.activeElement;
      const icon = active?.querySelector('.tile-icon-wrap');
      return {
        keyboardNav: document.querySelector('.app')?.classList.contains('is-keyboard-nav') ?? false,
        outlineStyle: icon ? getComputedStyle(icon).outlineStyle : null,
        outlineWidth: icon ? getComputedStyle(icon).outlineWidth : null,
      };
    });
    ok(
      keyboardFocus.keyboardNav &&
        keyboardFocus.outlineStyle === 'solid' &&
        keyboardFocus.outlineWidth === '2px',
      `键盘导航时应继续显示键盘焦点环（${JSON.stringify(keyboardFocus)}）`,
    );
    const firstKeyboardId = await page.evaluate(
      () => document.activeElement?.getAttribute('data-tile-id') ?? '',
    );
    const firstKeyboardLabel = await page.evaluate(
      () => document.activeElement?.getAttribute('title') ?? '',
    );
    if (!firstKeyboardId) {
      throw new Error('搜索框按 ↓ 后未聚焦应用');
    }
    ok(true, '搜索框按 ↓ 应聚焦第一个应用');
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(
      (previous) =>
        document.activeElement?.classList.contains('tile') &&
        document.activeElement?.getAttribute('data-tile-id') !== previous,
      firstKeyboardId,
    );
    const secondKeyboardId = await page.evaluate(
      () => document.activeElement?.getAttribute('data-tile-id') ?? '',
    );
    const secondKeyboardLabel = await page.evaluate(
      () => document.activeElement?.getAttribute('title') ?? '',
    );
    ok(Boolean(secondKeyboardId) && secondKeyboardId !== firstKeyboardId, '→ 应移动到下一个应用');
    await page.keyboard.press('ArrowLeft');
    await page.waitForFunction(
      (expected) => document.activeElement?.getAttribute('data-tile-id') === expected,
      firstKeyboardId,
    );
    checks += 1;
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(
      (expected) => document.activeElement?.getAttribute('data-tile-id') === expected,
      secondKeyboardId,
    );
    await page.keyboard.press('Enter');
    await page.locator('.toast').filter({ hasText: `已启动「${secondKeyboardLabel || firstKeyboardLabel}」` }).waitFor();
    checks += 1;
    await page.keyboard.press('PageDown');
    await page.waitForFunction(
      () =>
        document.querySelector('.pages-slide.is-active')?.getAttribute('data-page') === '1' &&
        document.querySelectorAll('.pages-slide').length === 2,
    );
    ok(
      await page.evaluate(() => {
        const track = document.querySelector('.pages-track');
        const slots = Array.from(document.querySelectorAll('.pages-slide .tile-slot'));
        if (!track) {
          return false;
        }
        const style = getComputedStyle(track);
        return (
          track instanceof HTMLElement &&
          track.style.transform.includes('-100%') &&
          style.transitionDuration.includes('0.68s') &&
          style.transitionTimingFunction.includes('linear') &&
          slots.length > 0 &&
          slots.every((slot) => getComputedStyle(slot).animationName === 'none') &&
          document.querySelectorAll('.pages-layer').length === 0
        );
      }),
      '左右翻页应由整条 pages-track 以 0.68s 临界阻尼弹簧曲线横向滑动，不给应用单独播进入动画',
    );
    await page.waitForFunction(
      () =>
        document.activeElement?.closest('.pages-slide')?.getAttribute('data-page') === '1' &&
        document.activeElement?.getAttribute('data-grid-index') === '0',
    );
    ok(true, 'PageDown 应翻到第 2 页并聚焦首个应用');
    await page.keyboard.press('PageUp');
    await page.waitForFunction(
      (expected) => document.activeElement?.getAttribute('data-tile-id') === expected,
      firstKeyboardId,
    );
    ok(true, 'PageUp 应翻回第 1 页并还原焦点');

    // ------------------------------------------------------------------
    // 5. 右键菜单：重命名 → 持久化 → 刷新后仍在
    // ------------------------------------------------------------------
    await page.locator('[data-tile-id="demo-figma"]').click({ button: 'right' });
    await page.locator('.context-menu').waitFor();
    ok(
      await page.evaluate(() => document.activeElement?.classList.contains('context-item') ?? false),
      '右键菜单打开后应聚焦第一项',
    );
    await page.getByRole('menuitem', { name: '重命名…' }).click();
    await page.locator('.modal-card').waitFor();
    await page.waitForFunction(() => {
      const input = document.querySelector('.text-input');
      return (
        input instanceof HTMLInputElement &&
        document.activeElement === input &&
        input.selectionStart === 0 &&
        input.selectionEnd === input.value.length &&
        input.value.length > 0
      );
    });
    ok(true, '打开重命名弹窗后输入框应自动聚焦并全选原名称');
    await page.locator('.text-input').fill('设计工具');
    await page.locator('.text-input').press('Enter');
    await page.locator('.modal-card').waitFor({ state: 'detached' });
    await page.waitForFunction(
      () => document.querySelector('[data-tile-id="demo-figma"] .tile-label')?.textContent === '设计工具',
    );
    await waitForSettings(page, (s) => s.renamed['demo-figma'] === '设计工具', '重命名写入持久化');
    ok(true, '重命名后图块标签与持久化状态同步');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('.pages-slide.is-active .launcher-grid').waitFor({ state: 'visible' });
    ok(
      (await page.locator('[data-tile-id="demo-figma"] .tile-label').textContent()) === '设计工具',
      '刷新后重命名应保留',
    );

    // 重命名后的搜索命中
    await page.locator('.search-input').fill('设计');
    await page.locator('.search-view .tile').waitFor();
    ok(
      (await page.locator('.search-view .tile').count()) === 1,
      '搜索应匹配重命名后的显示名称',
    );
    await page.keyboard.press('Escape');
    await page.locator('.pages-slide.is-active .launcher-grid').waitFor();

    // ------------------------------------------------------------------
    // 6. 隐藏 → 撤销
    // ------------------------------------------------------------------
    await page.locator('[data-tile-id="demo-figma"]').click({ button: 'right' });
    await page.getByRole('menuitem', { name: '隐藏此应用' }).click();
    await page.locator('[data-tile-id="demo-figma"]').waitFor({ state: 'detached' });
    ok(
      (await page.locator('.pages-slide.is-active .tile').count()) === 48 &&
        (await page.locator('.pages-slide.is-active .tile[data-tile-id="demo-figma"]').count()) === 0,
      '隐藏 Figma 后它应从第 1 页消失，其余应用自动补齐',
    );
    const hideToast = page.locator('.toast').filter({ hasText: '已隐藏「设计工具」' });
    await hideToast.waitFor();
    await hideToast.locator('.toast-action').click();
    await page.locator('[data-tile-id="demo-figma"]').waitFor();
    ok((await page.locator('.pages-slide.is-active .tile').count()) === 48, '撤销后应用应恢复显示');
    await waitForSettings(page, (s) => s.hidden.length === 0, '撤销隐藏写入持久化');

    // ------------------------------------------------------------------
    // 7. 常态直接拖放排序（无“整理布局”按钮与编辑模式）
    // ------------------------------------------------------------------
    ok(
      (await page.locator('button[aria-label="整理布局"]').count()) === 0 &&
        (await page.locator('button[aria-label="重新扫描应用"]').count()) === 0 &&
        (await page.locator('.tile-hide').count()) === 0,
      '顶部应移除整理布局与刷新按钮，界面无 × 隐藏按钮（隐藏统一走右键菜单）',
    );
    const beforeDrag = await page.locator('.pages-slide.is-active .tile').evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute('data-tile-id')),
    );
    await dragTile(page, 'demo-figma', 'demo-firefox', 'right');
    await waitForSettings(
      page,
      (s) =>
        s.sortBy === 'custom' &&
        s.customOrder.indexOf('demo-figma') > s.customOrder.indexOf('demo-firefox'),
      '拖放后切换为自定义排序并写入新顺序',
    );
    const afterDrag = await page.evaluate((key) => {
      const raw = window.localStorage.getItem(key);
      return raw ? JSON.parse(raw).settings.customOrder : [];
    }, STORAGE_KEY);
    const beforeFigma = beforeDrag.indexOf('demo-figma');
    const beforeFirefox = beforeDrag.indexOf('demo-firefox');
    ok(beforeFigma < beforeFirefox, '拖放前 Figma 应位于 Firefox 之前');
    ok(
      afterDrag.indexOf('demo-figma') > afterDrag.indexOf('demo-firefox'),
      `拖到 Firefox 后 Figma 应排在其后（实际顺序索引：${afterDrag.indexOf('demo-figma')} vs ${afterDrag.indexOf('demo-firefox')}）`,
    );
    const figmaOrder = await page.locator('.pages-slide.is-active .tile').evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute('data-tile-id')),
    );
    ok(
      figmaOrder.indexOf('demo-figma') > figmaOrder.indexOf('demo-firefox'),
      '拖放后页面上的图块顺序应同步更新',
    );
    await waitForSettings(page, (s) => s.sortBy === 'custom' && s.hidden.length === 0, '拖放排序后状态正确');

    // 拖动中的实时预览：未松手前 DOM 已按目标顺序重排（FLIP 让位），Esc 取消后恢复原顺序。
    const previewBefore = await page.locator('.pages-slide.is-active .tile').evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute('data-tile-id')),
    );
    const previewSource = await page.locator('[data-tile-id="demo-firefox"]').boundingBox();
    const previewTarget = await page.locator('[data-tile-id="demo-figma"]').boundingBox();
    if (!previewSource || !previewTarget) {
      throw new Error('找不到实时预览测试的图块');
    }
    await page.mouse.move(previewSource.x + previewSource.width / 2, previewSource.y + previewSource.height / 2);
    await page.mouse.down();
    await page.mouse.move(previewSource.x + previewSource.width / 2 + 10, previewSource.y + previewSource.height / 2, {
      steps: 3,
    });
    await page.mouse.move(previewTarget.x + previewTarget.width * 0.88, previewTarget.y + previewTarget.height * 0.4, {
      steps: 3,
    });
    await page.waitForFunction(() => {
      const ids = [...document.querySelectorAll('.pages-slide.is-active .tile')].map(
        (node) => node.getAttribute('data-tile-id') ?? '',
      );
      return ids.indexOf('demo-firefox') === ids.indexOf('demo-figma') + 1;
    });
    ok(true, '拖动未松手时列表应实时预览目标顺序（Firefox 已预排到 Figma 之后）');
    await page.keyboard.press('Escape');
    await page.locator('.drag-ghost').waitFor({ state: 'detached' });
    await page.mouse.up();
    await page.waitForFunction(
      (expected) => {
        const ids = [...document.querySelectorAll('.pages-slide.is-active .tile')].map(
          (node) => node.getAttribute('data-tile-id') ?? '',
        );
        return JSON.stringify(ids) === JSON.stringify(expected);
      },
      previewBefore,
    );
    ok(true, 'Esc 取消拖动预览后应恢复原来的图块顺序');

    // ------------------------------------------------------------------
    // 8. 设置抽屉：开关 / 壁纸 / 主题 / 图标大小 / 列数 / 焦点还原
    // ------------------------------------------------------------------
    await page.getByRole('button', { name: '设置', exact: true }).click();
    const drawer = page.locator('.settings-drawer');
    await drawer.waitFor();
    ok(
      await page.evaluate(() => document.activeElement?.getAttribute('aria-label') === '关闭设置'),
      '打开设置后应聚焦关闭按钮',
    );
    ok((await drawer.textContent()).includes('当前网格：8 列 × 6 行，每页 48 格'), '设置应显示当前网格信息');

    const labelsSwitch = page.locator('button[role="switch"][aria-label="显示应用名称"]');
    await labelsSwitch.click();
    await page.waitForFunction(() => document.querySelectorAll('.pages-slide.is-active .tile-label').length === 0);
    ok(true, '关闭显示名称后不应渲染 .tile-label');
    await labelsSwitch.click();
    await page.waitForFunction(() => document.querySelectorAll('.pages-slide.is-active .tile-label').length > 0);
    checks += 1;

    const wallpaperLabels = await drawer.locator('.wp-option').allTextContents();
    ok(
      wallpaperLabels.length === 4 &&
        wallpaperLabels[0] === '透明磨砂' &&
        wallpaperLabels.includes('透明磨砂') &&
        !wallpaperLabels.includes('石墨'),
      `透明磨砂应位于壁纸第一个选项，且不再包含石墨（${JSON.stringify(wallpaperLabels)}）`,
    );
    await drawer.locator('.wp-option').filter({ hasText: '透明磨砂' }).click();
    await page.waitForFunction(() => document.querySelector('.app')?.getAttribute('data-wp') === 'frosted');
    const frostedBackdrop = await page.locator('.backdrop').evaluate((node) => {
      const style = getComputedStyle(node);
      return { backgroundColor: style.backgroundColor, backgroundImage: style.backgroundImage };
    });
    ok(
      frostedBackdrop.backgroundColor === 'rgba(0, 0, 0, 0)' &&
        frostedBackdrop.backgroundImage.includes('gradient'),
      `透明磨砂壁纸应使用透明背景并保留浏览器预览承载层（${JSON.stringify(frostedBackdrop)}）`,
    );
    const frostPanel = drawer.locator('.frost-panel');
    await frostPanel.waitFor();
    const frostAutoSwitch = frostPanel.locator('button[role="switch"][aria-label="自动调节"]');
    const frostBlurSlider = frostPanel.locator('input[type="range"][aria-label="背景模糊"]');
    const frostTextureSlider = frostPanel.locator('input[type="range"][aria-label="磨砂颗粒"]');
    const frostOpacitySlider = frostPanel.locator('input[type="range"][aria-label="雾面亮度"]');
    const frostClaritySlider = frostPanel.locator('input[type="range"][aria-label="桌面透出"]');
    ok(
      (await frostAutoSwitch.getAttribute('aria-checked')) === 'false' &&
        !(await frostBlurSlider.isDisabled()) &&
        !(await frostTextureSlider.isDisabled()) &&
        !(await frostOpacitySlider.isDisabled()) &&
        !(await frostClaritySlider.isDisabled()) &&
        (await frostBlurSlider.inputValue()) === '30' &&
        (await frostTextureSlider.inputValue()) === '34' &&
        (await frostOpacitySlider.inputValue()) === '55' &&
        (await frostClaritySlider.inputValue()) === '14',
      '默认参数应为优化值：模糊 30px / 颗粒 34% / 亮度 55% / 透出 14%，并允许手动调整',
    );
    await frostAutoSwitch.click();
    await waitForSettings(page, (s) => s.frostAuto === true, '开启透明磨砂自动调节');
    const autoFrostReadback = await page.locator('.app').evaluate((node) => {
      const style = node.style;
      return {
        frost: style.getPropertyValue('--wall-frost'),
        texture: style.getPropertyValue('--wall-texture'),
      };
    });
    ok(
      (await frostPanel.textContent())?.includes('自动参数：模糊 30px · 颗粒 34% · 亮度 55%') &&
        (await frostBlurSlider.isDisabled()) &&
        (await frostTextureSlider.isDisabled()) &&
        (await frostOpacitySlider.isDisabled()) &&
        (await frostClaritySlider.isDisabled()) &&
        (await frostBlurSlider.inputValue()) === '30' &&
        (await frostTextureSlider.inputValue()) === '34' &&
        (await frostOpacitySlider.inputValue()) === '55' &&
        (await frostClaritySlider.inputValue()) === '14' &&
        autoFrostReadback.frost === '0.550' &&
        autoFrostReadback.texture === '0.340',
      `自动调节应保持 30px / 34% / 55% / 14% 的优化默认效果（${JSON.stringify(autoFrostReadback)}）`,
    );
    await frostAutoSwitch.click();
    await waitForSettings(page, (s) => s.frostAuto === false, '关闭透明磨砂自动调节后保留当前参数');
    const setRange = async (locator, value) => {
      await locator.evaluate((element, next) => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
        setter?.call(element, String(next));
        element.dispatchEvent(new Event('input', { bubbles: true }));
      }, value);
    };
    await setRange(frostBlurSlider, 44);
    await setRange(frostTextureSlider, 75);
    await setRange(frostOpacitySlider, 68);
    await setRange(frostClaritySlider, 82);
    await waitForSettings(
      page,
      (s) =>
        s.frostAuto === false &&
        s.frostBlur === 44 &&
        s.frostTexture === 75 &&
        s.frostOpacity === 68 &&
        s.frostClarity === 82,
      '壁纸四项手动参数写入设置',
    );
    const manualFrostStyle = await page.locator('.app').evaluate((node) => {
      const style = node.style;
      const frost = document.querySelector('.wallpaper-frost');
      const grain = document.querySelector('.wallpaper-grain');
      return {
        frost: style.getPropertyValue('--wall-frost'),
        shade: style.getPropertyValue('--wall-shade'),
        texture: style.getPropertyValue('--wall-texture'),
        frostOpacity: frost ? getComputedStyle(frost).opacity : null,
        grainOpacity: grain ? getComputedStyle(grain).opacity : null,
      };
    });
    ok(
      manualFrostStyle.frost === '0.680' &&
        manualFrostStyle.shade === '0.413' &&
        manualFrostStyle.texture === '0.750' &&
        manualFrostStyle.frostOpacity === '1' &&
        manualFrostStyle.grainOpacity === '0.15',
      `手动调节模糊/颗粒/亮度/透出应分别反映到纹理与亮度图层（${JSON.stringify(manualFrostStyle)}）`,
    );
    await frostAutoSwitch.click();
    await waitForSettings(page, (s) => s.frostAuto === true, '重新启用壁纸自动调节');
    const autoFrostStyle = await page.locator('.app').evaluate((node) => ({
      frost: node.style.getPropertyValue('--wall-frost'),
      texture: node.style.getPropertyValue('--wall-texture'),
    }));
    ok(
      autoFrostStyle.frost === '0.550' && autoFrostStyle.texture === '0.340',
      `重新开启自动调节应恢复 30px / 34% / 55% / 14% 默认效果（${JSON.stringify(autoFrostStyle)}）`,
    );
    await drawer.locator('.wp-option').filter({ hasText: '暮色' }).click();
    await page.waitForFunction(() => document.querySelector('.app')?.getAttribute('data-wp') === 'dusk');
    await frostPanel.waitFor();
    await frostAutoSwitch.click();
    await waitForSettings(
      page,
      (s) => s.wallpaper === 'dusk' && s.frostAuto === false,
      '切换其他壁纸后保留相同质感设置项并可手动调整',
    );
    await setRange(frostBlurSlider, 12);
    await setRange(frostTextureSlider, 35);
    await waitForSettings(
      page,
      (s) => s.frostBlur === 12 && s.frostTexture === 35,
      '其他壁纸同样写入真实模糊与颗粒设置',
    );
    const duskTune = await page.locator('.app').evaluate((node) => {
      const style = node.style;
      const backdrop = document.querySelector('.backdrop');
      const wallpaper = document.querySelector('.wallpaper');
      return {
        blurVar: style.getPropertyValue('--wall-blur'),
        textureVar: style.getPropertyValue('--wall-texture'),
        showVar: style.getPropertyValue('--wall-show'),
        backdropOpacity: backdrop ? getComputedStyle(backdrop).opacity : null,
        filter: wallpaper ? getComputedStyle(wallpaper).filter : null,
      };
    });
    ok(
      duskTune.blurVar === '12px' &&
        duskTune.textureVar === '0.350' &&
        duskTune.showVar === '0.923' &&
        duskTune.backdropOpacity === '0.923' &&
        duskTune.filter?.includes('12px'),
      `其他壁纸应使用相同的模糊/颗粒/亮度/桌面透出参数（${JSON.stringify(duskTune)}）`,
    );
    const readThemeFrost = async () => ({
      blur: await frostBlurSlider.inputValue(),
      texture: await frostTextureSlider.inputValue(),
      opacity: await frostOpacitySlider.inputValue(),
      clarity: await frostClaritySlider.inputValue(),
      frostVar: await page.locator('.app').evaluate((node) => node.style.getPropertyValue('--wall-frost')),
      textureVar: await page.locator('.app').evaluate((node) => node.style.getPropertyValue('--wall-texture')),
    });
    await drawer.getByRole('button', { name: '浅色', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.app')?.getAttribute('data-theme') === 'light');
    const lightThemeFrost = await readThemeFrost();
    await drawer.getByRole('button', { name: '深色', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('.app')?.getAttribute('data-theme') === 'dark');
    ok(true, '切换深色主题应立即生效');
    const darkThemeFrost = await readThemeFrost();
    ok(
      lightThemeFrost.blur === '12' &&
        lightThemeFrost.texture === '35' &&
        lightThemeFrost.opacity === '55' &&
        lightThemeFrost.clarity === '14' &&
        darkThemeFrost.blur === '32' &&
        darkThemeFrost.texture === '22' &&
        darkThemeFrost.opacity === '38' &&
        darkThemeFrost.clarity === '20' &&
        darkThemeFrost.frostVar === '0.380' &&
        darkThemeFrost.textureVar === '0.220',
      `浅/深色主题应分别读取两套独立磨砂参数并同步到图层（light=${JSON.stringify(lightThemeFrost)}, dark=${JSON.stringify(darkThemeFrost)}）`,
    );

    await drawer.getByRole('button', { name: '大', exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll('.pages-slide.is-active .tile').length === 40);
    ok((await drawer.textContent()).includes('当前网格：8 列 × 5 行，每页 40 格'), '大图标下应变为 8×5 / 40 格');
    await drawer.getByRole('button', { name: '中', exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll('.pages-slide.is-active .tile').length === 48);
    checks += 1;

    // 每行应用数：自动（8）→ 减到 5 → 恢复自动 → 增到 10（超过默认 8 个，图标自动缩小）
    for (let i = 0; i < 3; i += 1) {
      await drawer.getByRole('button', { name: '减少每行应用数' }).click();
    }
    await page.waitForFunction(() => document.querySelectorAll('.pages-slide.is-active .tile').length === 30);
    ok(
      (await drawer.textContent()).includes('当前网格：5 列 × 6 行，每页 30 格'),
      '手动设为 5 列后应变为 5×6 / 30 格',
    );
    const fiveColsCentered = await page.evaluate(() => {
      const layer = document.querySelector('.pages-slide.is-active');
      const gridNode = layer?.querySelector('.launcher-grid');
      if (!layer || !gridNode) {
        return null;
      }
      const layerRect = layer.getBoundingClientRect();
      const gridRect = gridNode.getBoundingClientRect();
      const style = getComputedStyle(gridNode);
      return {
        configuredHeight: parseFloat(style.getPropertyValue('--grid-height')),
        actualHeight: gridRect.height,
        topGap: gridRect.top - layerRect.top,
        bottomGap: layerRect.bottom - gridRect.bottom,
      };
    });
    ok(
      fiveColsCentered !== null &&
        Math.abs(fiveColsCentered.actualHeight - fiveColsCentered.configuredHeight) <= 0.5 &&
        Math.abs(fiveColsCentered.topGap - fiveColsCentered.bottomGap) <= 1,
      `5 列时网格仍按 6 行配置高度并上下居中，上下留白一致（${JSON.stringify(fiveColsCentered)}）`,
    );
    await drawer.getByRole('button', { name: '恢复自动', exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll('.pages-slide.is-active .tile').length === 48);
    checks += 1;

    await drawer.getByRole('button', { name: '增加每行应用数' }).click();
    await drawer.getByRole('button', { name: '增加每行应用数' }).click();
    await page.waitForFunction(() => document.querySelectorAll('.pages-slide.is-active .tile').length === 56);
    await waitForSettings(page, (s) => s.columns === 10, '每行应用数写入 10');
    const wideGridText = await drawer.textContent();
    ok(
      wideGridText.includes('当前网格：10 列 × 6 行，每页 60 格') &&
        wideGridText.includes('图标已自动缩放'),
      '每行 10 个应用应生效并自动缩小图标以适配',
    );
    await drawer.getByRole('button', { name: '恢复自动', exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll('.pages-slide.is-active .tile').length === 48);
    checks += 1;

    // 每列应用数：增到 8 行（每页 64 格；示例应用顶层 51 项全部显示）
    await drawer.getByRole('button', { name: '增加每列应用数' }).click();
    await drawer.getByRole('button', { name: '增加每列应用数' }).click();
    await page.waitForFunction(() => document.querySelectorAll('.pages-slide.is-active .tile').length === 56);
    await waitForSettings(page, (s) => s.rows === 8, '每列应用数写入 8');
    const tallGridText = await drawer.textContent();
    ok(
      tallGridText.includes('当前网格：8 列 × 8 行，每页 64 格') &&
        tallGridText.includes('图标已自动缩放'),
      '手动设为 8 列（行）后应变为 8×8 / 64 格并自动缩小图标',
    );
    await drawer.getByRole('button', { name: '恢复自动', exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll('.pages-slide.is-active .tile').length === 48);
    checks += 1;

    // 每列应用数手动 5 行：只显示 8×5=40 格，但整块高度仍为 5 行并上下居中，便于用户确认行高可控。
    await drawer.getByRole('button', { name: '减少每列应用数' }).click();
    await waitForSettings(page, (s) => s.rows === 5, '每列应用数写入 5');
    await page.waitForFunction(
      () => document.querySelectorAll('.pages-slide.is-active .tile').length === 40,
    );
    const fiveRowsGeometry = await page.evaluate(() => {
      const layer = document.querySelector('.pages-slide.is-active');
      const gridNode = layer?.querySelector('.launcher-grid');
      if (!layer || !gridNode) {
        return null;
      }
      const layerRect = layer.getBoundingClientRect();
      const gridRect = gridNode.getBoundingClientRect();
      const style = getComputedStyle(gridNode);
      return {
        configuredHeight: parseFloat(style.getPropertyValue('--grid-height')),
        actualHeight: gridRect.height,
        topGap: gridRect.top - layerRect.top,
        bottomGap: layerRect.bottom - gridRect.bottom,
        rowGap: parseFloat(style.getPropertyValue('--row-gap')),
      };
    });
    ok(
      fiveRowsGeometry !== null &&
        Math.abs(fiveRowsGeometry.actualHeight - fiveRowsGeometry.configuredHeight) <= 0.5 &&
        Math.abs(fiveRowsGeometry.topGap - fiveRowsGeometry.bottomGap) <= 1,
      `手动 5 行时网格高度应锁定为配置高度并上下居中（${JSON.stringify(fiveRowsGeometry)}）`,
    );
    await drawer.getByRole('button', { name: '恢复自动', exact: true }).click();
    await page.waitForFunction(() => document.querySelectorAll('.pages-slide.is-active .tile').length === 48);

    // 抽屉内切换排序方式（select），验证原生 select 受控更新
    await drawer.locator('select[aria-label="排序方式"]').selectOption('name');
    await waitForSettings(page, (s) => s.sortBy === 'name', '排序切换为名称');
    await drawer.locator('select[aria-label="排序方式"]').selectOption('custom');
    await waitForSettings(page, (s) => s.sortBy === 'custom', '排序切回自定义');
    checks += 1;

    await page.keyboard.press('Escape');
    await drawer.waitFor({ state: 'detached' });
    ok(
      await page.evaluate(() => document.activeElement?.getAttribute('aria-label') === '设置'),
      '关闭设置后焦点应还原到设置按钮',
    );

    // ------------------------------------------------------------------
    // 9. 刷新后设置仍生效
    // ------------------------------------------------------------------
    await waitForSettings(
      page,
      (s) => s.wallpaper === 'dusk' && s.theme === 'dark' && s.sortBy === 'custom' && s.iconSize === 'md',
      '设置写入持久化',
    );
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('.pages-slide.is-active .launcher-grid').waitFor({ state: 'visible' });
    ok(
      (await page.locator('.app').getAttribute('data-wp')) === 'dusk' &&
        (await page.locator('.app').getAttribute('data-theme')) === 'dark',
      '刷新后壁纸与主题应保持',
    );
    ok(
      (await page.locator('[data-tile-id="demo-figma"] .tile-label').textContent()) === '设计工具',
      '刷新后重命名与自定义排序状态应保持',
    );
    ok((await page.locator('.page-dot').count()) === 2, '刷新后仍有 2 页');
    ok(
      (await page.locator('.pages-slide.is-active .tile[data-kind="folder"]').filter({ hasText: '效率办公' }).count()) === 1,
      '刷新后自定义文件夹及成员分组应保持',
    );

    // ------------------------------------------------------------------
    // 10. 点击空白处隐藏界面；点击应用不触发空白隐藏
    // ------------------------------------------------------------------
    await page.evaluate(() => {
      window.__unilaunchHideCount = 0;
      window.addEventListener('unilaunch:preview-hide', () => {
        window.__unilaunchHideCount += 1;
      });
    });
    const chromeMotion = await page.evaluate(() => {
      const app = document.querySelector('.app');
      const stage = document.querySelector('.stage');
      if (!app || !stage) {
        return null;
      }
      const topbar = document.querySelector('.topbar');
      if (!topbar) {
        return null;
      }
      app.classList.add('is-revealing');
      const show = getComputedStyle(topbar).animationName;
      const showStage = getComputedStyle(stage).animationName;
      app.classList.remove('is-revealing');
      app.classList.add('is-leaving');
      const hide = getComputedStyle(stage).animationName;
      app.classList.remove('is-leaving');
      return { show, showStage, hide };
    });
    ok(
      chromeMotion !== null &&
        chromeMotion.show.includes('launcher-chrome-in') &&
        !chromeMotion.showStage.includes('launcher-chrome-in') &&
        chromeMotion.hide.includes('launcher-chrome-out'),
      `显示时仅顶栏/底栏做轻量入场，整页不做首次合成层动画；隐藏保留退场动画（${JSON.stringify(chromeMotion)}）`,
    );
    // 底栏 / Dock 高度区域空白处也应隐藏界面。
    await page.evaluate(() => {
      window.__unilaunchHideCount = 0;
    });
    await page.mouse.move(200, 878);
    await page.mouse.down();
    await page.waitForFunction(() => window.__unilaunchHideCount === 1);
    await page.mouse.up();
    await page.waitForFunction(
      () => !document.querySelector('.app')?.classList.contains('is-leaving'),
    );
    ok(true, '点击底栏 / Dock 高度空白处应隐藏界面');

    // 顶栏 / 搜索栏周围空白处也应像启动台空白一样隐藏；搜索框本身不隐藏。
    await page.evaluate(() => {
      window.__unilaunchHideCount = 0;
    });
    await page.mouse.move(350, 42);
    await page.mouse.down();
    await page.waitForFunction(() => window.__unilaunchHideCount === 1);
    await page.mouse.up();
    await page.waitForFunction(
      () => !document.querySelector('.app')?.classList.contains('is-leaving'),
    );
    ok(true, '点击顶栏 / 搜索栏周围空白处应隐藏界面');
    await page.locator('.search-icon').click();
    ok(
      (await page.evaluate(() => window.__unilaunchHideCount)) === 1,
      '点击搜索栏控件本身不应被当作空白隐藏',
    );
    await page.evaluate(() => {
      window.__unilaunchHideCount = 0;
    });

    await page.mouse.move(18, 300);
    await page.mouse.down();
    await page.waitForFunction(() => document.querySelector('.app')?.classList.contains('is-leaving'));
    const hideMotionNow = await page.evaluate(
      () => getComputedStyle(document.querySelector('.stage')).animationName,
    );
    ok(
      hideMotionNow.includes('launcher-chrome-out'),
      '点击非应用区域应在 pointerdown 立即启动退场动画，不等 click',
    );
    await page.waitForFunction(() => window.__unilaunchHideCount === 1);
    await page.mouse.up();
    await page.waitForFunction(
      () => !document.querySelector('.app')?.classList.contains('is-leaving'),
    );
    ok(true, '点击启动台空白区域应调用隐藏窗口');
    await page.locator('[data-tile-id="demo-figma"]').click();
    await page.locator('.toast').filter({ hasText: '已启动「设计工具」' }).waitFor();
    ok(
      (await page.evaluate(() => window.__unilaunchHideCount)) === 1,
      '点击应用图块不应被当作空白点击',
    );

    // ------------------------------------------------------------------
    // 11. 右键删除应用：系统应用禁用、普通应用确认后移入废纸篓
    // ------------------------------------------------------------------
    await page.locator('[data-tile-id="demo-app-store"]').click({ button: 'right' });
    const systemDeleteItem = page.getByRole('menuitem', { name: '系统内置应用不可删除' });
    ok(await systemDeleteItem.isDisabled(), '系统内置应用的删除菜单项应禁用');
    await page.keyboard.press('Escape');
    await page.locator('[data-tile-id="demo-figma"]').click({ button: 'right' });
    await page.getByRole('menuitem', { name: '删除应用…' }).click();
    await page.locator('.modal-card').waitFor();
    const deleteDialogText = (await page.locator('.modal-card').textContent()) ?? '';
    ok(
      deleteDialogText.includes('设计工具') && deleteDialogText.includes('废纸篓'),
      '删除确认弹窗应指明应用名称并说明会移到废纸篓',
    );
    await page.waitForFunction(
      () => document.activeElement?.textContent?.trim() === '取消',
      null,
      { timeout: 4000 },
    );
    ok(true, '删除确认弹窗默认应聚焦「取消」，避免误触');
    await page.getByRole('button', { name: '移到废纸篓' }).click();
    await page.locator('.modal-card').waitFor({ state: 'detached' });
    await page.locator('[data-tile-id="demo-figma"]').waitFor({ state: 'detached' });
    await page.locator('.toast').filter({ hasText: '已将「设计工具」移到废纸篓' }).waitFor();
    ok(true, '确认删除后应用应从启动台移除并提示已移到废纸篓');
    await waitForSettings(
      page,
      (s) => s.renamed['demo-figma'] === undefined && !s.hidden.includes('demo-figma'),
      '删除应用后清理本地重命名/隐藏记录',
    );

    // ------------------------------------------------------------------
    // 12. 三页场景：分页点、键盘与滚轮都能逐页正常切换（不连跳）
    // ------------------------------------------------------------------
    await page.evaluate((key) => {
      const raw = window.localStorage.getItem(key);
      const data = raw ? JSON.parse(raw) : { version: 2, settings: {} };
      data.settings = { ...(data.settings || {}), columns: 4, rows: 'auto', iconSize: 'md' };
      window.localStorage.setItem(key, JSON.stringify(data));
    }, STORAGE_KEY);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('.pages-slide.is-active .launcher-grid').waitFor({ state: 'visible' });
    ok((await page.locator('.page-dot').count()) === 3, '4 列设置下 56 项应分成 3 页');
    await page.locator('button[aria-label="第 3 页"]').click();
    await page.waitForFunction(
      () =>
        document.querySelector('.pages-slide.is-active')?.getAttribute('data-page') === '2' &&
        document.querySelector('.pages-track')?.style.transform.includes('-200%'),
    );
    ok(true, '点击第 3 页应切到第三页且轨道位移 -200%');
    await page.locator('button[aria-label="第 2 页"]').click();
    await page.waitForFunction(
      () =>
        document.querySelector('.pages-slide.is-active')?.getAttribute('data-page') === '1' &&
        document.querySelector('.pages-track')?.style.transform.includes('-100%'),
    );
    ok(true, '点击第 2 页应切回第二页且轨道位移 -100%');
    await page.locator('button[aria-label="第 1 页"]').click();
    await page.waitForFunction(() => document.querySelector('.pages-slide.is-active')?.getAttribute('data-page') === '0');
    // 用逐帧调度还原真实触控板的一次滑动：先加速过阈值，再让惯性尾巴出现噪声上翘。
    // 旧逻辑会把尾部的 6 -> 12 误判成新手势而一次滑到第三页；新逻辑必须最多翻一页。
    const dispatchWheelTrace = async (deltas, interval = 16) => {
      await page.evaluate(
        async ({ trace, intervalMs }) => {
          const stage = document.querySelector('.stage');
          for (const deltaX of trace) {
            await new Promise((resolve) => window.setTimeout(resolve, intervalMs));
            stage?.dispatchEvent(
              new WheelEvent('wheel', { deltaX, deltaY: 0, bubbles: true, cancelable: true }),
            );
          }
        },
        { trace: deltas, intervalMs: interval },
      );
    };
    await dispatchWheelTrace([
      10, 16, 24, 34, 50, 70, 90, 104, 96, 82, 68, 52, 38, 26, 16, 9, 6, 12, 8, 15, 7, 5, 4, 6, 11,
      6,
    ]);
    await page.waitForFunction(
      () => document.querySelector('.pages-slide.is-active')?.getAttribute('data-page') === '1',
    );
    await page.waitForTimeout(80);
    ok(
      (await page.locator('.pages-slide.is-active').getAttribute('data-page')) === '1',
      '一次滑动连同噪声惯性尾应只翻到第 2 页，不得连跳到第 3 页',
    );
    // 第一次滑动刚结束就立刻进行第二次滑动（不等待长静默），仍应马上到第 3 页。
    await dispatchWheelTrace([12, 18, 26, 34, 42, 48]);
    await page.waitForFunction(
      () => document.querySelector('.pages-slide.is-active')?.getAttribute('data-page') === '2',
    );
    ok(true, '连续两次横向滑动无需长延迟即可依次到第 2、3 页，不连跳也不卡住');

    // ------------------------------------------------------------------
    // 13. 多选批量拖动（⌘ 点击多选 → 拖动浮层数量徽标 → 批量换位）
    // ------------------------------------------------------------------
    await page.locator('button[aria-label="第 1 页"]').click();
    await page.waitForFunction(
      () => document.querySelector('.pages-slide.is-active')?.getAttribute('data-page') === '0',
    );
    const selectableTiles = page.locator('.pages-slide.is-active .tile[data-kind="app"]');
    const selectionOrderBefore = await selectableTiles.evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute('data-tile-id') ?? ''),
    );
    await selectableTiles.nth(0).click({ modifiers: ['Meta'] });
    await selectableTiles.nth(1).click({ modifiers: ['Meta'] });
    await page.waitForFunction(() => document.querySelectorAll('.tile.is-selected').length === 2);
    ok(
      ((await page.locator('.footer-selection-hint').textContent()) ?? '').includes('已选择 2 项'),
      '⌘ 点击应能多选两个应用，并在底栏显示已选择数量',
    );
    const batchSourceId = selectionOrderBefore[0];
    const batchTargetId = selectionOrderBefore[4];
    const batchSourceBox = await page
      .locator(`.pages-slide.is-active [data-tile-id="${batchSourceId}"]`)
      .boundingBox();
    const batchTargetBox = await page
      .locator(`.pages-slide.is-active [data-tile-id="${batchTargetId}"]`)
      .boundingBox();
    if (!batchSourceBox || !batchTargetBox) {
      throw new Error('找不到批量拖动的源/目标图块');
    }
    await page.mouse.move(
      batchSourceBox.x + batchSourceBox.width / 2,
      batchSourceBox.y + batchSourceBox.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(batchSourceBox.x + batchSourceBox.width / 2 + 10, batchSourceBox.y + batchSourceBox.height / 2, {
      steps: 3,
    });
    await page.mouse.move(
      batchTargetBox.x + batchTargetBox.width * 0.88,
      batchTargetBox.y + batchTargetBox.height * 0.4,
      { steps: 3 },
    );
    await page.locator('.drag-ghost-count').waitFor();
    ok(
      (await page.locator('.drag-ghost-count').textContent()) === '2',
      '多选拖动时浮层应显示数量徽标 2',
    );
    await page
      .locator(`.pages-slide.is-active .tile-slot.is-drop-after [data-tile-id="${batchTargetId}"]`)
      .waitFor();
    await page.mouse.up();
    await page.waitForFunction(() => document.querySelectorAll('.tile.is-selected').length === 0);
    const batchOrderAfter = await selectableTiles.evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute('data-tile-id') ?? ''),
    );
    const batchTargetIndex = batchOrderAfter.indexOf(batchTargetId);
    ok(
      batchTargetIndex >= 0 &&
        batchOrderAfter[batchTargetIndex + 1] === selectionOrderBefore[0] &&
        batchOrderAfter[batchTargetIndex + 2] === selectionOrderBefore[1],
      '批量拖动应保持相对顺序，把两个选中应用一起移动到目标之后',
    );

    // ------------------------------------------------------------------
    // 14. 拖拽边缘自动翻页 + 跨页拖放
    // ------------------------------------------------------------------
    await page.locator('button[aria-label="第 1 页"]').click();
    await page.waitForFunction(
      () => document.querySelector('.pages-slide.is-active')?.getAttribute('data-page') === '0',
    );
    const edgeSourceTiles = page.locator('.pages-slide.is-active .tile[data-kind="app"]');
    const edgeSourceId = await edgeSourceTiles.first().getAttribute('data-tile-id');
    const edgeSourceBox = await edgeSourceTiles.first().boundingBox();
    if (!edgeSourceId || !edgeSourceBox) {
      throw new Error('找不到边缘自动翻页测试的源图块');
    }
    await page.mouse.move(
      edgeSourceBox.x + edgeSourceBox.width / 2,
      edgeSourceBox.y + edgeSourceBox.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(edgeSourceBox.x + edgeSourceBox.width / 2 + 10, edgeSourceBox.y + edgeSourceBox.height / 2, {
      steps: 3,
    });
    await page.mouse.move(1420, 430, { steps: 6 });
    await page.locator('.drag-edge-indicator.is-next').waitFor();
    await page.waitForFunction(
      () => document.querySelector('.pages-slide.is-active')?.getAttribute('data-page') === '1',
    );
    ok(true, '拖动到右侧边缘停留后应自动翻到下一页并显示翻页提示');
    // 等待整页弹簧到位后再取新页目标坐标，避免使用离屏的过渡中坐标。
    await page.waitForTimeout(720);
    const nextPageTiles = page.locator('.pages-slide.is-active .tile[data-kind="app"]');
    const crossPageTargetId = await nextPageTiles.nth(2).getAttribute('data-tile-id');
    const crossPageTargetBox = await nextPageTiles.nth(2).boundingBox();
    if (!crossPageTargetId || !crossPageTargetBox) {
      throw new Error('找不到跨页拖放目标');
    }
    await page.mouse.move(
      crossPageTargetBox.x + crossPageTargetBox.width * 0.16,
      crossPageTargetBox.y + crossPageTargetBox.height * 0.4,
      { steps: 4 },
    );
    await page
      .locator(
        `.pages-slide.is-active .tile-slot.is-drop-before [data-tile-id="${crossPageTargetId}"]`,
      )
      .waitFor();
    await page.mouse.up();
    await page.waitForFunction(
      ({ sourceId }) => {
        const active = document.querySelector('.pages-slide.is-active');
        return (
          active?.getAttribute('data-page') === '1' &&
          active.querySelector(`[data-tile-id="${sourceId}"]`) !== null
        );
      },
      { sourceId: edgeSourceId },
    );
    ok(true, '自动翻页后可跨页拖放，源应用落到新页目标之前');

    // 2 成员文件夹拖出 1 个后自动解散：移出项与剩余项都必须回到主网格，不能丢失密码类应用。
    const dissolveFolder = page
      .locator('.tile[data-kind="folder"]')
      .filter({ hasText: '效率办公' });
    const dissolveFolderPage = await dissolveFolder.evaluate(
      (node) => node.closest('.pages-slide')?.getAttribute('data-page') ?? '0',
    );
    await page.locator('.page-dot').nth(Number(dissolveFolderPage)).click();
    await page.waitForFunction(
      (target) => document.querySelector('.pages-slide.is-active')?.getAttribute('data-page') === target,
      dissolveFolderPage,
    );
    await page.waitForTimeout(720);
    await page
      .locator('.pages-slide.is-active .tile[data-kind="folder"]')
      .filter({ hasText: '效率办公' })
      .click();
    await page.locator('.folder-modal-card').waitFor();
    await page.waitForTimeout(360);
    ok(
      (await page.locator('.folder-modal-card .tile').count()) === 2,
      '自动解散回归：文件夹内应有两个成员',
    );
    const dissolveLinear = await page
      .locator('.folder-modal-card [data-tile-id="demo-linear"]')
      .boundingBox();
    if (!dissolveLinear) {
      throw new Error('找不到用于自动解散回归的 Linear 图块');
    }
    await page.mouse.move(
      dissolveLinear.x + dissolveLinear.width / 2,
      dissolveLinear.y + dissolveLinear.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
      dissolveLinear.x + dissolveLinear.width / 2 + 10,
      dissolveLinear.y + dissolveLinear.height / 2,
      { steps: 3 },
    );
    await page.mouse.move(36, 360, { steps: 14 });
    await page.locator('.folder-modal-card.is-drop-out').waitFor();
    await page.mouse.up();
    await page.locator('.folder-modal-layer').waitFor({ state: 'detached' });
    await page.locator('.pages-slide.is-active [data-tile-id="demo-linear"]').waitFor();
    await page.locator('.pages-slide.is-active [data-tile-id="demo-obsidian"]').waitFor();
    await waitForSettings(
      page,
      (s) => Array.isArray(s.customFolders) && s.customFolders.length === 0,
      '2 成员文件夹拖出 1 个后自动解散',
    );
    const dissolveState = await page.evaluate(() => ({
      linear: Boolean(document.querySelector('.pages-slide.is-active [data-tile-id="demo-linear"]')),
      remaining: Boolean(document.querySelector('.pages-slide.is-active [data-tile-id="demo-obsidian"]')),
      folderCount: document.querySelectorAll('.pages-slide.is-active .tile[data-kind="folder"]').length,
    }));
    ok(
      dissolveState.linear && dissolveState.remaining && dissolveState.folderCount === 0,
      `自动解散后移出项与剩余成员都应显示在主网格（${JSON.stringify(dissolveState)}）`,
    );

    // ------------------------------------------------------------------
    // 15. i18n：9 种语言、无日文、切换后界面与设置即时更新并持久化
    // ------------------------------------------------------------------
    await page.locator('button[aria-label="设置"]').click();
    const settingsDrawer = page.locator('.settings-drawer');
    await settingsDrawer.waitFor();
    const autostartSwitch = settingsDrawer.getByRole('switch', { name: '开机自动启动' });
    await autostartSwitch.click();
    await page.locator('.toast').filter({ hasText: '已开启开机自动启动' }).waitFor();
    ok(
      (await autostartSwitch.getAttribute('aria-checked')) === 'true',
      '设置中的开机自动启动开关应能开启并提示成功',
    );
    await autostartSwitch.click();
    await page.locator('.toast').filter({ hasText: '已关闭开机自动启动' }).waitFor();
    ok(
      (await autostartSwitch.getAttribute('aria-checked')) === 'false',
      '设置中的开机自动启动开关应能关闭并提示成功',
    );
    const languageSelect = settingsDrawer.locator('select').first();
    const languageValues = await languageSelect.locator('option').evaluateAll((nodes) =>
      nodes.map((node) => ({ value: node.getAttribute('value') ?? '', label: node.textContent ?? '' })),
    );
    ok(
      languageValues.length === 9 &&
        !languageValues.some((item) => item.value === 'ja' || /日本語|Japanese/i.test(item.label)),
      '设置应提供 9 种常用语言且不包含日文',
    );
    await languageSelect.selectOption('en');
    await page.waitForFunction(
      () => document.querySelector('#settings-drawer-title')?.textContent?.trim() === 'Settings',
    );
    ok(
      (await page.locator('.search-input').getAttribute('placeholder')) === 'Search apps' &&
        (await settingsDrawer.textContent())?.includes('Language') &&
        (await page.locator('[data-tile-id="demo-activity-monitor"] .tile-label').textContent()) ===
          'Activity Monitor',
      '切换到英语后设置、搜索框与应用名称（Activity Monitor）应即时变为英文',
    );
    await waitForSettings(page, (s) => s.language === 'en', '语言选择写入设置');
    await languageSelect.selectOption('de');
    await page.waitForFunction(
      () => document.querySelector('#settings-drawer-title')?.textContent?.trim() === 'Einstellungen',
    );
    ok(
      (await page.locator('.search-input').getAttribute('placeholder')) === 'Apps suchen',
      '切换到德语后界面内容即时变为德语',
    );
    await languageSelect.selectOption('zh-CN');
    await page.waitForFunction(
      () => document.querySelector('#settings-drawer-title')?.textContent?.trim() === '设置',
    );
    ok(
      (await page.locator('.search-input').getAttribute('placeholder')) === '搜索应用' &&
        (await page.locator('[data-tile-id="demo-activity-monitor"] .tile-label').textContent()) ===
          '活动监视器',
      '切回简体中文后界面与应用名称即时恢复中文',
    );
    await page.keyboard.press('Escape');

    ok(errors.length === 0, `页面不应有控制台错误：\n${errors.join('\n')}`);

    console.log(`\nE2E 冒烟测试通过：${checks} 项断言（${executablePath.split('/').pop()} · headless）。`);
  } catch (error) {
    console.error('\nE2E 冒烟测试失败：');
    console.error(error);
    process.exitCode = 1;
  } finally {
    await browser?.close();
    stopProcessTree(server);
  }
}

await main();
