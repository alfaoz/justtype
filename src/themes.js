// Theme definitions for justtype
// Each theme has an id, name, colors object, and optional fonts object
// Custom themes can be loaded from localStorage

// Required color keys for a valid theme
const requiredColorKeys = [
  'bg', 'bgSecondary', 'bgTertiary',
  'text', 'textMuted', 'textDim',
  'border', 'borderLight', 'accent',
  'blue', 'orange', 'red', 'green'
];

// Default fonts (IBM Plex Mono)
const defaultFonts = {
  ui: { family: 'IBM Plex Mono', weights: [300, 400, 500] },
  writer: { family: 'IBM Plex Mono', weights: [300, 400, 500] }
};

// Legacy fonts (JetBrains Mono, the original justtype font)
const legacyFonts = {
  ui: { family: 'JetBrains Mono', weights: [300, 400, 500] },
  writer: { family: 'JetBrains Mono', weights: [300, 400, 500] }
};

// Sepia fonts (Lora for UI, EB Garamond for writer)
const sepiaFonts = {
  ui: { family: 'Lora', weights: [400, 500, 600] },
  writer: { family: 'EB Garamond', weights: [400, 500] }
};

export const builtInThemes = {
  dark: {
    id: 'dark',
    name: 'dark',
    colors: {
      bg: '#050505',
      bgSecondary: '#0a0a0a',
      bgTertiary: '#111111',
      text: '#e5e5e5',
      textMuted: '#888888',
      textDim: '#4a4a4a',
      border: '#1a1a1a',
      borderLight: '#141414',
      accent: '#e5e5e5',
      // Semantic colors
      blue: '#4cc9f0',
      orange: '#f77f00',
      red: '#e94560',
      green: '#06d6a0',
    },
    fonts: defaultFonts
  },
  ash: {
    id: 'ash',
    name: 'ash',
    colors: {
      bg: '#19191b',
      bgSecondary: '#202023',
      bgTertiary: '#27272b',
      text: '#d0d0d8',
      textMuted: '#85858f',
      textDim: '#54545c',
      border: '#2c2c31',
      borderLight: '#242428',
      accent: '#d0d0d8',
      // Semantic colors
      blue: '#4cc9f0',
      orange: '#f77f00',
      red: '#e94560',
      green: '#06d6a0',
    },
    fonts: defaultFonts
  },
  legacy: {
    id: 'legacy',
    name: 'legacy',
    colors: {
      bg: '#111111',
      bgSecondary: '#1a1a1a',
      bgTertiary: '#222222',
      text: '#d4d4d4',
      textMuted: '#a0a0a0',
      textDim: '#666666',
      border: '#333333',
      borderLight: '#222222',
      accent: '#ffffff',
      // Semantic colors
      blue: '#60a5fa',
      orange: '#fb923c',
      red: '#f87171',
      green: '#4ade80',
    },
    fonts: legacyFonts
  },
  light: {
    id: 'light',
    name: 'light',
    colors: {
      bg: '#faf9f7',
      bgSecondary: '#ffffff',
      bgTertiary: '#f0efed',
      text: '#1a1a1a',
      textMuted: '#4a4a4a',
      textDim: '#888888',
      border: '#d4d2cf',
      borderLight: '#e8e7e5',
      accent: '#1a1a1a',
      // Semantic colors
      blue: '#0066cc',
      orange: '#b85c00',
      red: '#b33000',
      green: '#008800',
    },
    fonts: defaultFonts
  },
  sepia: {
    id: 'sepia',
    name: 'sepia',
    colors: {
      bg: '#f4ecd8',
      bgSecondary: '#faf6eb',
      bgTertiary: '#ebe4d0',
      text: '#5c4b37',
      textMuted: '#7a6b5a',
      textDim: '#9a8b7a',
      border: '#d4c4a8',
      borderLight: '#e0d4be',
      accent: '#3d2e1f',
      // Semantic colors
      blue: '#2563eb',
      orange: '#c2410c',
      red: '#b91c1c',
      green: '#15803d',
    },
    fonts: sepiaFonts
  },
  midnight: {
    id: 'midnight',
    name: 'midnight',
    colors: {
      bg: '#0a0a14',
      bgSecondary: '#12121e',
      bgTertiary: '#1a1a28',
      text: '#c8c8d4',
      textMuted: '#8888a0',
      textDim: '#55556a',
      border: '#2a2a3a',
      borderLight: '#1e1e2a',
      accent: '#e0e0f0',
      // Semantic colors
      blue: '#6366f1',
      orange: '#f59e0b',
      red: '#ef4444',
      green: '#22c55e',
    },
    fonts: defaultFonts
  }
};

