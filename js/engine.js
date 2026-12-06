(function (global) {
  'use strict';

  /**
   * Core game engine for Trocaletra (pt-BR word anagram game).
   * Compatible with classic <script defer> (HTTPS & file://) and Node require().
   */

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

  const VOWEL_ACCENT_RE = /[ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜ]/g;
  const DEFAULT_HINTS = 3;
  const DEFAULT_TIME_LIMIT = 300;
  const BONUS_WORDS_PER_HINT = 2;

  function hasOwn(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
  }

  function normalizeHintEntry(rawValue, wordLength) {
    if (Array.isArray(rawValue)) {
      const seen = Object.create(null);
      const clean = [];
      for (let i = 0; i < rawValue.length; i += 1) {
        const idx = rawValue[i];
        if (Number.isInteger(idx) && idx >= 0 && idx < wordLength && !seen[idx]) {
          seen[idx] = true;
          clean.push(idx);
        }
      }
      clean.sort(function (a, b) {
        return a - b;
      });
      return clean;
    }

    const count = Number(rawValue);
    if (Number.isFinite(count) && count > 0) {
      const clamped = Math.min(wordLength, Math.floor(count));
      const arr = [];
      for (let i = 0; i < clamped; i += 1) {
        arr.push(i);
      }
      return arr;
    }

    return [];
  }

  function shuffleArrayInPlace(arr) {
    for (let i = arr.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  /**
   * Normalizes a word or letter for matching:
   * trims, uppercases, maps accented vowels to plain ASCII vowels,
   * and strictly preserves Ç as Ç (Ç !== C). Never uses blind NFD stripping.
   * @param {string} str
   * @returns {string}
   */
  function normalizeKey(str) {
    if (str === null || str === undefined) return '';
    const trimmed = String(str).trim();
    if (!trimmed) return '';
    const composed = typeof trimmed.normalize === 'function' ? trimmed.normalize('NFC') : trimmed;
    return composed.toUpperCase().replace(VOWEL_ACCENT_RE, function (ch) {
      return VOWEL_ACCENT_MAP[ch] || ch;
    });
  }

  /**
   * Checks whether `key` can be formed from the multiset `trayLetters`,
   * treating Ç !== C.
   * @param {string} key
   * @param {string[]|string} trayLetters
   * @returns {boolean}
   */
  function canFormWord(key, trayLetters) {
    const normKey = normalizeKey(key);
    if (!normKey) return false;

    const source = Array.isArray(trayLetters)
      ? trayLetters
      : typeof trayLetters === 'string'
        ? Array.from(trayLetters)
        : null;
    if (!source || source.length === 0) return false;

    const counts = Object.create(null);
    for (let i = 0; i < source.length; i += 1) {
      const ch = normalizeKey(source[i]);
      if (!ch) continue;
      for (let j = 0; j < ch.length; j += 1) {
        const letter = ch[j];
        counts[letter] = (counts[letter] || 0) + 1;
      }
    }

    for (let i = 0; i < normKey.length; i += 1) {
      const ch = normKey[i];
      if (!counts[ch]) return false;
      counts[ch] -= 1;
    }

    return true;
  }

  /**
   * Returns the minimum number of main-grid words needed to unlock advancing (60%).
   * @param {{ words?: string[] }} level
   * @returns {number}
   */
  function getAdvanceThreshold(level) {
    const len = level && Array.isArray(level.words) ? level.words.length : 0;
    return Math.ceil(len * 0.6);
  }

  /**
   * Returns pt-BR metadata for a level challenge, or null for normal rounds.
   * @param {null | { type: string, anchorLetter?: string }} challenge
   * @returns {null | { type: string, badge: string, title: string, description: string, anchorLetter?: string }}
   */
  function getChallengeMeta(challenge) {
    if (!challenge || typeof challenge !== 'object') return null;

    if (challenge.type === 'anchor') {
      const anchorLetter = normalizeKey(challenge.anchorLetter || '');
      return {
        type: 'anchor',
        anchorLetter: anchorLetter,
        badge: anchorLetter ? 'Letra Âncora: ' + anchorLetter : 'Letra Âncora',
        title: 'Letra Âncora',
        description: anchorLetter
          ? 'Todas as palavras desta rodada precisam conter a letra ' + anchorLetter + '.'
          : 'Todas as palavras desta rodada precisam conter a letra âncora.',
      };
    }

    if (challenge.type === 'min4') {
      return {
        type: 'min4',
        badge: 'Mínimo 4 Letras',
        title: 'Mínimo 4 Letras',
        description: 'Valem apenas palavras com 4 ou mais letras na grade e nos bônus.',
      };
    }

    if (challenge.type === 'super8') {
      return {
        type: 'super8',
        badge: 'Super Bandeja',
        title: 'Super Bandeja',
        description: 'Bandeja especial com 8 letras para descobrir combinações maiores.',
      };
    }

    return null;
  }

  function sanitizeChallenge(challenge) {
    if (!challenge || typeof challenge !== 'object') return null;
    if (challenge.type === 'anchor') {
      return {
        type: 'anchor',
        anchorLetter: normalizeKey(challenge.anchorLetter || ''),
      };
    }
    if (challenge.type === 'min4') {
      return { type: 'min4' };
    }
    if (challenge.type === 'super8') {
      return { type: 'super8' };
    }
    return null;
  }

  function buildMultisetSignature(letters) {
    return letters.slice().sort().join('|');
  }

  function isSameMultiset(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    const normA = a.map(normalizeKey);
    const normB = b.map(normalizeKey);
    return buildMultisetSignature(normA) === buildMultisetSignature(normB);
  }

  /**
   * Creates or restores a match state from a level definition and optional saved snapshot.
   * Reaching 60% sets `canAdvance = true` silently without auto-advancing or ending the match.
   * @param {object} level
   * @param {object|null} [savedMatch]
   */
  function createMatchState(level, savedMatch) {
    if (!level || typeof level !== 'object') {
      throw new Error('TrocaletraEngine.createMatchState requires a valid level object.');
    }

    const letters = Array.isArray(level.letters) ? level.letters.map(normalizeKey).filter(Boolean) : [];
    const timeLimit =
      Number.isFinite(Number(level.timeLimit)) && Number(level.timeLimit) > 0
        ? Math.floor(Number(level.timeLimit))
        : DEFAULT_TIME_LIMIT;
    const challenge = sanitizeChallenge(level.challenge);

    const rawWords = Array.isArray(level.words) ? level.words : [];
    const rawBonus = Array.isArray(level.bonus) ? level.bonus : [];

    const mainMap = {};
    const words = [];
    for (let i = 0; i < rawWords.length; i += 1) {
      const display = String(rawWords[i]).trim();
      const key = normalizeKey(display);
      if (!key || hasOwn(mainMap, key)) continue;
      mainMap[key] = display;
      words.push(display);
    }

    const bonusMap = {};
    const bonus = [];
    for (let i = 0; i < rawBonus.length; i += 1) {
      const display = String(rawBonus[i]).trim();
      const key = normalizeKey(display);
      if (!key || hasOwn(mainMap, key) || hasOwn(bonusMap, key)) continue;
      bonusMap[key] = display;
      bonus.push(display);
    }

    const advanceThreshold = Math.ceil(words.length * 0.6);

    const foundWords = [];
    const foundWordsSeen = Object.create(null);
    const foundBonus = [];
    const foundBonusSeen = Object.create(null);
    const revealedHints = {};
    let tray = letters.slice();
    let score = 0;
    let hintsLeft = DEFAULT_HINTS;
    let bonusHintProgress = 0;
    let remainingSeconds = timeLimit;

    const canRestore = savedMatch && typeof savedMatch === 'object' && savedMatch.levelId === level.id;
    if (canRestore) {
      if (Array.isArray(savedMatch.foundWords)) {
        for (let i = 0; i < savedMatch.foundWords.length; i += 1) {
          const k = normalizeKey(savedMatch.foundWords[i]);
          if (k && hasOwn(mainMap, k) && !foundWordsSeen[k]) {
            foundWordsSeen[k] = true;
            foundWords.push(k);
          }
        }
      }

      if (Array.isArray(savedMatch.foundBonus)) {
        for (let i = 0; i < savedMatch.foundBonus.length; i += 1) {
          const k = normalizeKey(savedMatch.foundBonus[i]);
          if (k && hasOwn(bonusMap, k) && !foundBonusSeen[k]) {
            foundBonusSeen[k] = true;
            foundBonus.push(k);
          }
        }
      }

      if (savedMatch.revealedHints && typeof savedMatch.revealedHints === 'object') {
        const hintKeys = Object.keys(savedMatch.revealedHints);
        for (let i = 0; i < hintKeys.length; i += 1) {
          const k = normalizeKey(hintKeys[i]);
          if (!k || !hasOwn(mainMap, k)) continue;
          const indices = normalizeHintEntry(savedMatch.revealedHints[hintKeys[i]], k.length);
          if (indices.length > 0) {
            revealedHints[k] = indices;
          }
        }
      }

      if (Array.isArray(savedMatch.tray) && isSameMultiset(savedMatch.tray, letters)) {
        tray = savedMatch.tray.map(normalizeKey);
      }

      if (Number.isFinite(Number(savedMatch.score)) && Number(savedMatch.score) >= 0) {
        score = Math.floor(Number(savedMatch.score));
      }

      if (Number.isFinite(Number(savedMatch.hintsLeft)) && Number(savedMatch.hintsLeft) >= 0) {
        hintsLeft = Math.floor(Number(savedMatch.hintsLeft));
      }

      if (Number.isFinite(Number(savedMatch.bonusHintProgress))) {
        const prog = Math.floor(Number(savedMatch.bonusHintProgress));
        bonusHintProgress = prog >= 0 ? prog % BONUS_WORDS_PER_HINT : 0;
      }

      if (Number.isFinite(Number(savedMatch.remainingSeconds))) {
        remainingSeconds = Math.max(0, Math.min(timeLimit, Number(savedMatch.remainingSeconds)));
      }
    }

    const canAdvance = foundWords.length >= advanceThreshold;
    let status = 'playing';
    if (words.length > 0 && foundWords.length === words.length) {
      status = 'completed';
    } else if (remainingSeconds <= 0) {
      remainingSeconds = 0;
      status = 'timeout';
    }

    return {
      levelId: level.id,
      letters: letters,
      timeLimit: timeLimit,
      challenge: challenge,
      words: words,
      bonus: bonus,
      mainMap: mainMap,
      bonusMap: bonusMap,
      foundWords: foundWords,
      foundBonus: foundBonus,
      revealedHints: revealedHints,
      tray: tray,
      score: score,
      hintsLeft: hintsLeft,
      bonusHintProgress: bonusHintProgress,
      remainingSeconds: remainingSeconds,
      status: status,
      canAdvance: canAdvance,
      advanceThreshold: advanceThreshold,
    };
  }

  /**
   * Validates and submits a candidate word against the current match state.
   * @param {object} state
   * @param {string} rawWord
   */
  function submitWord(state, rawWord) {
    if (!state || typeof state !== 'object') {
      return { ok: false, reason: 'invalid_state' };
    }
    if (state.status !== 'playing') {
      return { ok: false, reason: state.status };
    }

    const key = normalizeKey(rawWord);
    if (!key) {
      return { ok: false, reason: 'empty' };
    }

    const minLength = state.challenge && state.challenge.type === 'min4' ? 4 : 3;
    if (key.length < minLength) {
      return { ok: false, reason: 'too_short', minLength: minLength };
    }

    if (state.challenge && state.challenge.type === 'anchor') {
      const anchorLetter = normalizeKey(state.challenge.anchorLetter || '');
      if (anchorLetter && key.indexOf(anchorLetter) === -1) {
        return { ok: false, reason: 'missing_anchor', anchorLetter: anchorLetter };
      }
    }

    if (!canFormWord(key, state.letters)) {
      return { ok: false, reason: 'invalid_letters' };
    }

    if (state.foundWords.indexOf(key) !== -1) {
      return {
        ok: false,
        reason: 'already_found',
        kind: 'main',
        key: key,
        display: state.mainMap[key],
      };
    }

    if (state.foundBonus.indexOf(key) !== -1) {
      return {
        ok: false,
        reason: 'already_found',
        kind: 'bonus',
        key: key,
        display: state.bonusMap[key],
      };
    }

    if (hasOwn(state.mainMap, key)) {
      state.foundWords.push(key);
      const len = key.length;
      const isFullWord = len === state.letters.length;
      const points = 10 * len + (isFullWord ? 20 : 0);
      state.score += points;
      state.canAdvance = state.foundWords.length >= state.advanceThreshold;

      const completed = state.words.length > 0 && state.foundWords.length === state.words.length;
      if (completed) {
        state.status = 'completed';
      }

      return {
        ok: true,
        kind: 'main',
        key: key,
        display: state.mainMap[key],
        points: points,
        isFullWord: isFullWord,
        completed: completed,
      };
    }

    if (hasOwn(state.bonusMap, key)) {
      state.foundBonus.push(key);
      const len = key.length;
      const points = 50 + 10 * Math.max(0, len - 3);
      state.score += points;
      state.bonusHintProgress += 1;

      let bonusHintEarned = false;
      if (state.bonusHintProgress >= BONUS_WORDS_PER_HINT) {
        state.bonusHintProgress -= BONUS_WORDS_PER_HINT;
        state.hintsLeft += 1;
        bonusHintEarned = true;
      }

      return {
        ok: true,
        kind: 'bonus',
        key: key,
        display: state.bonusMap[key],
        points: points,
        bonusHintEarned: bonusHintEarned,
      };
    }

    return { ok: false, reason: 'not_found' };
  }

  /**
   * Reveals random letter positions of an unfound main-grid word using a hint.
   * Words > 4 letters reveal 2 letters; 3-4 letter words reveal 1 letter.
   * Prefers words with fewest revealed letters, then shortest length,
   * avoids index 0 first, and avoids revealing the last unrevealed letter (len - 1 max)
   * unless all unfound words already have len - 1 letters revealed.
   * @param {object} state
   */
  function useHint(state) {
    if (!state || typeof state !== 'object') {
      return { ok: false, reason: 'invalid_state' };
    }
    if (state.status !== 'playing') {
      return { ok: false, reason: state.status };
    }
    if (state.hintsLeft <= 0) {
      return { ok: false, reason: 'no_hints' };
    }

    const foundSet = Object.create(null);
    for (let i = 0; i < state.foundWords.length; i += 1) {
      foundSet[state.foundWords[i]] = true;
    }

    const candidates = [];
    const mainKeys = Object.keys(state.mainMap);
    for (let i = 0; i < mainKeys.length; i += 1) {
      const key = mainKeys[i];
      if (foundSet[key]) continue;
      const revealedIndices = normalizeHintEntry(
        state.revealedHints && state.revealedHints[key],
        key.length
      );
      if (revealedIndices.length < key.length) {
        candidates.push({
          key: key,
          display: state.mainMap[key],
          length: key.length,
          revealedIndices: revealedIndices,
          revealedCount: revealedIndices.length,
          order: i,
        });
      }
    }

    if (candidates.length === 0) {
      return { ok: false, reason: 'no_words' };
    }

    const underCap = candidates.filter(function (item) {
      return item.revealedCount < item.length - 1;
    });
    const pool = underCap.length > 0 ? underCap : candidates;

    pool.sort(function (a, b) {
      if (a.revealedCount !== b.revealedCount) return a.revealedCount - b.revealedCount;
      if (a.length !== b.length) return a.length - b.length;
      return a.order - b.order;
    });

    const chosen = pool[0];
    const targetReveal = chosen.length > 4 ? 2 : 1;
    const maxAllowed =
      underCap.length > 0
        ? Math.max(1, chosen.length - 1 - chosen.revealedCount)
        : chosen.length - chosen.revealedCount;
    const toReveal = Math.min(targetReveal, maxAllowed);

    const revealedSet = Object.create(null);
    for (let i = 0; i < chosen.revealedIndices.length; i += 1) {
      revealedSet[chosen.revealedIndices[i]] = true;
    }

    const nonFirst = [];
    let hasFirst = false;
    for (let idx = 0; idx < chosen.length; idx += 1) {
      if (revealedSet[idx]) continue;
      if (idx === 0) {
        hasFirst = true;
      } else {
        nonFirst.push(idx);
      }
    }

    shuffleArrayInPlace(nonFirst);
    const picked = nonFirst.slice(0, toReveal);
    if (picked.length < toReveal && hasFirst) {
      picked.push(0);
    }
    picked.sort(function (a, b) {
      return a - b;
    });

    const updated = chosen.revealedIndices.concat(picked).sort(function (a, b) {
      return a - b;
    });

    if (!state.revealedHints || typeof state.revealedHints !== 'object') {
      state.revealedHints = {};
    }
    state.revealedHints[chosen.key] = updated;
    state.hintsLeft -= 1;

    return {
      ok: true,
      key: chosen.key,
      display: chosen.display,
      hintIndices: updated.slice(),
      newlyRevealed: picked.slice(),
      hintCount: updated.length,
      hintsLeft: state.hintsLeft,
    };
  }

  /**
   * Shuffles `state.tray` in-place via Fisher-Yates, guaranteeing a different order if possible.
   * @param {object} state
   * @returns {string[]}
   */
  function shuffleTray(state) {
    if (!state || !Array.isArray(state.tray) || state.tray.length <= 1) {
      return state && state.tray ? state.tray : [];
    }

    const original = state.tray.slice();
    const len = original.length;
    let hasDistinct = false;
    for (let i = 1; i < len; i += 1) {
      if (original[i] !== original[0]) {
        hasDistinct = true;
        break;
      }
    }

    if (!hasDistinct) {
      return state.tray;
    }

    const candidate = original.slice();
    for (let attempt = 0; attempt < 12; attempt += 1) {
      for (let i = len - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = candidate[i];
        candidate[i] = candidate[j];
        candidate[j] = tmp;
      }
      for (let k = 0; k < len; k += 1) {
        if (candidate[k] !== original[k]) {
          state.tray = candidate;
          return state.tray;
        }
      }
    }

    // Fallback deterministic swap if random attempts matched original order
    for (let i = 0; i < len; i += 1) {
      for (let j = i + 1; j < len; j += 1) {
        if (candidate[i] !== candidate[j]) {
          const tmp = candidate[i];
          candidate[i] = candidate[j];
          candidate[j] = tmp;
          state.tray = candidate;
          return state.tray;
        }
      }
    }

    state.tray = candidate;
    return state.tray;
  }

  /**
   * Groups main-grid and bonus words by ascending length for display.
   * Within each group, main words (pt-BR alphabetical) appear first,
   * followed by bonus words (pt-BR alphabetical).
   * @param {object} state
   * @returns {Array<{ length: number, mainCount: number, foundMainCount: number, bonusCount: number, foundBonusCount: number, items: Array<{ key: string, display: string, length: number, found: boolean, hintCount: number, isBonus: boolean }> }>}
   */
  function getGridGroups(state) {
    if (!state || !state.mainMap) return [];

    const foundMainSet = Object.create(null);
    if (Array.isArray(state.foundWords)) {
      for (let i = 0; i < state.foundWords.length; i += 1) {
        foundMainSet[state.foundWords[i]] = true;
      }
    }

    const foundBonusSet = Object.create(null);
    if (Array.isArray(state.foundBonus)) {
      for (let i = 0; i < state.foundBonus.length; i += 1) {
        foundBonusSet[state.foundBonus[i]] = true;
      }
    }

    const groupsByLen = Object.create(null);

    function ensureBucket(len) {
      if (!groupsByLen[len]) {
        groupsByLen[len] = {
          mainItems: [],
          bonusItems: [],
          foundMainCount: 0,
          foundBonusCount: 0,
        };
      }
      return groupsByLen[len];
    }

    const mainKeys = Object.keys(state.mainMap);
    for (let i = 0; i < mainKeys.length; i += 1) {
      const key = mainKeys[i];
      const display = state.mainMap[key];
      const len = key.length;
      const found = Boolean(foundMainSet[key]);
      const bucket = ensureBucket(len);
      if (found) bucket.foundMainCount += 1;
      const hintIndices = normalizeHintEntry(state.revealedHints && state.revealedHints[key], len);
      bucket.mainItems.push({
        key: key,
        display: display,
        length: len,
        found: found,
        hintIndices: hintIndices,
        hintCount: hintIndices.length,
        isBonus: false,
      });
    }

    if (state.bonusMap && typeof state.bonusMap === 'object') {
      const bonusKeys = Object.keys(state.bonusMap);
      for (let i = 0; i < bonusKeys.length; i += 1) {
        const key = bonusKeys[i];
        const display = state.bonusMap[key];
        const len = key.length;
        const found = Boolean(foundBonusSet[key]);
        const bucket = ensureBucket(len);
        if (found) bucket.foundBonusCount += 1;
        bucket.bonusItems.push({
          key: key,
          display: display,
          length: len,
          found: found,
          hintIndices: [],
          hintCount: 0,
          isBonus: true,
        });
      }
    }

    const lengths = Object.keys(groupsByLen)
      .map(Number)
      .sort(function (a, b) {
        return a - b;
      });

    return lengths.map(function (len) {
      const bucket = groupsByLen[len];
      const mainSorted = bucket.mainItems.sort(function (a, b) {
        return a.display.localeCompare(b.display, 'pt-BR');
      });
      const bonusSorted = bucket.bonusItems.sort(function (a, b) {
        return a.display.localeCompare(b.display, 'pt-BR');
      });
      return {
        length: len,
        mainCount: mainSorted.length,
        foundMainCount: bucket.foundMainCount,
        bonusCount: bonusSorted.length,
        foundBonusCount: bucket.foundBonusCount,
        items: mainSorted.concat(bonusSorted),
      };
    });
  }

  /**
   * Returns a flat list of all match words (main and bonus) sorted by ascending length,
   * main words before bonus words within the same length, then pt-BR alphabetical order.
   * @param {object} state
   * @returns {Array<{ key: string, display: string, length: number, found: boolean, hintCount: number, isBonus: boolean, isFullLength: boolean }>}
   */
  function getFlatWordList(state) {
    if (!state || !state.mainMap) return [];
    const fullLen = Array.isArray(state.letters) ? state.letters.length : 0;
    const groups = getGridGroups(state);
    const flat = [];

    for (let i = 0; i < groups.length; i += 1) {
      const items = groups[i].items;
      for (let j = 0; j < items.length; j += 1) {
        const item = items[j];
        flat.push({
          key: item.key,
          display: item.display,
          length: item.length,
          found: item.found,
          hintIndices: item.hintIndices.slice(),
          hintCount: item.hintCount,
          isBonus: item.isBonus,
          isFullLength: fullLen > 0 && item.length === fullLen,
        });
      }
    }

    return flat;
  }

  /**
   * Serializes the mutable match state into a JSON-safe snapshot.
   * @param {object} state
   */
  function serializeMatch(state) {
    if (!state || typeof state !== 'object') return null;
    const hintsCopy = {};
    if (state.revealedHints && typeof state.revealedHints === 'object') {
      const hintKeys = Object.keys(state.revealedHints);
      for (let i = 0; i < hintKeys.length; i += 1) {
        const k = hintKeys[i];
        const indices = normalizeHintEntry(state.revealedHints[k], k.length);
        if (indices.length > 0) {
          hintsCopy[k] = indices.slice();
        }
      }
    }
    return {
      levelId: state.levelId,
      foundWords: Array.isArray(state.foundWords) ? state.foundWords.slice() : [],
      foundBonus: Array.isArray(state.foundBonus) ? state.foundBonus.slice() : [],
      revealedHints: hintsCopy,
      tray: Array.isArray(state.tray) ? state.tray.slice() : [],
      score: state.score || 0,
      hintsLeft: Number.isFinite(state.hintsLeft) ? state.hintsLeft : DEFAULT_HINTS,
      bonusHintProgress: Number.isFinite(state.bonusHintProgress) ? state.bonusHintProgress : 0,
      remainingSeconds: Number.isFinite(state.remainingSeconds) ? state.remainingSeconds : 0,
      status: state.status || 'playing',
    };
  }

  /**
   * Advances the countdown timer by `deltaSeconds`, setting status = 'timeout' at 0.
   * @param {object} state
   * @param {number} deltaSeconds
   */
  function tickTimer(state, deltaSeconds) {
    if (!state || typeof state !== 'object') return state;
    if (state.status !== 'playing') return state;

    const dt = Number(deltaSeconds);
    if (Number.isFinite(dt) && dt > 0) {
      state.remainingSeconds = Math.max(0, state.remainingSeconds - dt);
    }

    if (state.remainingSeconds <= 0) {
      state.remainingSeconds = 0;
      state.status = 'timeout';
    }

    return state;
  }

  const api = {
    normalizeKey: normalizeKey,
    canFormWord: canFormWord,
    getAdvanceThreshold: getAdvanceThreshold,
    getChallengeMeta: getChallengeMeta,
    createMatchState: createMatchState,
    submitWord: submitWord,
    useHint: useHint,
    shuffleTray: shuffleTray,
    getGridGroups: getGridGroups,
    getFlatWordList: getFlatWordList,
    serializeMatch: serializeMatch,
    tickTimer: tickTimer,
  };

  if (global) {
    global.TrocaletraEngine = api;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this);
