(function (global) {
  'use strict';

  /**
   * Safe localStorage persistence for Trocaletra with `trocaletra_v1_` prefix.
   * All storage operations are wrapped in try/catch for private mode and Node safety.
   */

  const PREFIX = 'trocaletra_v1_';
  const KEYS = {
    settings: PREFIX + 'settings',
    progress: PREFIX + 'progress',
    activeMatch: PREFIX + 'active_match',
  };

  const DEFAULT_POOL_SIZE = 200;
  const VALID_THEMES = { electric: true, 'olive-dark': true };

  const VOWEL_ACCENT_MAP = {
    Á: 'A',
    À: 'A',
    Â: 'A',
    Ã: 'A',
    Ä: 'A',
    É: 'E',
    È: 'E',
    Ê: 'E',
    Ë: 'E',
    Í: 'I',
    Ì: 'I',
    Î: 'I',
    Ï: 'I',
    Ó: 'O',
    Ò: 'O',
    Ô: 'O',
    Õ: 'O',
    Ö: 'O',
    Ú: 'U',
    Ù: 'U',
    Û: 'U',
    Ü: 'U',
  };

  // Fallback store used only when localStorage is unavailable (e.g., Node tests without mock)
  const memoryFallback = Object.create(null);

  function normalizeFallbackKey(str) {
    if (str === null || str === undefined) return '';
    const trimmed = String(str).trim();
    if (!trimmed) return '';
    const composed = typeof trimmed.normalize === 'function' ? trimmed.normalize('NFC') : trimmed;
    return composed.toUpperCase().replace(/[ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜ]/g, function (ch) {
      return VOWEL_ACCENT_MAP[ch] || ch;
    });
  }

  function resolveKey(str) {
    if (global && global.TrocaletraEngine && typeof global.TrocaletraEngine.normalizeKey === 'function') {
      return global.TrocaletraEngine.normalizeKey(str);
    }
    return normalizeFallbackKey(str);
  }

  function getLocalStorage() {
    try {
      if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
        return globalThis.localStorage;
      }
      if (typeof window !== 'undefined' && window.localStorage) {
        return window.localStorage;
      }
    } catch (_err) {
      return null;
    }
    return null;
  }

  function readJson(key) {
    const store = getLocalStorage();
    if (!store) {
      try {
        return Object.prototype.hasOwnProperty.call(memoryFallback, key)
          ? JSON.parse(memoryFallback[key])
          : null;
      } catch (_err) {
        return null;
      }
    }
    try {
      const raw = store.getItem(key);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (_err) {
      return null;
    }
  }

  function writeJson(key, value) {
    let serialized;
    try {
      serialized = JSON.stringify(value);
    } catch (_err) {
      return false;
    }

    const store = getLocalStorage();
    if (!store) {
      memoryFallback[key] = serialized;
      return true;
    }
    try {
      store.setItem(key, serialized);
      return true;
    } catch (_err) {
      return false;
    }
  }

  function removeKey(key) {
    const store = getLocalStorage();
    if (!store) {
      delete memoryFallback[key];
      return true;
    }
    try {
      store.removeItem(key);
      return true;
    } catch (_err) {
      return false;
    }
  }

  function sanitizeNonNegInt(value, fallback) {
    const num = Number(value);
    if (!Number.isFinite(num) || num < 0) return fallback;
    return Math.floor(num);
  }

  /**
   * Builds a deterministic level index permutation of 0..count-1.
   * Cycle 0 keeps natural order (0..count-1); later cycles rotate deterministically.
   * @param {number} [count]
   * @param {number} [cycleSeed]
   * @returns {number[]}
   */
  function buildCycleOrder(count, cycleSeed) {
    const size = sanitizeNonNegInt(count, DEFAULT_POOL_SIZE) || DEFAULT_POOL_SIZE;
    const order = new Array(size);
    for (let i = 0; i < size; i += 1) {
      order[i] = i;
    }

    const seedNum = sanitizeNonNegInt(cycleSeed, 0);
    if (seedNum === 0) {
      return order;
    }

    // Mulberry32 deterministic PRNG for subsequent cycles
    let t = (seedNum * 0x9e3779b9 + 0x6d2b79f5) >>> 0;
    function nextRand() {
      t = (t + 0x6d2b79f5) >>> 0;
      let r = Math.imul(t ^ (t >>> 15), 1 | t);
      r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
      return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
    }

    for (let i = size - 1; i > 0; i -= 1) {
      const j = Math.floor(nextRand() * (i + 1));
      const tmp = order[i];
      order[i] = order[j];
      order[j] = tmp;
    }

    return order;
  }

  function sanitizeCycleOrder(rawOrder, cycleCount) {
    if (Array.isArray(rawOrder) && rawOrder.length > 0) {
      const seen = Object.create(null);
      const clean = [];
      for (let i = 0; i < rawOrder.length; i += 1) {
        const idx = Number(rawOrder[i]);
        if (!Number.isFinite(idx) || idx < 0) continue;
        const intIdx = Math.floor(idx);
        if (!seen[intIdx]) {
          seen[intIdx] = true;
          clean.push(intIdx);
        }
      }
      if (clean.length > 0) {
        return clean;
      }
    }
    return buildCycleOrder(DEFAULT_POOL_SIZE, cycleCount);
  }

  function sanitizeBonusLexicon(rawLexicon) {
    const seen = Object.create(null);
    const list = [];

    if (Array.isArray(rawLexicon)) {
      for (let i = 0; i < rawLexicon.length; i += 1) {
        const entry = rawLexicon[i];
        let word = '';
        let key = '';
        if (typeof entry === 'string') {
          word = entry.trim();
          key = resolveKey(word);
        } else if (entry && typeof entry === 'object') {
          word = String(entry.word || entry.display || entry.key || '').trim();
          key = resolveKey(entry.key || word);
        }
        if (!key || seen[key]) continue;
        seen[key] = true;
        list.push({ word: word || key, key: key });
      }
      return list;
    }

    if (rawLexicon && typeof rawLexicon === 'object') {
      const objKeys = Object.keys(rawLexicon);
      for (let i = 0; i < objKeys.length; i += 1) {
        const rawK = objKeys[i];
        const rawW = rawLexicon[rawK];
        const word = String(rawW || rawK || '').trim();
        const key = resolveKey(rawK || word);
        if (!key || seen[key]) continue;
        seen[key] = true;
        list.push({ word: word || key, key: key });
      }
    }

    return list;
  }

  function sanitizeSettings(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    let theme = 'electric';
    if (src.theme === 'mint-light') {
      theme = 'electric';
    } else if (VALID_THEMES[src.theme]) {
      theme = src.theme;
    }
    return {
      theme: theme,
      sound: typeof src.sound === 'boolean' ? src.sound : true,
      haptics: typeof src.haptics === 'boolean' ? src.haptics : true,
    };
  }

  function sanitizeProgress(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const cycleCount = sanitizeNonNegInt(src.cycleCount, 0);
    const cycleOrder = sanitizeCycleOrder(src.cycleOrder, cycleCount);
    const maxCursor = cycleOrder.length > 0 ? cycleOrder.length - 1 : 0;
    const rawCursor = sanitizeNonNegInt(src.cursor, 0);
    const cursor = rawCursor > maxCursor ? rawCursor % cycleOrder.length : rawCursor;

    return {
      cursor: cursor,
      cycleOrder: cycleOrder,
      cycleCount: cycleCount,
      completedMatches: sanitizeNonNegInt(src.completedMatches, 0),
      totalWordsFound: sanitizeNonNegInt(src.totalWordsFound, 0),
      totalBonusFound: sanitizeNonNegInt(src.totalBonusFound, 0),
      bestScore: sanitizeNonNegInt(src.bestScore, 0),
      bonusLexicon: sanitizeBonusLexicon(src.bonusLexicon),
    };
  }

  /**
   * Loads player settings merged with defaults.
   * @returns {{ theme: 'electric' | 'olive-dark', sound: boolean, haptics: boolean }}
   */
  function getSettings() {
    return sanitizeSettings(readJson(KEYS.settings));
  }

  /**
   * Saves player settings (supports full or partial updates).
   * @param {Partial<{ theme: 'electric' | 'olive-dark', sound: boolean, haptics: boolean }>} partial
   */
  function saveSettings(partial) {
    const current = getSettings();
    const next = sanitizeSettings(
      Object.assign({}, current, partial && typeof partial === 'object' ? partial : {})
    );
    writeJson(KEYS.settings, next);
    return next;
  }

  /**
   * Loads internal progression and lifetime statistics.
   */
  function getProgress() {
    return sanitizeProgress(readJson(KEYS.progress));
  }

  /**
   * Saves progression and lifetime statistics (supports full or partial updates).
   * @param {object} partial
   */
  function saveProgress(partial) {
    const current = getProgress();
    const next = sanitizeProgress(
      Object.assign({}, current, partial && typeof partial === 'object' ? partial : {})
    );
    writeJson(KEYS.progress, next);
    return next;
  }

  /**
   * Returns the internal level array index for the current cursor.
   * @param {number} [totalCount]
   * @returns {number}
   */
  function getCurrentLevelIndex(totalCount) {
    const count = sanitizeNonNegInt(totalCount, DEFAULT_POOL_SIZE) || DEFAULT_POOL_SIZE;
    const progress = getProgress();
    let order = progress.cycleOrder;
    if (!Array.isArray(order) || order.length !== count) {
      order = buildCycleOrder(count, progress.cycleCount);
      const cursor = progress.cursor % count;
      saveProgress({ cycleOrder: order, cursor: cursor });
      return order[cursor];
    }
    return order[progress.cursor % order.length];
  }

  /**
   * Advances the internal cursor to the next match, rotating deterministically after a full cycle.
   * @param {number} [totalCount]
   */
  function advanceCursor(totalCount) {
    const count = sanitizeNonNegInt(totalCount, DEFAULT_POOL_SIZE) || DEFAULT_POOL_SIZE;
    const progress = getProgress();
    let order = progress.cycleOrder;
    let cycleCount = progress.cycleCount;

    if (!Array.isArray(order) || order.length !== count) {
      order = buildCycleOrder(count, cycleCount);
    }

    let nextCursor = progress.cursor + 1;
    if (nextCursor >= count) {
      const lastLevelIdx = order[count - 1];
      nextCursor = 0;
      cycleCount += 1;
      order = buildCycleOrder(count, cycleCount);
      // Avoid immediate back-to-back repeat across cycle boundary when pool has > 1 level
      if (count > 1 && order[0] === lastLevelIdx) {
        const tmp = order[0];
        order[0] = order[1];
        order[1] = tmp;
      }
    }

    return saveProgress({
      cursor: nextCursor,
      cycleOrder: order,
      cycleCount: cycleCount,
    });
  }

  /**
   * Merges newly discovered bonus words into the persistent personal lexicon.
   * @param {Array<string|{ word?: string, key?: string }>} entries
   */
  function addBonusWords(entries) {
    if (!Array.isArray(entries) || entries.length === 0) {
      return getProgress();
    }
    const progress = getProgress();
    const merged = sanitizeBonusLexicon(progress.bonusLexicon.concat(entries));
    return saveProgress({ bonusLexicon: merged });
  }

  /**
   * Loads the currently saved in-progress match snapshot, or null.
   */
  function getActiveMatch() {
    const raw = readJson(KEYS.activeMatch);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return null;
    }
    if (raw.levelId === undefined || raw.levelId === null) {
      return null;
    }
    return raw;
  }

  /**
   * Saves the serialized active match snapshot.
   * @param {object} serialized
   */
  function saveActiveMatch(serialized) {
    if (!serialized || typeof serialized !== 'object' || Array.isArray(serialized)) {
      return false;
    }
    return writeJson(KEYS.activeMatch, serialized);
  }

  /**
   * Clears the saved active match snapshot.
   */
  function clearActiveMatch() {
    return removeKey(KEYS.activeMatch);
  }

  const api = {
    PREFIX: PREFIX,
    getSettings: getSettings,
    saveSettings: saveSettings,
    getProgress: getProgress,
    saveProgress: saveProgress,
    getCurrentLevelIndex: getCurrentLevelIndex,
    advanceCursor: advanceCursor,
    addBonusWords: addBonusWords,
    buildCycleOrder: buildCycleOrder,
    getActiveMatch: getActiveMatch,
    saveActiveMatch: saveActiveMatch,
    clearActiveMatch: clearActiveMatch,
  };

  if (global) {
    global.TrocaletraStorage = api;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