// Track loaded fonts to avoid re-loading
const loadedFonts = new Set();
// Track font load errors for notification
let fontLoadError = null;

// Parse font specification - accepts various formats:
// - Just name: "EB Garamond"
// - Name with weights: "EB Garamond:wght@400;700"
// - Google Fonts URL: "https://fonts.google.com/specimen/EB+Garamond"
// - Object: { family: "EB Garamond", weights: [400, 500] }
export const parseFontSpec = (spec) => {
  if (!spec) return null;

  // Already an object with family
  if (typeof spec === 'object' && spec.family) {
    return {
      family: spec.family,
      weights: spec.weights || [400],
      style: spec.style || 'normal'
    };
  }

  if (typeof spec !== 'string') return null;

  // Google Fonts URL: https://fonts.google.com/specimen/EB+Garamond?query=...
  if (spec.includes('fonts.google.com/specimen/')) {
    const match = spec.match(/specimen\/([^?]+)/);
    if (match) {
      const family = decodeURIComponent(match[1].replace(/\+/g, ' '));
      return { family, weights: [400, 500], style: 'normal' };
    }
  }

  // Format: "Font Name:wght@400;500;700"
  if (spec.includes(':wght@')) {
    const [family, weightStr] = spec.split(':wght@');
    const weights = weightStr.split(';').map(w => parseInt(w, 10)).filter(w => !isNaN(w));
    return { family: family.trim(), weights: weights.length ? weights : [400], style: 'normal' };
  }

  // Just a font name
  return { family: spec.trim(), weights: [400], style: 'normal' };
};

// Generate Google Fonts import URL
const generateGoogleFontsUrl = (fonts) => {
  const families = [];

  for (const font of fonts) {
    if (!font || !font.family) continue;
    const familyName = font.family.replace(/ /g, '+');
    const weights = font.weights?.join(';') || '400';
    families.push(`family=${familyName}:wght@${weights}`);
  }

  if (families.length === 0) return null;
  return `https://fonts.googleapis.com/css2?${families.join('&')}&display=swap`;
};

// Load fonts for a theme
const SELF_HOSTED_FONTS = new Set(['IBM Plex Mono']);

export const loadThemeFonts = async (theme) => {
  fontLoadError = null;

  const fonts = theme.fonts || defaultFonts;
  const uiFont = parseFontSpec(fonts.ui);
  const writerFont = parseFontSpec(fonts.writer);
  const codeFont = parseFontSpec(fonts.code);

  // IBM Plex Mono ships with the app (see index.css); only other families
  // come from Google Fonts
  const fontsToLoad = [uiFont, writerFont, codeFont].filter(f => f && f.family && !SELF_HOSTED_FONTS.has(f.family));

  // Filter out already loaded fonts
  const newFonts = fontsToLoad.filter(f => !loadedFonts.has(f.family));

  if (newFonts.length === 0) return { success: true };

  const url = generateGoogleFontsUrl(newFonts);
  if (!url) return { success: true };

  // Check if stylesheet already exists
  const existingLink = document.querySelector(`link[href="${url}"]`);
  if (existingLink) {
    newFonts.forEach(f => loadedFonts.add(f.family));
    return { success: true };
  }

  // Create and inject stylesheet
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = url;

  return new Promise((resolve) => {
    link.onload = () => {
      newFonts.forEach(f => loadedFonts.add(f.family));
      resolve({ success: true });
    };
    link.onerror = () => {
      const failedFonts = newFonts.map(f => f.family).join(', ');
      fontLoadError = `failed to load font: ${failedFonts}`;
      resolve({ success: false, error: fontLoadError });
    };
    document.head.appendChild(link);
  });
};

// Get last font load error (for UI notification)
export const getFontLoadError = () => fontLoadError;
export const clearFontLoadError = () => { fontLoadError = null; };

