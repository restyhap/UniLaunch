import { describe, expect, it } from 'vitest';
import { LANGUAGE_CODES, LANGUAGE_OPTIONS, translate } from './i18nCore';
import { mergeSettings } from './settings';
import { DEFAULT_SETTINGS } from './defaults';
import { buildCatalogView, displayName, searchCatalog, suggestFolderName } from './catalog';
import type { AppEntry } from './types';

const SAMPLE_APP: AppEntry = {
  id: 'demo-vscode',
  name: 'Visual Studio Code',
  path: '/Applications/Visual Studio Code.app',
  bundleId: 'com.microsoft.VSCode',
  icon: null,
  category: 'developer',
  isSystem: false,
  source: '/Applications',
};

describe('i18n infrastructure', () => {
  it('offers exactly nine common languages and never Japanese', () => {
    expect(LANGUAGE_CODES).toHaveLength(9);
    expect(LANGUAGE_OPTIONS).toHaveLength(9);
    expect(LANGUAGE_CODES).not.toContain('ja');
    expect(LANGUAGE_OPTIONS.some((option) => /日本語|Japanese/i.test(option.label))).toBe(false);
    expect(LANGUAGE_CODES).toEqual(['zh-CN', 'en', 'de', 'fr', 'es', 'it', 'ko', 'ru', 'pt-BR']);
  });

  it('translates settings labels in every supported language with interpolation', () => {
    const seen = new Set<string>();
    for (const locale of LANGUAGE_CODES) {
      const label = translate(locale, 'settings.appearance');
      expect(label.length).toBeGreaterThan(0);
      seen.add(label);
      expect(translate(locale, 'footer.selected', { count: 3 })).toContain('3');
      expect(translate(locale, 'footer.selected', { count: 3 })).not.toContain('{count}');
    }
    // 9 种语言应有不同写法（允许个别同形词，但至少 7 种不同）
    expect(seen.size).toBeGreaterThanOrEqual(7);
  });

  it('persists a supported language and rejects Japanese / corrupt values', () => {
    expect(mergeSettings({ language: 'en' }).language).toBe('en');
    expect(mergeSettings({ language: 'de' }).language).toBe('de');
    expect(mergeSettings({ language: 'ja' }).language).toBe(DEFAULT_SETTINGS.language);
    expect(mergeSettings({ language: 123 }).language).toBe(DEFAULT_SETTINGS.language);
    expect(mergeSettings({ wallpaper: 'graphite' }).wallpaper).toBe('frosted');
  });

  it('localizes default folder names and auto folder labels from settings.language', () => {
    expect(suggestFolderName([SAMPLE_APP])).toBe('开发工具');
    expect(suggestFolderName([SAMPLE_APP], 'en')).toBe('Developer Tools');
    expect(suggestFolderName([], 'de')).toBe('Neuer Ordner');
    const view = buildCatalogView([SAMPLE_APP], { ...DEFAULT_SETTINGS, language: 'en', grouping: 'category' });
    expect(view.items.some((item) => item.kind === 'folder' && item.name === 'Developer Tools')).toBe(false);
    const two = buildCatalogView(
      [SAMPLE_APP, { ...SAMPLE_APP, id: 'demo-xcode', name: 'Xcode' }],
      { ...DEFAULT_SETTINGS, language: 'en', grouping: 'category' },
    );
    expect(two.items.some((item) => item.kind === 'folder' && item.name === 'Developer Tools')).toBe(true);
  });

  it('localizes app names from bundle localizedNames and keeps original-name search/rename priority', () => {
    const app: AppEntry = {
      ...SAMPLE_APP,
      isSystem: true,
      localizedNames: { 'zh-CN': '代码编辑器', de: 'Code-Editor' },
    };
    const zh = { ...DEFAULT_SETTINGS, language: 'zh-CN' as const };
    const de = { ...DEFAULT_SETTINGS, language: 'de' as const };
    const en = { ...DEFAULT_SETTINGS, language: 'en' as const };
    expect(displayName(app, zh)).toBe('代码编辑器');
    expect(displayName(app, de)).toBe('Code-Editor');
    expect(displayName(app, en)).toBe('Visual Studio Code');
    expect(displayName(app, { ...zh, renamed: { [app.id]: '我的编辑器' } })).toBe('我的编辑器');
    const viewZh = buildCatalogView([app], zh);
    expect(searchCatalog(viewZh, zh, '代码').length).toBe(1);
    expect(searchCatalog(viewZh, zh, 'visual studio').length).toBe(1);

    // 第三方应用尽量显示中文/本地化名；重名由后端消歧为“微信”和“微信 SIP”。
    const thirdPartyWeChat: AppEntry = {
      ...SAMPLE_APP,
      id: 'third-party-wechat',
      name: 'WeChat SIP Export',
      isSystem: false,
      localizedNames: { 'zh-CN': '微信 SIP', en: 'WeChat SIP Export' },
    };
    const realWeChat: AppEntry = {
      ...thirdPartyWeChat,
      id: 'real-wechat',
      name: 'WeChat',
      localizedNames: { 'zh-CN': '微信', en: 'WeChat' },
    };
    expect(displayName(thirdPartyWeChat, zh)).toBe('微信 SIP');
    expect(displayName(realWeChat, zh)).toBe('微信');
    expect(displayName(thirdPartyWeChat, en)).toBe('WeChat SIP Export');
  });
});
