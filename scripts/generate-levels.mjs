#!/usr/bin/env node
/**
 * Deterministic pt-BR level generator for Trocaletra.
 *
 * Fetches verified pt-BR lexicons, filters to clean natural headwords and
 * everyday direct -s plurals while strictly treating Ç as distinct from C,
 * builds 200 curated levels (160 normal + 40 rotating challenges) with concise
 * word counts (7-20 normal / 12-22 super8, 2-5 bonus >=4 letters), audits all
 * constraints, and writes trocaletra/js/levels-data.js.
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

// Profanity, slurs, acronyms, foreign articles, and confusing short/archaic fragments.
const BLOCKLIST = new Set([
  // Profanity / slurs / offensive terms
  'arrombado', 'arrombada', 'arrombados', 'arrombadas',
  'babaca', 'babacas', 'bicha', 'bichas', 'boquete', 'boquetes',
  'bosta', 'bostas', 'buceta', 'bucetas', 'caca', 'cagado', 'cagada',
  'cagão', 'cagona', 'cagar', 'cago', 'caralho', 'caralhos',
  'corna', 'cornas', 'corno', 'cornos', 'crioulo', 'crioula',
  'cu', 'cus', 'cuzão', 'cuzona', 'foda', 'fodas', 'fode',
  'fodem', 'foder', 'fodeu', 'fodia', 'fodido', 'fodida',
  'merda', 'merdas', 'nazi', 'otária', 'otário', 'peido', 'peidar',
  'piroca', 'pirocas', 'porra', 'porras', 'punheta', 'punhetas',
  'puta', 'putas', 'puto', 'putos', 'putaria',
  'retardado', 'retardada', 'sapatão', 'siririca', 'traveco',
  'viado', 'viados', 'xoxota', 'xoxotas',
  // Foreign articles/clitics/acronyms/Roman numerals
  'las', 'los', 'del', 'van', 'von', 'san', 'etc', 'ois',
  'iii', 'vii', 'viii', 'xiii', 'xvii',
  // Confusing short/archaic fragments & conjugated verb stems
  'eia', 'ais', 'ias', 'ris', 'adi', 'pie', 'rés', 'pies',
  'coa', 'coo', 'oro', 'roa', 'roo', 'per', 'pré', 'ido', 'sita',
  'daí', 'dão', 'eis', 'tão', 'era', 'irá', 'ria',
  'are', 'agi', 'lia', 'ate', 'saí', 'hum', 'hem', 'opa', 'oba',
  'dum', 'num', 'pro', 'pra', 'for', 'lhe', 'uns', 'aos', 'nas',
  'dos', 'das', 'nos', 'vos', 'vós', 'nós', 'sub', 'pós',
  'vês', 'pôs', 'pus',
  // Rare verb inflections present in lexico
  'garoo', 'abati', 'absorvo', 'abalroa', 'orço', 'roço', 'lese',
  'geio', 'anuí', 'ater',
]);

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
  const clamped = Math.max(7, Math.min(22, wordCount));
  const raw = 300 + ((clamped - 7) / (22 - 7)) * 300;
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
    if (
      w.length >= 3 &&
      w.length <= 8 &&
      VALID_WORD_RE.test(w) &&
      HAS_VOWEL_RE.test(w) &&
      !BLOCKLIST.has(w)
    ) {
      brSet.add(w);
    }
  }

  const lexSet = new Set();
  const lexAllSet = new Set();
  for (const line of lexText.split(/\r?\n/)) {
    const w = line.trim();
    if (w.length >= 2 && w.length <= 8 && VALID_WORD_RE.test(w)) {
      lexAllSet.add(w);
      if (w.length >= 3) lexSet.add(w);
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

  // Filter out truncated clitic infinitives (e.g. "ajudá" from "ajudá-lo").
  const isTruncatedClitic = (w) =>
    (freqMap.get(w) || 0) < 20 &&
    ((w.endsWith('á') && brSet.has(w.slice(0, -1) + 'ar')) ||
      (w.endsWith('ê') && brSet.has(w.slice(0, -1) + 'er')) ||
      (w.endsWith('ô') && brSet.has(w.slice(0, -1) + 'or')));

  // Filter conjugated verb forms inside lexico when rare (preferring infinitives/nouns/adjectives).
  const isRareVerbConjugation = (w, f) => {
    if (f >= 100) return false;
    if (/(?:ar|er|ir|or)$/.test(w)) return false;
    const stems = [];
    if (w.endsWith('oo') || w.endsWith('oa')) {
      stems.push(w.slice(0, -1) + 'ar');
    }
    if (/[oaeiuíú]$/.test(w)) {
      const s = w.slice(0, -1);
      stems.push(s + 'ar', s + 'er', s + 'ir');
    }
    if (/(?:es|em|am|ei|ou|eu|iu)$/.test(w)) {
      const s = w.slice(0, -2);
      stems.push(s + 'ar', s + 'er', s + 'ir');
    }
    return stems.some((st) => lexSet.has(st));
  };

  // Deduplicate by normalizeKey globally, preferring highest everyday frequency then lowest ICF.
  const byKey = new Map();
  const sortedBrWords = [...brSet].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  for (const w of sortedBrWords) {
    if (isTruncatedClitic(w)) continue;
    const icf = icfMap.get(w);
    if (icf === undefined) continue;

    const inLex = lexSet.has(w);
    const f = freqMap.get(w) || 0;
    const singular = w.endsWith('s') ? w.slice(0, -1) : '';
    const isDirectPlural =
      !inLex &&
      w.endsWith('s') &&
      lexAllSet.has(singular) &&
      !/(?:ar|er|ir|or)$/.test(singular) &&
      f >= 600;

    if (!inLex && !isDirectPlural) continue;

    const isEveryday =
      w.length === 3
        ? (inLex && f >= 1200) || (isDirectPlural && f >= 1200)
        : (inLex && (f >= 400 || icf <= 13.5)) || isDirectPlural;

    const isBonusEligible =
      w.length >= 4 &&
      inLex &&
      !isEveryday &&
      icf >= 13.0 &&
      !isRareVerbConjugation(w, f);

    if (!isEveryday && !isBonusEligible) continue;

    const key = normalizeKey(w);
    const entry = {
      w,
      upper: w.toLocaleUpperCase('pt-BR'),
      key,
      len: key.length,
      f,
      icf,
      inLex,
      isEveryday,
      isBonusEligible,
    };

    const prev = byKey.get(key);
    if (
      !prev ||
      entry.f > prev.f ||
      (entry.f === prev.f && entry.icf < prev.icf)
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

function selectBonusWords(candidates, minCount, maxCount = 5) {
  // Prefer cultured/literary words (4+ letters, inLex, sweet-spot ICF 13.5..19.5, avoid repetitive stems).
  const ranked = [...candidates]
    .filter((e) => e.isBonusEligible && e.len >= 4)
    .sort((a, b) => {
      const aSweet = a.icf >= 13.5 && a.icf <= 19.5 ? 0 : 1;
      const bSweet = b.icf >= 13.5 && b.icf <= 19.5 ? 0 : 1;
      if (aSweet !== bSweet) return aSweet - bSweet;
      if ((a.f > 0) !== (b.f > 0)) return a.f > 0 ? -1 : 1;
      if (a.icf !== b.icf) return a.icf - b.icf;
      return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
    });

  const picked = [];
  const stemSet = new Set();
  for (const e of ranked) {
    const stem = e.key.slice(0, Math.min(4, e.key.length));
    if (stemSet.has(stem) && ranked.length > minCount + 2) continue;
    stemSet.add(stem);
    picked.push(e);
    if (picked.length >= maxCount) break;
  }

  if (picked.length < minCount) {
    for (const e of ranked) {
      if (picked.includes(e)) continue;
      picked.push(e);
      if (picked.length >= minCount) break;
    }
  }

  return picked.length >= minCount ? picked.slice(0, maxCount) : null;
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
  return [...chars.slice(1), chars[0]];
}

function generateLevels(vocab, rng) {
  const { byKey, bySig } = vocab;

  const seedSigsByLen = { 6: new Set(), 7: new Set(), 8: new Set() };
  for (const e of byKey.values()) {
    if ((e.len === 6 || e.len === 7 || e.len === 8) && e.isEveryday && e.inLex && e.f >= 400) {
      seedSigsByLen[e.len].add(multisetSignature(e.key));
    }
  }

  const subwordCache = new Map();
  for (const len of [6, 7, 8]) {
    const sortedSigs = [...seedSigsByLen[len]].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    for (const sig of sortedSigs) {
      subwordCache.set(sig, getAllSubwords([...sig], bySig));
    }
  }

  function tryBuildNormal(sig, len) {
    const sub = subwordCache.get(sig);
    const main = sub.filter((e) => e.isEveryday);
    if (!main.some((e) => e.len === len)) return null;
    if (main.length < 7 || main.length > 20) return null;
    const bonus = selectBonusWords(sub, 2, 5);
    if (!bonus) return null;
    return { sig, len, main, bonus, challenge: null };
  }

  function tryBuildMin4(sig) {
    const sub = subwordCache.get(sig);
    const main = sub.filter((e) => e.isEveryday && e.len >= 4);
    if (!main.some((e) => e.len === 7)) return null;
    if (main.length < 7 || main.length > 20) return null;
    const bonus = selectBonusWords(
      sub.filter((e) => e.len >= 4),
      2,
      5
    );
    if (!bonus) return null;
    return { sig, len: 7, main, bonus, challenge: { type: 'min4' } };
  }

  function tryBuildSuper8(sig) {
    const sub = subwordCache.get(sig);
    const main = sub.filter((e) => e.isEveryday);
    if (!main.some((e) => e.len === 8)) return null;
    if (main.length < 12 || main.length > 22) return null;
    const bonus = selectBonusWords(sub, 3, 5);
    if (!bonus) return null;
    return { sig, len: 8, main, bonus, challenge: { type: 'super8' } };
  }

  function tryBuildAnchor(sig, len, preferredLetters) {
    const sub = subwordCache.get(sig);
    const uniqChars = [...new Set(sig)];
    uniqChars.sort((a, b) => {
      const aCount = preferredLetters.get(a) || 0;
      const bCount = preferredLetters.get(b) || 0;
      if (aCount !== bCount) return aCount - bCount;
      const aCons = 'AEIOU'.includes(a) ? 1 : 0;
      const bCons = 'AEIOU'.includes(b) ? 1 : 0;
      if (aCons !== bCons) return aCons - bCons;
      return a < b ? -1 : a > b ? 1 : 0;
    });

    for (const ch of uniqChars) {
      const main = sub.filter((e) => e.isEveryday && e.key.includes(ch));
      if (!main.some((e) => e.len === len)) continue;
      if (main.length < 7 || main.length > 20) continue;
      const bonus = selectBonusWords(
        sub.filter((e) => e.key.includes(ch)),
        2,
        5
      );
      if (!bonus) continue;
      return { sig, len, main, bonus, challenge: { type: 'anchor', anchorLetter: ch } };
    }
    return null;
  }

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
  let idx7 = 0;
  let idx8 = 0;

  for (let c = 0; c < 40; c++) {
    const kind = c % 3;
    let built = null;

    if (kind === 0) {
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
      while (idx7 < sigs7.length) {
        const sig = sigs7[idx7++];
        if (usedSigs.has(sig)) continue;
        built = tryBuildMin4(sig);
        if (built) break;
      }
    } else {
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

  const normals = shuffleInPlace([...normal6, ...normal7], rng);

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
    const minWords = type === 'super8' ? 12 : 7;
    const maxWords = type === 'super8' ? 22 : 20;
    const minBonus = type === 'super8' ? 3 : 2;
    const maxBonus = 5;

    if (lvl.words.length < minWords || lvl.words.length > maxWords) {
      violations.push(
        `Level ${lvl.id} (${type}) words.length=${lvl.words.length} outside ${minWords}..${maxWords}`
      );
    }
    if (lvl.bonus.length < minBonus || lvl.bonus.length > maxBonus) {
      violations.push(
        `Level ${lvl.id} (${type}) bonus.length=${lvl.bonus.length} outside ${minBonus}..${maxBonus}`
      );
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

        if (listName === 'bonus' && word.length < 4) {
          violations.push(`Level ${lvl.id} bonus word '${word}' has length < 4`);
        }
        if (!canFormWord(key, lvl.letters)) {
          violations.push(
            `Level ${lvl.id} (${listName}) '${word}' cannot be formed from ${lvl.letters.join('')}`
          );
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
    avgWords: Number(avg(levels.map((l) => l.words.length)).toFixed(2)),
    minBonus: Math.min(...levels.map((l) => l.bonus.length)),
    maxBonus: Math.max(...levels.map((l) => l.bonus.length)),
    avgBonus: Number(avg(levels.map((l) => l.bonus.length)).toFixed(2)),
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

  const rng = createRng(20261204);
  const levels = generateLevels(vocab, rng);
  const audit = auditLevels(levels);

  console.log('\n=== TROCALETRA LEVEL AUDIT REPORT ===');
  console.log(JSON.stringify(audit, null, 2));

  if (audit.violations.length > 0) {
    console.error(`\nFAILED with ${audit.violations.length} violation(s).`);
    console.error(audit.violations.slice(0, 20));
    process.exit(1);
  }

  console.log('\n=== SAMPLE 10 LEVELS ===');
  const sampleIndices = [0, 1, 2, 4, 9, 14, 25, 60, 120, 199];
  for (const idx of sampleIndices) {
    const l = levels[idx];
    console.log(
      `#${l.id} [${l.letters.join('')}] t=${l.timeLimit}s ${JSON.stringify(l.challenge)} | words(${l.words.length}): ${l.words.join(', ')} | bonus(${l.bonus.length}): ${l.bonus.join(', ')}`
    );
  }

  await fs.mkdir(path.dirname(OUTPUT_PATH), { recursive: true });
  await fs.writeFile(OUTPUT_PATH, formatLevelsModule(levels), 'utf8');
  console.log(`\nWrote ${levels.length} levels to ${OUTPUT_PATH}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