// Get custom themes from localStorage
const getCustomThemes = () => {
  try {
    const stored = localStorage.getItem('justtype-custom-themes');
    return stored ? JSON.parse(stored) : {};
  } catch {
    return {};
  }
};

// Save custom themes to localStorage
const saveCustomThemes = (themes) => {
  localStorage.setItem('justtype-custom-themes', JSON.stringify(themes));
};

// Hidden themes (kept in code but not shown in UI)
export const hiddenThemes = ['legacy'];

// Theme for a browser with no stored choice: follow the device's color scheme.
// Once the user picks a theme it lands in localStorage and this never runs again.
export const deviceDefaultTheme = () =>
  (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';

// Get list of all theme ids (built-in + custom), excluding hidden themes
export const getThemeIds = () => {
  const customThemes = getCustomThemes();
  const visibleBuiltIn = Object.keys(builtInThemes).filter(id => !hiddenThemes.includes(id));
  return [...visibleBuiltIn, ...Object.keys(customThemes)];
};

// Get theme by id (checks built-in first, then custom)
export const getTheme = (id) => {
  if (builtInThemes[id]) return builtInThemes[id];
  const customThemes = getCustomThemes();
  if (customThemes[id]) return customThemes[id];
  return builtInThemes.light;
};

// Check if theme exists
export const themeExists = (id) => {
  const customThemes = getCustomThemes();
  return id in builtInThemes || id in customThemes;
};

// Check if theme is custom (can be deleted)
export const isCustomTheme = (id) => {
  const customThemes = getCustomThemes();
  return id in customThemes;
};

// Validate theme structure
export const validateTheme = (theme) => {
  const errors = [];

  if (!theme || typeof theme !== 'object') {
    return { valid: false, errors: ['theme must be an object'] };
  }

  if (!theme.id || typeof theme.id !== 'string') {
    errors.push('theme must have a string "id"');
  } else if (theme.id in builtInThemes) {
    errors.push(`"${theme.id}" is a built-in theme name, choose a different id`);
  } else if (!/^[a-z0-9-]+$/.test(theme.id)) {
    errors.push('id must be lowercase letters, numbers, and hyphens only');
  }

  if (!theme.name || typeof theme.name !== 'string') {
    errors.push('theme must have a string "name"');
  }

  if (!theme.colors || typeof theme.colors !== 'object') {
    errors.push('theme must have a "colors" object');
  } else {
    const missingKeys = requiredColorKeys.filter(key => !theme.colors[key]);
    if (missingKeys.length > 0) {
      errors.push(`missing color keys: ${missingKeys.join(', ')}`);
    }

    // Validate hex colors
    const invalidColors = requiredColorKeys.filter(key => {
      const color = theme.colors[key];
      return color && !/^#[0-9a-fA-F]{6}$/.test(color);
    });
    if (invalidColors.length > 0) {
      errors.push(`invalid hex colors: ${invalidColors.join(', ')} (use #rrggbb format)`);
    }
  }

  // Validate fonts (optional)
  if (theme.fonts) {
    if (typeof theme.fonts !== 'object') {
      errors.push('fonts must be an object with "ui" and/or "writer" keys');
    } else {
      // Validate font specs can be parsed
      for (const key of ['ui', 'writer']) {
        if (theme.fonts[key]) {
          const parsed = parseFontSpec(theme.fonts[key]);
          if (!parsed) {
            errors.push(`invalid font spec for "${key}"`);
          }
        }
      }
    }
  }

  return { valid: errors.length === 0, errors };
};

// Maximum number of custom themes allowed
export const MAX_CUSTOM_THEMES = 3;

// Add a custom theme
export const addCustomTheme = (theme) => {
  const validation = validateTheme(theme);
  if (!validation.valid) {
    return { success: false, errors: validation.errors };
  }

  const customThemes = getCustomThemes();

  // Check max themes limit (only if adding a new theme, not updating existing)
  if (!(theme.id in customThemes) && Object.keys(customThemes).length >= MAX_CUSTOM_THEMES) {
    return { success: false, errors: [`maximum ${MAX_CUSTOM_THEMES} custom themes allowed`] };
  }

  const themeToSave = {
    id: theme.id,
    name: theme.name,
    colors: { ...theme.colors }
  };

  // Save fonts if provided
  if (theme.fonts) {
    themeToSave.fonts = {};
    if (theme.fonts.ui) themeToSave.fonts.ui = theme.fonts.ui;
    if (theme.fonts.writer) themeToSave.fonts.writer = theme.fonts.writer;
  }

  customThemes[theme.id] = themeToSave;
  saveCustomThemes(customThemes);

  return { success: true };
};

// Remove a custom theme
export const removeCustomTheme = (id) => {
  if (id in builtInThemes) {
    return { success: false, error: 'cannot remove built-in themes' };
  }

  const customThemes = getCustomThemes();
  if (!(id in customThemes)) {
    return { success: false, error: 'theme not found' };
  }

  delete customThemes[id];
  saveCustomThemes(customThemes);

  return { success: true };
};

// ============================================================================
// Theme Syncing (server-side persistence for logged-in users)
// ============================================================================

import { API_URL } from './config';
import { setNativeAppearance } from './shellMenu';

// Fetch preferences from server and merge with local
// The preferences, fetched once: callers within a few seconds of each
// other (the session check and the what's-new check at boot) share one
// request
let prefsFetch = null;
export const fetchPreferences = () => {
  if (prefsFetch && Date.now() - prefsFetch.at < 10000) return prefsFetch.promise;
  const promise = fetch(`${API_URL}/preferences`, { credentials: 'include' })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null);
  prefsFetch = { at: Date.now(), promise };
  return promise;
};

