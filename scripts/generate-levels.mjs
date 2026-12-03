#!/usr/bin/env node
/**
 * Deterministic pt-BR level generator for Trocaletra.
 *
 * Fetches verified pt-BR lexicons, filters and tiers words while strictly
 * treating Ç as a distinct letter from C, builds 200 curated levels (160 normal
 * + 40 rotating challenges), audits all constraints, and writes
 * trocaletra/js/levels-data.js.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const OUTPUT_PATH = path.resolve(__dirname, '../js/levels-data.js');

const SOURCES = {
  br: 'https://www.ime.usp.br/~pf/dicios/br-utf8.txt',
  icf: 'https://raw.githubusercontent.com/fserb/pt-br/master/icf',
  lexico: 'https://raw.githubusercontent.com/fserb/pt-br/master/lexico',
  freq: 'https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/pt_br/pt_br_50k.txt',
};

const VALID_WORD_RE = /^[a-záàâãéêíóôõúç]+$/;
const HAS_VOWEL_RE = /[aeiouáàâãéêíóôõú]/;

// Explicit vowel accent map preserving Ç as Ç (never blind NFD stripping).
const ACCENT_MAP = {
  Á: 'A', À: 'A', Â: 'A', Ã: 'A', Ä: 'A',
  É: 'E', È: 'E', Ê: 'E', Ë: 'E',
  Í: 'I', Ì: 'I', Î: 'I', Ï: 'I',
  Ó: 'O', Ò: 'O', Ô: 'O', Õ: 'O', Ö: 'O',
  Ú: 'U', Ù: 'U', Û: 'U', Ü: 'U',
};

// Profanity, slurs, acronyms, and non-pt-BR clitic/subtitle artifacts.
const BLOCKLIST = new Set([
  'arrombado', 'arrombada', 'arrombados', 'arrombadas',
  'babaca', 'babacas', 'bicha', 'bichas', 'boquete', 'boquetes',
  'bosta', 'bostas', 'buceta', 'bucetas', 'cagado', 'cagada',
  'cagão', 'cagona', 'cagar', 'cago', 'caralho', 'caralhos',
  'corna', 'cornas', 'corno', 'cornos', 'crioulo', 'crioula',
  'cu', 'cus', 'cuzão', 'cuzona', 'foda', 'fodas', 'fode',
  'fodem', 'foder', 'fodeu', 'fodia', 'fodido', 'fodida',
  'merda', 'merdas', 'otária', 'otário', 'peido', 'peidar',
  'piroca', 'pirocas', 'porra', 'porras', 'punheta', 'punhetas',
  'puta', 'putas', 'puto', 'putos', 'putaria',
  'retardado', 'retardada', 'sapatão', 'siririca', 'traveco',
  'viado', 'viados', 'xoxota', 'xoxotas',
  // Foreign articles/clitics/acronyms/Roman numerals
  'las', 'los', 'del', 'van', 'von', 'san', 'etc', 'ois',
  'iii', 'vii', 'viii', 'xiii', 'xvii',
]);

// Repetitive verb conjugations to avoid in bonus words when non-lemma.
const OBSCURE_VERB_RE =
  /(?:aram|arão|arem|ares|aria|ariam|arias|asse|assem|asses|aste|astes|avam|avas|eram|erão|erem|eres|eria|eriam|erias|esse|essem|esses|este|estes|iram|irão|irem|ires|iria|iriam|irias|isse|issem|isses|iste|istes|amos|emos|imos|eis|ará|erá|irá|arás|erás|irás|arei|erei|irei|ara|era|ira|aras|eras|iras)$/;

function normalizeKey(str) {
  const upper = String(str).trim().toLocaleUpperCase('pt-BR');
  let out = '';
  for (const ch of upper) {
    out += ACCENT_MAP[ch] || ch;
  }
  return out;
}

function multisetSignature(key) {
  return [...key].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).join('');
}

function canFormWord(key, letters) {
  const counts = new Map();
  for (const ch of letters) {
    counts.set(ch, (counts.get(ch) || 0) + 1);
  }
  for (const ch of key) {
    const c = counts.get(ch) || 0;
    if (c === 0) return false;
    counts.set(ch, c - 1);
  }
  return true;
}

function createRng(seed) {
  let state = seed >>> 0;
  return function nextRandom() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleInPlace(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function sortWords(words) {
  return [...words].sort(
    (a, b) => a.length - b.length || a.localeCompare(b, 'pt-BR')
  );
}

function computeTimeLimit(wordCount) {
  const clamped = Math.max(14, Math.min(46, wordCount));
  const raw = 300 + ((clamped - 14) / (46 - 14)) * 300;
  return Math.max(300, Math.min(600, Math.round(raw / 30) * 30));
}

async function fetchSources() {
  console.log('Fetching pt-BR lexicon sources...');
  const [brText, icfText, lexText, freqText] = await Promise.all([
    fetch(SOURCES.br).then((r) => {
      if (!r.ok) throw new Error(`Failed to fetch br-utf8.txt: ${r.status}`);
      return r.text();
    }),
    fetch(SOURCES.icf).then((r) => {
      if (!r.ok) throw new Error(`Failed to fetch icf: ${r.status}`);
      return r.text();
    }),
    fetch(SOURCES.lexico).then((r) => {
      if (!r.ok) throw new Error(`Failed to fetch lexico: ${r.status}`);
      return r.text();
    }),
    fetch(SOURCES.freq).then((r) => {
      if (!r.ok) throw new Error(`Failed to fetch pt_br_50k.txt: ${r.status}`);
      return r.text();
    }),
  ]);
  return { brText, icfText, lexText, freqText };
}

function buildVocabulary({ brText, icfText, lexText, freqText }) {
  const brSet = new Set();
  for (const line of brText.split(/\r?\n/)) {
    const w = line.trim();
    if (w.length >= 3 && w.length <= 8 && VALID_WORD_RE.test(w) && HAS_VOWEL_RE.test(w)) {
      if (!BLOCKLIST.has(w)) brSet.add(w);
    }
  }

  const lexSet = new Set();
  for (const line of lexText.split(/\r?\n/)) {
    const w = line.trim();
    if (w.length >= 3 && w.length <= 8 && VALID_WORD_RE.test(w)) {
      lexSet.add(w);
    }
  }

  const icfMap = new Map();
  for (const line of icfText.split(/\r?\n/)) {
    const idx = line.indexOf(',');
    if (idx <= 0) continue;
    const w = line.slice(0, idx).trim();
    const val = parseFloat(line.slice(idx + 1));
    if (w.length >= 3 && w.length <= 8 && VALID_WORD_RE.test(w) && Number.isFinite(val)) {
      icfMap.set(w, val);
    }
  }

  const freqMap = new Map();
  for (const line of freqText.split(/\r?\n/)) {
    const parts = line.trim().split(/\s+/);
    if (parts.length < 2) continue;
    const w = parts[0];
    const count = parseInt(parts[1], 10);
    if (w.length >= 3 && w.length <= 8 && VALID_WORD_RE.test(w) && Number.isFinite(count)) {
      freqMap.set(w, count);
    }
  }

  // Filter out truncated clitic infinitives (e.g. "ajudá" from "ajudá-lo", "fazê" from "fazê-lo").
  const isTruncatedClitic = (w) =>
    (freqMap.get(w) || 0) < 20 &&
    ((w.endsWith('á') && brSet.has(w.slice(0, -1) + 'ar')) ||
      (w.endsWith('ê') && brSet.has(w.slice(0, -1) + 'er')) ||
      (w.endsWith('ô') && brSet.has(w.slice(0, -1) + 'or')));

  // Deduplicate by normalizeKey globally, preferring highest everyday frequency then lexico/ICF.
  const byKey = new Map();
  const sortedBrWords = [...brSet].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  for (const w of sortedBrWords) {
    if (!icfMap.has(w) && !lexSet.has(w)) continue;
    if (isTruncatedClitic(w)) continue;

    const f = freqMap.get(w) || 0;
    const icf = icfMap.get(w) ?? 23.0;
    const inLex = lexSet.has(w);
    const key = normalizeKey(w);
    const isObscureVerb = !inLex && f === 0 && OBSCURE_VERB_RE.test(w);

    const isEveryday =
      key.length === 3
        ? (inLex && f >= 150) || f >= 1500
        : f >= 200 || (f >= 60 && icf <= 15.8) || (inLex && f >= 20 && icf <= 15.0);

    const entry = {
      w,
      upper: w.toLocaleUpperCase('pt-BR'),
      key,
      len: key.length,
      f,
      icf,
      inLex,
      isObscureVerb,
      isEveryday,
    };

    const prev = byKey.get(key);
    if (
      !prev ||
      entry.f > prev.f ||
      (entry.f === prev.f &&
        (entry.inLex !== prev.inLex ? entry.inLex : entry.icf < prev.icf))
    ) {
      byKey.set(key, entry);
    }
  }

  const bySig = new Map();
  for (const entry of byKey.values()) {
    const sig = multisetSignature(entry.key);
    let list = bySig.get(sig);
    if (!list) {
      list = [];
      bySig.set(sig, list);
    }
    list.push(entry);
  }

  return { byKey, bySig };
}

function getAllSubwords(sortedChars, bySig) {
  const n = sortedChars.length;
  const seenSigs = new Set();
  const results = [];
  for (let mask = 1; mask < 1 << n; mask++) {
    let bits = 0;
    let sig = '';
    for (let i = 0; i < n; i++) {
      if (mask & (1 << i)) {
        sig += sortedChars[i];
        bits++;
      }
    }
    if (bits < 3 || seenSigs.has(sig)) continue;
    seenSigs.add(sig);
    const entries = bySig.get(sig);
    if (entries) results.push(...entries);
  }
  return results;
}

function selectBonusWords(candidates, minCount, maxCount = 16) {
  const ranked = [...candidates]
    .filter((e) => !e.isObscureVerb)
    .sort((a, b) => {
      if (a.inLex !== b.inLex) return a.inLex ? -1 : 1;
      if ((a.len >= 4) !== (b.len >= 4)) return a.len >= 4 ? -1 : 1;
      if ((a.f > 0) !== (b.f > 0)) return a.f > 0 ? -1 : 1;
      if (a.icf !== b.icf) return a.icf - b.icf;
      return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
    });

  const picked = [];
  const nonLexStemCount = new Map();
  for (const e of ranked) {
    if (!e.inLex && e.f === 0) {
      const stem = e.key.slice(0, Math.min(4, e.key.length));
      const count = nonLexStemCount.get(stem) || 0;
      if (count >= 1) continue;
      nonLexStemCount.set(stem, count + 1);
    }
    picked.push(e);
    if (picked.length >= maxCount) break;
  }

  return picked.length >= minCount ? picked : null;
}

function buildTrayLetters(sig, fullWordKeys, rng) {
  const chars = [...sig];
  const fullSet = new Set(fullWordKeys);
  for (let attempt = 0; attempt < 12; attempt++) {
    const candidate = [...chars];
    shuffleInPlace(candidate, rng);
    if (!fullSet.has(candidate.join(''))) {
      return candidate;
    }
  }
  // Fallback deterministic rotation if every shuffle matched a full word.
  return [...chars.slice(1), chars[0]];
}

function generateLevels(vocab, rng) {
  const { byKey, bySig } = vocab;

  // Gather candidate seed multisets for 6, 7, and 8 letters.
  const seedSigsByLen = { 6: new Set(), 7: new Set(), 8: new Set() };
  for (const e of byKey.values()) {
    if ((e.len === 6 || e.len === 7 || e.len === 8) && e.isEveryday && e.inLex && e.f >= 300) {
      seedSigsByLen[e.len].add(multisetSignature(e.key));
    }
  }

  // Precompute subwords for all seed signatures deterministically.
  const subwordCache = new Map();
  for (const len of [6, 7, 8]) {
    const sortedSigs = [...seedSigsByLen[len]].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    for (const sig of sortedSigs) {
      subwordCache.set(sig, getAllSubwords([...sig], bySig));
    }
  }

  // Helper to evaluate a candidate for a slot type.
  function tryBuildNormal(sig, len) {
    const sub = subwordCache.get(sig);
    const main = sub.filter((e) => e.isEveryday);
    if (!main.some((e) => e.len === len)) return null;
    if (main.length < 14 || main.length > 44) return null;
    const bonus = selectBonusWords(
      sub.filter((e) => !e.isEveryday),
      5,
      16
    );
    if (!bonus) return null;
    return { sig, len, main, bonus, challenge: null };
  }

  function tryBuildMin4(sig) {
    const sub = subwordCache.get(sig);
    const main = sub.filter((e) => e.isEveryday && e.len >= 4);
    if (!main.some((e) => e.len === 7)) return null;
    if (main.length < 14 || main.length > 44) return null;
    const bonus = selectBonusWords(
      sub.filter((e) => !e.isEveryday && e.len >= 4),
      5,
      16
    );
    if (!bonus) return null;
    return { sig, len: 7, main, bonus, challenge: { type: 'min4' } };
  }

  function tryBuildSuper8(sig) {
    const sub = subwordCache.get(sig);
    const main = sub.filter((e) => e.isEveryday);
    if (!main.some((e) => e.len === 8)) return null;
    if (main.length < 22 || main.length > 50) return null;
    const bonus = selectBonusWords(
      sub.filter((e) => !e.isEveryday),
      6,
      18
    );
    if (!bonus) return null;
    return { sig, len: 8, main, bonus, challenge: { type: 'super8' } };
  }

  function tryBuildAnchor(sig, len, preferredLetters) {
    const sub = subwordCache.get(sig);
    const uniqChars = [...new Set(sig)];
    // Order candidate anchor letters deterministically, preferring underrepresented ones.
    uniqChars.sort((a, b) => {
      const aCount = preferredLetters.get(a) || 0;
      const bCount = preferredLetters.get(b) || 0;
      if (aCount !== bCount) return aCount - bCount;
      // Prefer consonants and Ç as interesting anchors over A/E/O when tied.
      const aCons = 'AEIOU'.includes(a) ? 1 : 0;
      const bCons = 'AEIOU'.includes(b) ? 1 : 0;
      if (aCons !== bCons) return aCons - bCons;
      return a < b ? -1 : a > b ? 1 : 0;
    });

    for (const ch of uniqChars) {
      const main = sub.filter((e) => e.isEveryday && e.key.includes(ch));
      if (!main.some((e) => e.len === len)) continue;
      if (main.length < 14 || main.length > 44) continue;
      const bonus = selectBonusWords(
        sub.filter((e) => !e.isEveryday && e.key.includes(ch)),
        5,
        16
      );
      if (!bonus) continue;
      return { sig, len, main, bonus, challenge: { type: 'anchor', anchorLetter: ch } };
    }
    return null;
  }

  // Shuffle seed lists deterministically.
  const sigs6 = shuffleInPlace(
    [...seedSigsByLen[6]].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
    rng
  );
  const sigs7 = shuffleInPlace(
    [...seedSigsByLen[7]].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
    rng
  );
  const sigs8 = shuffleInPlace(
    [...seedSigsByLen[8]].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
    rng
  );

  const usedSigs = new Set();
  const anchorLetterUsage = new Map();

  // 1. Build 40 challenge levels (indices 4, 9, 14, ..., 199) rotating anchor, min4, super8.
  const challenges = [];
  let idx6 = 0;
  let idx7 = 0;
  let idx8 = 0;

  for (let c = 0; c < 40; c++) {
    const kind = c % 3;
    let built = null;

    if (kind === 0) {
      // anchor: alternate 6-letter and 7-letter
      const targetLen = c % 2 === 0 ? 6 : 7;
      const pool = targetLen === 6 ? sigs6 : sigs7;
      for (const sig of pool) {
        if (usedSigs.has(sig)) continue;
        built = tryBuildAnchor(sig, targetLen, anchorLetterUsage);
        if (built) {
          anchorLetterUsage.set(
            built.challenge.anchorLetter,
            (anchorLetterUsage.get(built.challenge.anchorLetter) || 0) + 1
          );
          break;
        }
      }
    } else if (kind === 1) {
      // min4 (7 letters)
      while (idx7 < sigs7.length) {
        const sig = sigs7[idx7++];
        if (usedSigs.has(sig)) continue;
        built = tryBuildMin4(sig);
        if (built) break;
      }
    } else {
      // super8 (8 letters)
      while (idx8 < sigs8.length) {
        const sig = sigs8[idx8++];
        if (usedSigs.has(sig)) continue;
        built = tryBuildSuper8(sig);
        if (built) break;
      }
    }

    if (!built) {
      throw new Error(`Failed to generate challenge #${c} (kind=${kind})`);
    }
    usedSigs.add(built.sig);
    challenges.push(built);
  }

  // 2. Build 160 normal levels: 80 of 6 letters (~10 with Ç) and 80 of 7 letters (~12 with Ç).
  const normal6 = [];
  const normal6Ced = sigs6.filter((s) => s.includes('Ç') && !usedSigs.has(s));
  const normal6Rest = sigs6.filter((s) => !s.includes('Ç') && !usedSigs.has(s));

  for (const sig of normal6Ced) {
    if (normal6.length >= 10) break;
    const built = tryBuildNormal(sig, 6);
    if (built) {
      usedSigs.add(sig);
      normal6.push(built);
    }
  }
  for (const sig of normal6Rest) {
    if (normal6.length >= 80) break;
    const built = tryBuildNormal(sig, 6);
    if (built) {
      usedSigs.add(sig);
      normal6.push(built);
    }
  }

  const normal7 = [];
  const normal7Ced = sigs7.filter((s) => s.includes('Ç') && !usedSigs.has(s));
  const normal7Rest = sigs7.filter((s) => !s.includes('Ç') && !usedSigs.has(s));

  for (const sig of normal7Ced) {
    if (normal7.length >= 13) break;
    const built = tryBuildNormal(sig, 7);
    if (built) {
      usedSigs.add(sig);
      normal7.push(built);
    }
  }
  for (const sig of normal7Rest) {
    if (normal7.length >= 80) break;
    const built = tryBuildNormal(sig, 7);
    if (built) {
      usedSigs.add(sig);
      normal7.push(built);
    }
  }

  if (normal6.length !== 80 || normal7.length !== 80) {
    throw new Error(`Insufficient normal levels: 6=${normal6.length}, 7=${normal7.length}`);
  }

  // Mix 6-letter and 7-letter normal levels evenly across all 160 normal slots (no linear escalation).
  const normals = shuffleInPlace([...normal6, ...normal7], rng);

  // Assemble final 200 levels with challenges at indices 4, 9, 14, ..., 199.
  const levels = [];
  let normalPtr = 0;
  let challengePtr = 0;

  for (let i = 0; i < 200; i++) {
    const raw = i % 5 === 4 ? challenges[challengePtr++] : normals[normalPtr++];
    const words = sortWords(raw.main.map((e) => e.upper));
    const bonus = sortWords(raw.bonus.map((e) => e.upper));
    const fullWordKeys = raw.main.filter((e) => e.len === raw.len).map((e) => e.key);
    const letters = buildTrayLetters(raw.sig, fullWordKeys, rng);
    const timeLimit = computeTimeLimit(words.length);

    levels.push({
      id: i + 1,
      letters,
      timeLimit,
      challenge: raw.challenge,
      words,
      bonus,
    });
  }

  return levels;
}

function auditLevels(levels) {
  const violations = [];
  const seenSigs = new Set();

  let normal6Count = 0;
  let normal7Count = 0;
  let cedillaCount = 0;
  const challengeCounts = { anchor: 0, min4: 0, super8: 0 };

  if (levels.length !== 200) {
    violations.push(`Expected 200 levels, got ${levels.length}`);
  }

  for (let i = 0; i < levels.length; i++) {
    const lvl = levels[i];
    if (lvl.id !== i + 1) {
      violations.push(`Level index ${i} has id ${lvl.id}`);
    }

    const sig = multisetSignature(lvl.letters.join(''));
    if (seenSigs.has(sig)) {
      violations.push(`Level ${lvl.id} duplicates letter multiset ${sig}`);
    }
    seenSigs.add(sig);

    if (lvl.letters.includes('Ç')) cedillaCount++;

    const isChallengeIdx = i % 5 === 4;
    if (isChallengeIdx) {
      if (!lvl.challenge) {
        violations.push(`Level ${lvl.id} (index ${i}) missing challenge`);
      } else {
        const expectedTypes = ['anchor', 'min4', 'super8'];
        const expectedType = expectedTypes[((i - 4) / 5) % 3];
        if (lvl.challenge.type !== expectedType) {
          violations.push(
            `Level ${lvl.id} challenge type=${lvl.challenge.type}, expected=${expectedType}`
          );
        }
        challengeCounts[lvl.challenge.type] =
          (challengeCounts[lvl.challenge.type] || 0) + 1;
      }
    } else {
      if (lvl.challenge !== null) {
        violations.push(`Level ${lvl.id} (index ${i}) should have challenge: null`);
      }
      if (lvl.letters.length === 6) normal6Count++;
      else if (lvl.letters.length === 7) normal7Count++;
      else violations.push(`Normal level ${lvl.id} has invalid letter count ${lvl.letters.length}`);
    }

    const type = lvl.challenge?.type || 'normal';
    const minWords = type === 'super8' ? 22 : 14;
    const maxWords = type === 'super8' ? 50 : 44;
    const minBonus = type === 'super8' ? 6 : 5;

    if (lvl.words.length < minWords || lvl.words.length > maxWords) {
      violations.push(
        `Level ${lvl.id} (${type}) words.length=${lvl.words.length} outside ${minWords}..${maxWords}`
      );
    }
    if (lvl.bonus.length < minBonus) {
      violations.push(`Level ${lvl.id} (${type}) bonus.length=${lvl.bonus.length} < ${minBonus}`);
    }

    if (lvl.timeLimit < 300 || lvl.timeLimit > 600 || lvl.timeLimit % 30 !== 0) {
      violations.push(`Level ${lvl.id} invalid timeLimit=${lvl.timeLimit}`);
    }

    if (type === 'min4' && lvl.letters.length !== 7) {
      violations.push(`Level ${lvl.id} (min4) must have 7 letters`);
    }
    if (type === 'super8' && lvl.letters.length !== 8) {
      violations.push(`Level ${lvl.id} (super8) must have 8 letters`);
    }
    if (type === 'anchor') {
      if (lvl.letters.length !== 6 && lvl.letters.length !== 7) {
        violations.push(`Level ${lvl.id} (anchor) must have 6 or 7 letters`);
      }
      if (!lvl.letters.includes(lvl.challenge.anchorLetter)) {
        violations.push(`Level ${lvl.id} anchorLetter ${lvl.challenge.anchorLetter} not in letters`);
      }
    }

    const hasFullLengthWord = lvl.words.some((w) => w.length === lvl.letters.length);
    if (!hasFullLengthWord) {
      violations.push(`Level ${lvl.id} has no full-length word in words`);
    }

    const seenKeys = new Set();
    for (const [listName, list] of [
      ['words', lvl.words],
      ['bonus', lvl.bonus],
    ]) {
      for (const word of list) {
        const key = normalizeKey(word);
        if (seenKeys.has(key)) {
          violations.push(`Level ${lvl.id} duplicate normalizeKey '${key}' across/within lists`);
        }
        seenKeys.add(key);

        if (!canFormWord(key, lvl.letters)) {
          violations.push(`Level ${lvl.id} (${listName}) '${word}' cannot be formed from ${lvl.letters.join('')}`);
        }
        if (type === 'min4' && word.length < 4) {
          violations.push(`Level ${lvl.id} (min4, ${listName}) '${word}' has length < 4`);
        }
        if (type === 'anchor' && !key.includes(lvl.challenge.anchorLetter)) {
          violations.push(
            `Level ${lvl.id} (anchor ${lvl.challenge.anchorLetter}, ${listName}) '${word}' missing anchor`
          );
        }
      }
    }
  }

  // Check absence of linear difficulty escalation across halves.
  const firstHalf = levels.slice(0, 100);
  const secondHalf = levels.slice(100);
  const avg = (arr) => arr.reduce((s, n) => s + n, 0) / arr.length;
  const firstHalfNormal6 = firstHalf.filter((l) => !l.challenge && l.letters.length === 6).length;
  const secondHalfNormal6 = secondHalf.filter((l) => !l.challenge && l.letters.length === 6).length;
  const firstHalfAvgWords = avg(firstHalf.map((l) => l.words.length));
  const secondHalfAvgWords = avg(secondHalf.map((l) => l.words.length));

  return {
    totalLevels: levels.length,
    normalLevels: normal6Count + normal7Count,
    normal6Count,
    normal7Count,
    challengesTotal: Object.values(challengeCounts).reduce((a, b) => a + b, 0),
    challengeCounts,
    cedillaCount,
    minWords: Math.min(...levels.map((l) => l.words.length)),
    maxWords: Math.max(...levels.map((l) => l.words.length)),
    minBonus: Math.min(...levels.map((l) => l.bonus.length)),
    maxBonus: Math.max(...levels.map((l) => l.bonus.length)),
    minTimeLimit: Math.min(...levels.map((l) => l.timeLimit)),
    maxTimeLimit: Math.max(...levels.map((l) => l.timeLimit)),
    firstHalfNormal6,
    secondHalfNormal6,
    firstHalfAvgWords: Number(firstHalfAvgWords.toFixed(2)),
    secondHalfAvgWords: Number(secondHalfAvgWords.toFixed(2)),
    violations,
  };
}

function formatLevelsModule(levels) {
  const header = `// Auto-generated by trocaletra/scripts/generate-levels.mjs. Do not edit manually.\n`;
  const body = `const TROCALETRA_LEVELS = ${JSON.stringify(levels, null, 2)};\n\n`;
  const exportsBlock =
    `if (typeof window !== 'undefined') {\n` +
    `  window.TROCALETRA_LEVELS = TROCALETRA_LEVELS;\n` +
    `}\n` +
    `if (typeof module !== 'undefined' && module.exports) {\n` +
    `  module.exports = { TROCALETRA_LEVELS };\n` +
    `}\n`;
  return header + body + exportsBlock;
}

async function main() {
  const sources = await fetchSources();
  const vocab = buildVocabulary(sources);
  console.log(`Clean vocabulary: ${vocab.byKey.size} normalized pt-BR keys`);

  const rng = createRng(20261202);
  const levels = generateLevels(vocab, rng);
  const audit = auditLevels(levels);

  console.log('\n=== TROCALETRA LEVEL AUDIT REPORT ===');
  console.log(JSON.stringify(audit, null, 2));

  if (audit.violations.length > 0) {
    console.error(`\nFAILED with ${audit.violations.length} violation(s).`);
    process.exit(1);
  }

  await fs.mkdir(path.dirname(OUTPUT_PATH), { recursive: true });
  await fs.writeFile(OUTPUT_PATH, formatLevelsModule(levels), 'utf8');
  console.log(`\nWrote ${levels.length} levels to ${OUTPUT_PATH}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