export const fetchAndMergePreferences = async () => {
  try {
    const data = await fetchPreferences();
    if (!data) return { success: false };

    // Apply server theme if it exists and is valid
    if (data.theme && (data.theme in builtInThemes || (data.customThemes && data.theme in data.customThemes))) {
      localStorage.setItem('justtype-theme', data.theme);
    }

    // Merge server custom themes with local (server takes priority, but keep local that don't conflict)
    if (data.customThemes && typeof data.customThemes === 'object') {
      const localThemes = getCustomThemes();
      const mergedThemes = { ...data.customThemes }; // Start with server themes

      // Add local themes if under limit and not conflicting
      for (const [id, theme] of Object.entries(localThemes)) {
        if (!(id in mergedThemes) && Object.keys(mergedThemes).length < MAX_CUSTOM_THEMES) {
          mergedThemes[id] = theme;
        }
      }

      saveCustomThemes(mergedThemes);
    }

    return { success: true, theme: data.theme, customThemes: data.customThemes };
  } catch (error) {
    console.error('Failed to fetch preferences:', error);
    return { success: false };
  }
};

// Save current theme selection to server
export const syncThemeToServer = async (themeId) => {
  try {
    await fetch(`${API_URL}/preferences`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ theme: themeId })
    });
  } catch (error) {
    console.error('Failed to sync theme:', error);
  }
};

// Save custom themes to server
export const syncCustomThemesToServer = async () => {
  try {
    const customThemes = getCustomThemes();
    await fetch(`${API_URL}/preferences`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ customThemes })
    });
  } catch (error) {
    console.error('Failed to sync custom themes:', error);
  }
};

// Get count of custom themes
export const getCustomThemeCount = () => {
  return Object.keys(getCustomThemes()).length;
};

// Get example theme JSON for download
export const getExampleThemeJson = () => {
  return {
    id: 'my-custom-theme',
    name: 'my custom theme',
    colors: {
      bg: '#1a1a2e',
      bgSecondary: '#16213e',
      bgTertiary: '#0f3460',
      text: '#e8e8e8',
      textMuted: '#a0a0a0',
      textDim: '#606060',
      border: '#0f3460',
      borderLight: '#16213e',
      accent: '#e94560',
      blue: '#4cc9f0',
      orange: '#f77f00',
      red: '#e94560',
      green: '#06d6a0'
    },
    fonts: {
      // Font options:
      // - Just font name: "Inter"
      // - With weights: "Inter:wght@400;500;700"
      // - Google Fonts URL: "https://fonts.google.com/specimen/Inter"
      // - Object: { family: "Inter", weights: [400, 500, 700] }
      // "code" is optional and applies to code blocks / inline code (falls back to writer)
      ui: { family: 'IBM Plex Mono', weights: [400, 500] },
      writer: { family: 'IBM Plex Mono', weights: [400, 500] },
      code: { family: 'JetBrains Mono', weights: [400, 500] }
    }
  };
};

// Apply theme CSS variables to document root
// This works for both built-in and custom themes
// A theme as the CSS variables the app reads (colours and fonts)
export const themeVars = (theme) => {
  const vars = {
    '--theme-bg': theme.colors.bg,
    '--theme-bg-secondary': theme.colors.bgSecondary,
    '--theme-bg-tertiary': theme.colors.bgTertiary,
    '--theme-text': theme.colors.text,
    '--theme-text-muted': theme.colors.textMuted,
    '--theme-text-dim': theme.colors.textDim,
    '--theme-border': theme.colors.border,
    '--theme-border-light': theme.colors.borderLight,
    '--theme-accent': theme.colors.accent,
    '--theme-blue': theme.colors.blue,
    '--theme-orange': theme.colors.orange,
    '--theme-red': theme.colors.red,
    '--theme-green': theme.colors.green,
  };

  // Load and apply fonts
  const fonts = theme.fonts || defaultFonts;
  const uiFont = parseFontSpec(fonts.ui);
  const writerFont = parseFontSpec(fonts.writer);

  // Set font CSS variables (with fallbacks)
  const uiFontFamily = uiFont ? `'${uiFont.family}', monospace` : "'IBM Plex Mono', monospace";
  const writerFontFamily = writerFont ? `'${writerFont.family}', monospace` : "'IBM Plex Mono', monospace";
  // Code blocks fall back to the writer font unless the theme specifies one
  const codeFont2 = parseFontSpec((theme.fonts || defaultFonts).code);
  const codeFontFamily = codeFont2 ? `'${codeFont2.family}', monospace` : writerFontFamily;

  vars['--theme-font-ui'] = uiFontFamily;
  vars['--theme-font-writer'] = writerFontFamily;
  vars['--theme-font-code'] = codeFontFamily;
  return vars;
};

export const applyThemeVariables = async (themeId) => {
  // An id from the picker, or a whole theme (a catalog entry on hover)
  const theme = typeof themeId === 'object' && themeId ? themeId : getTheme(themeId);
  const root = document.documentElement;
  const vars = themeVars(theme);
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
  // The loader paints these before the bundle arrives, so the first frame
  // is already the theme (a hovered catalog theme is not kept)
  if (typeof themeId === 'string') { try { localStorage.setItem('justtype-theme-vars', JSON.stringify({ vars })); } catch { /* storage unavailable */ } }

  // Keep the browser's own chrome (mobile address bar, overscroll ground)
  // on the theme colour, so nothing white ever peeks around the page.
  let meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.setAttribute('name', 'theme-color');
    document.head.appendChild(meta);
  }
  meta.setAttribute('content', theme.colors.bg);
  // Inside the iOS shell the status bar sits over the page: its clock and
  // icons follow the theme the way the tab colour does above. Nothing here
  // runs in a browser, where window.Capacitor does not exist.
  const statusBar = typeof window !== 'undefined' && window.Capacitor?.Plugins?.StatusBar;
  if (statusBar) {
    const hex = theme.colors.bg.replace('#', '');
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const dark = (0.299 * r + 0.587 * g + 0.114 * b) < 128;
    statusBar.setStyle({ style: dark ? 'DARK' : 'LIGHT' }).catch(() => {});
    setNativeAppearance(dark);
  }

  // Load fonts asynchronously (don't block theme application)
  loadThemeFonts(theme);

  // Also apply body classes for backwards compatibility with existing CSS overrides
  // Remove all theme classes first
  document.body.classList.remove('light-mode', 'sepia-mode', 'midnight-mode', 'legacy-mode', 'custom-theme');

  // Apply the appropriate theme class for built-in themes
  if (themeId === 'light') {
    document.body.classList.add('light-mode');
  } else if (themeId === 'sepia') {
    document.body.classList.add('sepia-mode');
  } else if (themeId === 'midnight') {
    document.body.classList.add('midnight-mode');
  } else if (themeId === 'legacy') {
    document.body.classList.add('legacy-mode');
  } else if (isCustomTheme(themeId)) {
    // Custom themes get a generic class
    document.body.classList.add('custom-theme');
  }
  // 'dark' is the default, no class needed
};
