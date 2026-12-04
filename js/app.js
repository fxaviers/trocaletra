(function (global) {
  'use strict';

  const LEVELS = Array.isArray(global.TROCALETRA_LEVELS) ? global.TROCALETRA_LEVELS : [];
  const Engine = global.TrocaletraEngine;
  const Storage = global.TrocaletraStorage;
  const AudioFX = global.TrocaletraAudio;

  if (!Engine || !Storage || !AudioFX) {
    return;
  }

  const THEME_COLORS = {
    electric: '#99C600',
    'olive-dark': '#141A00',
  };

  const dom = {
    appShell: document.getElementById('app-shell'),
    themeMeta: document.querySelector('meta[name="theme-color"]'),
    btnChallengeBadge: document.getElementById('btn-challenge-badge'),
    challengeBadgeText: document.getElementById('challenge-badge-text'),
    progressBarWrap: document.getElementById('progress-bar-wrap'),
    progressFill: document.getElementById('progress-fill'),
    star60: document.getElementById('star-60'),
    star80: document.getElementById('star-80'),
    star100: document.getElementById('star-100'),
    hudTimer: document.getElementById('hud-timer'),
    btnNextMatch: document.getElementById('btn-next-match'),
    btnPause: document.getElementById('btn-pause'),

    wordGridScroller: document.getElementById('word-grid-scroller'),
    wordGrid: document.getElementById('word-grid'),
    pausedVeil: document.getElementById('paused-veil'),
    toastBanner: document.getElementById('toast-banner'),

    composerSlots: document.getElementById('composer-slots'),
    letterTray: document.getElementById('letter-tray'),
    btnShuffle: document.getElementById('btn-shuffle'),
    btnBackspace: document.getElementById('btn-backspace'),
    btnHint: document.getElementById('btn-hint'),
    hintCountBadge: document.getElementById('hint-count-badge'),
    btnSubmit: document.getElementById('btn-submit'),

    dialogChallenge: document.getElementById('dialog-challenge'),
    dialogChallengeTitle: document.getElementById('dialog-challenge-title'),
    challengeIntroHighlight: document.getElementById('challenge-intro-highlight'),
    dialogChallengeDesc: document.getElementById('dialog-challenge-desc'),
    btnStartChallenge: document.getElementById('btn-start-challenge'),

    dialogBonus: document.getElementById('dialog-bonus'),
    bonusModalMatchCount: document.getElementById('bonus-modal-match-count'),
    bonusModalHintProgress: document.getElementById('bonus-modal-hint-progress'),
    bonusCurrentList: document.getElementById('bonus-current-list'),
    bonusLexiconTotal: document.getElementById('bonus-lexicon-total'),
    bonusLexiconList: document.getElementById('bonus-lexicon-list'),

    dialogPause: document.getElementById('dialog-pause'),
    pauseStatWords: document.getElementById('pause-stat-words'),
    pauseStatTime: document.getElementById('pause-stat-time'),
    pauseStatScore: document.getElementById('pause-stat-score'),
    pauseBonusPill: document.getElementById('pause-bonus-pill'),
    btnResume: document.getElementById('btn-resume'),
    btnPauseBonus: document.getElementById('btn-pause-bonus'),
    btnPauseSkip: document.getElementById('btn-pause-skip'),
    btnPauseRestart: document.getElementById('btn-pause-restart'),
    btnPauseSettings: document.getElementById('btn-pause-settings'),
    btnInstall: document.getElementById('btn-install'),

    dialogSummary: document.getElementById('dialog-summary'),
    summaryTag: document.getElementById('summary-tag'),
    dialogSummaryTitle: document.getElementById('dialog-summary-title'),
    summarySubtitle: document.getElementById('summary-subtitle'),
    summaryStatWords: document.getElementById('summary-stat-words'),
    summaryStatBonus: document.getElementById('summary-stat-bonus'),
    summaryStatScore: document.getElementById('summary-stat-score'),
    summaryMissedSection: document.getElementById('summary-missed-section'),
    summaryMissedList: document.getElementById('summary-missed-list'),
    summaryBonusRemaining: document.getElementById('summary-bonus-remaining'),
    summaryBonusList: document.getElementById('summary-bonus-list'),
    btnSummaryNext: document.getElementById('btn-summary-next'),
    btnSummaryReplay: document.getElementById('btn-summary-replay'),

    dialogConfirmNext: document.getElementById('dialog-confirm-next'),
    confirmNextMessage: document.getElementById('confirm-next-message'),
    btnConfirmNextOk: document.getElementById('btn-confirm-next-ok'),

    dialogSettings: document.getElementById('dialog-settings'),
    themeOptions: Array.from(document.querySelectorAll('[data-theme-option]')),
    toggleSound: document.getElementById('toggle-sound'),
    toggleHaptics: document.getElementById('toggle-haptics'),
    settingsStatMatches: document.getElementById('settings-stat-matches'),
    settingsStatWords: document.getElementById('settings-stat-words'),
    settingsStatBonus: document.getElementById('settings-stat-bonus'),
    settingsStatBest: document.getElementById('settings-stat-best'),
  };

  const appState = {
    settings: Storage.getSettings(),
    currentLevel: null,
    match: null,
    selectedIndices: [],
    isPaused: false,
    returnToPauseAfterSubmodal: false,
    matchCounted: false,
    cursorAdvancedOnComplete: false,
    gridMetrics: null,
    timerInterval: null,
    lastTickAt: Date.now(),
    lastSavedAt: 0,
    toastTimer: null,
    shakeTimer: null,
    deferredInstallPrompt: null,
  };

  function formatTime(totalSeconds) {
    const safe = Math.max(0, Math.ceil(totalSeconds || 0));
    const mins = Math.floor(safe / 60);
    const secs = safe % 60;
    return mins + ':' + String(secs).padStart(2, '0');
  }

  function vibrate(pattern) {
    if (!appState.settings.haptics) return;
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(pattern);
      } catch (_err) {
        // Ignored when browser blocks vibration
      }
    }
  }

  function showToast(message, kind) {
    if (!dom.toastBanner) return;
    clearTimeout(appState.toastTimer);
    dom.toastBanner.textContent = message;
    dom.toastBanner.className = 'toast-banner';
    if (kind === 'success') dom.toastBanner.classList.add('toast-success');
    else if (kind === 'bonus') dom.toastBanner.classList.add('toast-bonus');
    else if (kind === 'error') dom.toastBanner.classList.add('toast-error');
    dom.toastBanner.hidden = false;

    appState.toastTimer = setTimeout(function () {
      dom.toastBanner.hidden = true;
    }, 2200);
  }

  function triggerComposerShake() {
    if (!dom.composerSlots) return;
    dom.composerSlots.classList.remove('is-shake');
    void dom.composerSlots.offsetWidth;
    dom.composerSlots.classList.add('is-shake');
    clearTimeout(appState.shakeTimer);
    appState.shakeTimer = setTimeout(function () {
      dom.composerSlots.classList.remove('is-shake');
    }, 300);
  }

  function isAnyDialogOpen() {
    const dialogs = document.querySelectorAll('dialog.app-dialog');
    for (let i = 0; i < dialogs.length; i += 1) {
      if (dialogs[i].open) return true;
    }
    return false;
  }

  function openDialog(dialog) {
    if (!dialog || dialog.open) return;
    dialog.showModal();
  }

  function closeDialog(dialog) {
    if (!dialog || !dialog.open) return;
    dialog.close();
  }

  function isClickOutsideDialog(event, dialog) {
    const rect = dialog.getBoundingClientRect();
    return (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    );
  }

  function handleSubmodalClosed() {
    if (appState.returnToPauseAfterSubmodal) {
      appState.returnToPauseAfterSubmodal = false;
      if (appState.isPaused && appState.match && appState.match.status === 'playing') {
        openPauseModal();
      }
    }
  }

  function setupAllDialogs() {
    const dialogs = Array.from(document.querySelectorAll('dialog.app-dialog'));
    const supportsClosedBy =
      typeof HTMLDialogElement !== 'undefined' &&
      'closedBy' in HTMLDialogElement.prototype;

    for (let i = 0; i < dialogs.length; i += 1) {
      const dialog = dialogs[i];

      if (!supportsClosedBy) {
        let downOutside = false;
        dialog.addEventListener('pointerdown', function (event) {
          downOutside = event.target === dialog && isClickOutsideDialog(event, dialog);
        });
        dialog.addEventListener('pointerup', function (event) {
          if (downOutside && event.target === dialog && isClickOutsideDialog(event, dialog)) {
            closeDialog(dialog);
          }
          downOutside = false;
        });
      }

      const closeButtons = dialog.querySelectorAll('[data-dialog-close]');
      for (let j = 0; j < closeButtons.length; j += 1) {
        closeButtons[j].addEventListener('click', function () {
          closeDialog(dialog);
        });
      }

      dialog.addEventListener('close', function () {
        appState.lastTickAt = Date.now();
      });
    }

    dom.dialogPause.addEventListener('close', function () {
      if (appState.isPaused && !appState.returnToPauseAfterSubmodal) {
        resumeGame();
      }
    });

    dom.dialogSettings.addEventListener('close', handleSubmodalClosed);
    dom.dialogBonus.addEventListener('close', handleSubmodalClosed);
  }

  function applyTheme(themeName) {
    const normalized = themeName === 'mint-light' ? 'electric' : themeName;
    const valid = THEME_COLORS[normalized] ? normalized : 'electric';
    document.documentElement.dataset.theme = valid;
    if (dom.themeMeta) {
      dom.themeMeta.content = THEME_COLORS[valid];
    }
    for (let i = 0; i < dom.themeOptions.length; i += 1) {
      const chip = dom.themeOptions[i];
      const active = chip.dataset.themeOption === valid;
      chip.setAttribute('aria-checked', String(active));
    }
  }

  function syncSettingsUI() {
    applyTheme(appState.settings.theme);
    dom.toggleSound.checked = Boolean(appState.settings.sound);
    dom.toggleHaptics.checked = Boolean(appState.settings.haptics);
    AudioFX.setEnabled(Boolean(appState.settings.sound));
  }

  function updateSettings(partial) {
    appState.settings = Storage.saveSettings(partial);
    syncSettingsUI();
  }

  function persistActiveMatch() {
    if (!appState.match) return;
    if (appState.match.status !== 'playing') return;
    Storage.saveActiveMatch(Engine.serializeMatch(appState.match));
    appState.lastSavedAt = Date.now();
  }

  function getCompactChallengeLabel(challenge) {
    if (!challenge) return '';
    if (challenge.type === 'anchor') {
      return '⚡ ' + (Engine.normalizeKey(challenge.anchorLetter || '') || 'A');
    }
    if (challenge.type === 'min4') return '⚡ 4+';
    if (challenge.type === 'super8') return '⚡ 8';
    return '';
  }

  function renderHud() {
    const state = appState.match;
    if (!state) return;

    const challengeLabel = getCompactChallengeLabel(state.challenge);
    if (challengeLabel) {
      dom.btnChallengeBadge.hidden = false;
      dom.challengeBadgeText.textContent = challengeLabel;
    } else {
      dom.btnChallengeBadge.hidden = true;
    }

    const totalMain = state.words.length || 1;
    const pct = Math.min(100, Math.max(0, (state.foundWords.length / totalMain) * 100));
    dom.progressFill.style.width = pct.toFixed(1) + '%';
    dom.progressBarWrap.setAttribute('aria-valuenow', String(Math.round(pct)));
    dom.star60.classList.toggle('is-lit', pct >= 60);
    dom.star80.classList.toggle('is-lit', pct >= 80);
    dom.star100.classList.toggle('is-lit', pct >= 100);

    // Botão Próxima (→) permanece oculto até atingir 60% e discreto quando visível
    const allowAdvance = Boolean(state.canAdvance && state.status === 'playing');
    dom.btnNextMatch.hidden = !allowAdvance;
    dom.btnNextMatch.disabled = !allowAdvance;

    dom.hudTimer.textContent = formatTime(state.remainingSeconds);
    dom.hudTimer.classList.toggle('is-low-time', state.remainingSeconds > 0 && state.remainingSeconds < 60);

    dom.hintCountBadge.textContent = String(state.hintsLeft);
    dom.btnHint.disabled = state.status !== 'playing' || state.hintsLeft <= 0;
  }

  function buildWordRow(item, justFoundKey) {
    const row = document.createElement('div');
    row.className = 'word-row';
    row.dataset.key = item.key;

    if (item.isBonus) {
      row.classList.add('is-bonus');
    }

    if (item.found) {
      row.classList.add('is-found');
      row.setAttribute('aria-label', item.isBonus ? 'Bônus: ' + item.display : item.display);
      if (justFoundKey && item.key === justFoundKey) {
        row.classList.add('is-just-found');
      }
    } else {
      row.setAttribute(
        'aria-label',
        (item.isBonus ? 'Palavra bônus de ' : 'Palavra de ') + item.length + ' letras'
      );
    }

    const chars = Array.from(item.display);
    for (let c = 0; c < chars.length; c += 1) {
      const cell = document.createElement('span');
      cell.className = 'word-cell';
      if (item.found) {
        cell.textContent = chars[c];
      } else if (!item.isBonus && c < item.hintCount) {
        cell.classList.add('is-hinted');
        cell.textContent = chars[c];
      }
      row.appendChild(cell);
    }

    if (item.found && !item.isBonus && item.isFullLength) {
      const medal = document.createElement('span');
      medal.className = 'word-medal';
      medal.setAttribute('aria-label', 'Palavra completa');
      medal.textContent = '★';
      row.appendChild(medal);
    } else if (item.found && item.isBonus) {
      const sparkle = document.createElement('span');
      sparkle.className = 'word-bonus-sparkle';
      sparkle.setAttribute('aria-hidden', 'true');
      sparkle.textContent = '✦';
      row.appendChild(sparkle);
    }

    return row;
  }

  function fitWordGrid() {
    const metrics = appState.gridMetrics;
    if (!metrics || !dom.wordGridScroller || !dom.wordGrid) return;

    const availW = Math.max(240, (dom.wordGridScroller.clientWidth || 390) - 24);
    const availH = Math.max(260, (dom.wordGridScroller.clientHeight || 500) - 36);
    const maxRows = Math.max(1, metrics.maxRows);

    let cellGap = 3;
    let colGap = 0;
    let maxByW = 44;

    if (metrics.isSingleCol) {
      const units = metrics.col1MaxLen + (metrics.col1HasBadge ? 0.9 : 0);
      cellGap = 4;
      colGap = 0;
      maxByW = (availW - Math.max(0, metrics.col1MaxLen - 1) * cellGap) / Math.max(1, units);
    } else {
      const units1 = metrics.col1MaxLen + (metrics.col1HasBadge ? 0.9 : 0);
      const units2 = metrics.col2MaxLen + (metrics.col2HasBadge ? 0.9 : 0);
      colGap = availW < 360 ? 12 : 18;
      cellGap = 3;
      const gapsW =
        (Math.max(0, metrics.col1MaxLen - 1) + Math.max(0, metrics.col2MaxLen - 1)) * cellGap +
        colGap;
      maxByW = (availW - gapsW) / Math.max(1, units1 + units2);
    }

    const rowGap = Math.max(8, Math.min(14, Math.round((availH / maxRows) * 0.22)));
    const maxByH = ((availH - Math.max(0, maxRows - 1) * rowGap) / maxRows) / 1.08;

    const cellW = Math.floor(Math.max(22, Math.min(44, maxByW, maxByH)));
    const cellH = Math.round(cellW * 1.08);
    const cellFont = Math.max(13, Math.round(cellW * 0.62));
    const cellRadius = Math.max(5, Math.round(cellW * 0.22));

    const style = dom.wordGrid.style;
    style.setProperty('--grid-cell-w', cellW + 'px');
    style.setProperty('--grid-cell-h', cellH + 'px');
    style.setProperty('--grid-cell-font', cellFont + 'px');
    style.setProperty('--grid-cell-radius', cellRadius + 'px');
    style.setProperty('--grid-cell-gap', cellGap + 'px');
    style.setProperty('--grid-row-gap', rowGap + 'px');
    style.setProperty('--grid-col-gap', colGap + 'px');
  }

  function renderWordGrid(justFoundKey) {
    const state = appState.match;
    if (!state) return;

    const list =
      typeof Engine.getFlatWordList === 'function'
        ? Engine.getFlatWordList(state)
        : [];

    const isSingleCol = list.length <= 10;
    dom.wordGrid.classList.toggle('is-single-col', isSingleCol);

    const col1 = document.createElement('div');
    col1.className = 'word-grid-col';
    const col2 = document.createElement('div');
    col2.className = 'word-grid-col';

    let col1MaxLen = 0;
    let col2MaxLen = 0;
    let col1HasBadge = false;
    let col2HasBadge = false;
    let col1Count = 0;
    let col2Count = 0;

    const mid = isSingleCol ? list.length : Math.ceil(list.length / 2);
    let scrollTarget = null;

    for (let i = 0; i < list.length; i += 1) {
      const item = list[i];
      const row = buildWordRow(item, justFoundKey);
      if (justFoundKey && item.key === justFoundKey) {
        scrollTarget = row;
      }
      const hasBadge = Boolean(item.isBonus || item.isFullLength);
      if (i < mid) {
        col1.appendChild(row);
        col1Count += 1;
        if (item.length > col1MaxLen) col1MaxLen = item.length;
        if (hasBadge) col1HasBadge = true;
      } else {
        col2.appendChild(row);
        col2Count += 1;
        if (item.length > col2MaxLen) col2MaxLen = item.length;
        if (hasBadge) col2HasBadge = true;
      }
    }

    appState.gridMetrics = {
      isSingleCol: isSingleCol,
      col1MaxLen: Math.max(1, col1MaxLen),
      col2MaxLen: Math.max(1, col2MaxLen),
      col1HasBadge: col1HasBadge,
      col2HasBadge: col2HasBadge,
      maxRows: Math.max(1, col1Count, col2Count),
    };

    if (isSingleCol) {
      dom.wordGrid.replaceChildren(col1);
    } else {
      dom.wordGrid.replaceChildren(col1, col2);
    }

    fitWordGrid();

    if (scrollTarget && typeof scrollTarget.scrollIntoView === 'function') {
      scrollTarget.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }

  function getAnchorLetter(state) {
    if (state && state.challenge && state.challenge.type === 'anchor') {
      return Engine.normalizeKey(state.challenge.anchorLetter || '');
    }
    return '';
  }

  function renderComposer() {
    const state = appState.match;
    if (!state) return;

    const trayLen = (state.tray && state.tray.length) || 6;
    const selected = appState.selectedIndices;
    const hasSelection = selected.length > 0;
    const anchorLetter = getAnchorLetter(state);

    dom.btnBackspace.disabled = !hasSelection || state.status !== 'playing';
    dom.btnSubmit.disabled = !hasSelection || state.status !== 'playing';

    const frag = document.createDocumentFragment();
    for (let i = 0; i < trayLen; i += 1) {
      if (i < selected.length) {
        const idx = selected[i];
        const ch = state.tray[idx] || '';
        const tile = document.createElement('button');
        tile.type = 'button';
        tile.className = 'composer-tile';
        if (anchorLetter && Engine.normalizeKey(ch) === anchorLetter) {
          tile.classList.add('is-anchor');
        }
        tile.textContent = ch;
        tile.setAttribute('aria-label', 'Remover letra ' + ch);
        tile.addEventListener('click', (function (pos) {
          return function () {
            removeComposerAt(pos);
          };
        })(i));
        frag.appendChild(tile);
      } else {
        const emptySlot = document.createElement('div');
        emptySlot.className = 'composer-slot';
        emptySlot.setAttribute('aria-hidden', 'true');
        frag.appendChild(emptySlot);
      }
    }

    dom.composerSlots.replaceChildren(frag);
  }

  function renderTray() {
    const state = appState.match;
    if (!state) return;

    const tray = state.tray || [];
    const anchorLetter = getAnchorLetter(state);
    const usedSet = new Set(appState.selectedIndices);
    const frag = document.createDocumentFragment();

    for (let i = 0; i < tray.length; i += 1) {
      const letter = tray[i];
      const isUsed = usedSet.has(i);
      const isAnchor = Boolean(anchorLetter && Engine.normalizeKey(letter) === anchorLetter);

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tray-tile';
      if (isUsed) btn.classList.add('is-used');
      if (isAnchor) btn.classList.add('is-anchor');
      btn.dataset.index = String(i);
      btn.disabled = state.status !== 'playing';
      btn.setAttribute(
        'aria-label',
        (isUsed ? 'Desmarcar letra ' : 'Letra ') + letter + (isAnchor ? ' (âncora)' : '')
      );
      btn.textContent = letter;

      if (isAnchor) {
        const dot = document.createElement('span');
        dot.className = 'tray-tile-anchor-dot';
        dot.setAttribute('aria-hidden', 'true');
        btn.appendChild(dot);
      }

      btn.addEventListener('click', (function (tileIndex) {
        return function () {
          handleTrayTileTap(tileIndex);
        };
      })(i));

      frag.appendChild(btn);
    }

    dom.letterTray.replaceChildren(frag);
  }

  function renderInputArea() {
    renderComposer();
    renderTray();
  }

  function handleTrayTileTap(tileIndex) {
    if (!appState.match || appState.match.status !== 'playing' || appState.isPaused) return;
    const existingPos = appState.selectedIndices.indexOf(tileIndex);
    if (existingPos !== -1) {
      appState.selectedIndices.splice(existingPos, 1);
      AudioFX.playDelete();
      vibrate(6);
    } else {
      appState.selectedIndices.push(tileIndex);
      AudioFX.playTap();
      vibrate(8);
    }
    renderInputArea();
  }

  function removeComposerAt(pos) {
    if (!appState.match || appState.match.status !== 'playing' || appState.isPaused) return;
    if (pos < 0 || pos >= appState.selectedIndices.length) return;
    appState.selectedIndices.splice(pos, 1);
    AudioFX.playDelete();
    vibrate(6);
    renderInputArea();
  }

  function handleBackspace() {
    if (!appState.match || appState.match.status !== 'playing' || appState.isPaused) return;
    if (appState.selectedIndices.length === 0) return;
    appState.selectedIndices.pop();
    AudioFX.playDelete();
    vibrate(6);
    renderInputArea();
  }

  function handleClear() {
    if (!appState.match || appState.match.status !== 'playing' || appState.isPaused) return;
    if (appState.selectedIndices.length === 0) return;
    appState.selectedIndices = [];
    AudioFX.playDelete();
    vibrate(6);
    renderInputArea();
  }

  function handleShuffle() {
    if (!appState.match || appState.match.status !== 'playing' || appState.isPaused) return;
    appState.selectedIndices = [];
    Engine.shuffleTray(appState.match);
    AudioFX.playShuffle();
    vibrate(10);
    renderInputArea();
    persistActiveMatch();
  }

  function handleHint() {
    if (!appState.match || appState.match.status !== 'playing' || appState.isPaused) return;
    const res = Engine.useHint(appState.match);
    if (!res.ok) {
      AudioFX.playError();
      vibrate([15, 25, 15]);
      if (res.reason === 'no_hints') {
        showToast('Sem dicas. Descubra 2 bônus para ganhar +1!', 'error');
      }
      return;
    }

    AudioFX.playHint();
    vibrate(12);
    renderHud();
    renderWordGrid(null);
    persistActiveMatch();

    const escapeFn =
      typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
        ? CSS.escape
        : function (v) { return v; };
    const hintedSlot = dom.wordGrid.querySelector('[data-key="' + escapeFn(res.key) + '"]');
    if (hintedSlot && typeof hintedSlot.scrollIntoView === 'function') {
      hintedSlot.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
    showToast('Letra revelada no quadro', 'success');
  }

  function recordMatchCompletionIfNeeded() {
    if (appState.matchCounted) return;
    appState.matchCounted = true;
    const prog = Storage.getProgress();
    Storage.saveProgress({
      completedMatches: prog.completedMatches + 1,
      bestScore: Math.max(prog.bestScore, appState.match ? appState.match.score : 0),
    });
  }

  function handleSubmit() {
    const state = appState.match;
    if (!state || state.status !== 'playing' || appState.isPaused) return;
    if (appState.selectedIndices.length === 0) return;

    let rawWord = '';
    for (let i = 0; i < appState.selectedIndices.length; i += 1) {
      rawWord += state.tray[appState.selectedIndices[i]] || '';
    }

    const res = Engine.submitWord(state, rawWord);
    appState.selectedIndices = [];

    if (!res.ok) {
      AudioFX.playError();
      vibrate([16, 28, 16]);
      triggerComposerShake();
      renderInputArea();

      if (res.reason === 'too_short') {
        showToast('Mínimo de ' + res.minLength + ' letras', 'error');
      } else if (res.reason === 'missing_anchor') {
        showToast('Precisa conter a letra ' + res.anchorLetter, 'error');
      } else if (res.reason === 'invalid_letters') {
        showToast('Use apenas as letras disponíveis', 'error');
      } else if (res.reason === 'already_found') {
        showToast(
          res.display + (res.kind === 'bonus' ? ' já está nos bônus' : ' já foi encontrada'),
          'error'
        );
      } else {
        showToast('Palavra não está na lista', 'error');
      }
      return;
    }

    if (res.kind === 'main') {
      const prog = Storage.getProgress();
      Storage.saveProgress({
        totalWordsFound: prog.totalWordsFound + 1,
        bestScore: Math.max(prog.bestScore, state.score),
      });

      if (res.completed) {
        AudioFX.playComplete();
        vibrate([18, 35, 28]);
        recordMatchCompletionIfNeeded();
        Storage.clearActiveMatch();
        if (LEVELS.length > 0 && !appState.cursorAdvancedOnComplete) {
          Storage.advanceCursor(LEVELS.length);
          appState.cursorAdvancedOnComplete = true;
        }
      } else {
        AudioFX.playSuccess(Boolean(res.isFullWord));
        vibrate(14);
        persistActiveMatch();
      }

      renderHud();
      renderWordGrid(res.key);
      renderInputArea();

      if (res.completed) {
        openSummaryModal();
      } else {
        showToast(res.display + ' • +' + res.points + ' pts', 'success');
      }
      return;
    }

    if (res.kind === 'bonus') {
      AudioFX.playBonus();
      vibrate([10, 22, 12]);
      const prog = Storage.getProgress();
      Storage.saveProgress({
        totalBonusFound: prog.totalBonusFound + 1,
        bestScore: Math.max(prog.bestScore, state.score),
      });
      Storage.addBonusWords([{ word: res.display, key: res.key }]);
      persistActiveMatch();

      renderHud();
      renderWordGrid(res.key);
      renderInputArea();

      const hintExtra = res.bonusHintEarned ? ' • +1 dica!' : '';
      showToast('✦ Bônus: ' + res.display + ' (+' + res.points + ')' + hintExtra, 'bonus');
    }
  }

  function createWordChip(text, variantClass) {
    const span = document.createElement('span');
    span.className = 'word-chip' + (variantClass ? ' ' + variantClass : '');
    span.textContent = text;
    return span;
  }

  function openChallengeIntro(isInitial) {
    const state = appState.match;
    if (!state || !state.challenge) return;
    const meta = Engine.getChallengeMeta(state.challenge);
    if (!meta) return;

    dom.dialogChallengeTitle.textContent = meta.title;
    dom.dialogChallengeDesc.textContent = meta.description;

    if (meta.type === 'anchor' && meta.anchorLetter) {
      dom.challengeIntroHighlight.hidden = false;
      dom.challengeIntroHighlight.textContent = 'Letra obrigatória: ' + meta.anchorLetter;
    } else if (meta.type === 'min4') {
      dom.challengeIntroHighlight.hidden = false;
      dom.challengeIntroHighlight.textContent = 'Tamanho mínimo: 4 letras';
    } else {
      dom.challengeIntroHighlight.hidden = false;
      dom.challengeIntroHighlight.textContent = '8 letras na bandeja';
    }

    dom.btnStartChallenge.textContent = isInitial ? 'Começar desafio' : 'Continuar partida';
    openDialog(dom.dialogChallenge);
  }

  function openBonusModal(fromPause) {
    const state = appState.match;
    if (!state) return;

    dom.bonusModalMatchCount.textContent = state.foundBonus.length + ' / ' + state.bonus.length;
    dom.bonusModalHintProgress.textContent = state.bonusHintProgress + ' / 2';

    const currentFrag = document.createDocumentFragment();
    if (state.foundBonus.length === 0) {
      const p = document.createElement('p');
      p.className = 'empty-note';
      p.textContent = 'Nenhuma palavra bônus encontrada nesta partida ainda.';
      currentFrag.appendChild(p);
    } else {
      for (let i = 0; i < state.foundBonus.length; i += 1) {
        const key = state.foundBonus[i];
        currentFrag.appendChild(createWordChip(state.bonusMap[key] || key, 'word-chip-bonus'));
      }
    }
    dom.bonusCurrentList.replaceChildren(currentFrag);

    const progress = Storage.getProgress();
    const lexicon = Array.isArray(progress.bonusLexicon) ? progress.bonusLexicon : [];
    dom.bonusLexiconTotal.textContent =
      lexicon.length + (lexicon.length === 1 ? ' palavra' : ' palavras');

    const lexFrag = document.createDocumentFragment();
    if (lexicon.length === 0) {
      const p = document.createElement('p');
      p.className = 'empty-note';
      p.textContent = 'Suas descobertas raras e literárias ficarão guardadas aqui.';
      lexFrag.appendChild(p);
    } else {
      const sorted = lexicon.slice().sort(function (a, b) {
        return String(a.word).localeCompare(String(b.word), 'pt-BR');
      });
      for (let i = 0; i < sorted.length; i += 1) {
        lexFrag.appendChild(createWordChip(sorted[i].word, ''));
      }
    }
    dom.bonusLexiconList.replaceChildren(lexFrag);

    if (fromPause) {
      appState.returnToPauseAfterSubmodal = true;
      closeDialog(dom.dialogPause);
    }
    openDialog(dom.dialogBonus);
  }

  function openPauseModal() {
    const state = appState.match;
    if (!state) return;

    dom.pauseStatWords.textContent = state.foundWords.length + '/' + state.words.length;
    dom.pauseStatTime.textContent = formatTime(state.remainingSeconds);
    dom.pauseStatScore.textContent = String(state.score);
    dom.pauseBonusPill.textContent = '✦ ' + state.foundBonus.length + '/' + state.bonus.length;
    openDialog(dom.dialogPause);
  }

  function pauseGame(shouldOpenModal) {
    if (!appState.match || appState.match.status !== 'playing') return;
    appState.isPaused = true;
    dom.appShell.classList.add('is-paused');
    dom.pausedVeil.hidden = false;
    persistActiveMatch();
    if (shouldOpenModal) {
      openPauseModal();
    }
  }

  function resumeGame() {
    appState.isPaused = false;
    dom.appShell.classList.remove('is-paused');
    dom.pausedVeil.hidden = true;
    appState.lastTickAt = Date.now();
  }

  function openSettingsModal(fromPause) {
    const prog = Storage.getProgress();
    dom.settingsStatMatches.textContent = String(prog.completedMatches);
    dom.settingsStatWords.textContent = String(prog.totalWordsFound);
    dom.settingsStatBonus.textContent = String(prog.totalBonusFound);
    dom.settingsStatBest.textContent = String(prog.bestScore);
    syncSettingsUI();

    if (fromPause) {
      appState.returnToPauseAfterSubmodal = true;
      closeDialog(dom.dialogPause);
    }
    openDialog(dom.dialogSettings);
  }

  function openSummaryModal() {
    const state = appState.match;
    if (!state) return;

    const isCompleted = state.status === 'completed';
    dom.summaryTag.className = 'dialog-tag' + (isCompleted ? '' : ' dialog-tag-timeout');
    dom.summaryTag.textContent = isCompleted ? 'Quadro Completo!' : 'Tempo Esgotado';
    dom.dialogSummaryTitle.textContent = isCompleted ? 'Excelente Partida!' : 'Fim do Tempo';
    dom.summarySubtitle.textContent = isCompleted
      ? 'Você encontrou todas as palavras do quadro.'
      : 'Veja abaixo as palavras que faltaram no quadro e seus bônus.';

    dom.summaryStatWords.textContent = state.foundWords.length + '/' + state.words.length;
    dom.summaryStatBonus.textContent = state.foundBonus.length + '/' + state.bonus.length;
    dom.summaryStatScore.textContent = String(state.score);

    const foundSet = new Set(state.foundWords);
    const missed = [];
    for (let i = 0; i < state.words.length; i += 1) {
      const display = state.words[i];
      const key = Engine.normalizeKey(display);
      if (!foundSet.has(key)) {
        missed.push(display);
      }
    }

    if (missed.length > 0) {
      dom.summaryMissedSection.hidden = false;
      const missedFrag = document.createDocumentFragment();
      for (let i = 0; i < missed.length; i += 1) {
        missedFrag.appendChild(createWordChip(missed[i], 'word-chip-missed'));
      }
      dom.summaryMissedList.replaceChildren(missedFrag);
    } else {
      dom.summaryMissedSection.hidden = true;
      dom.summaryMissedList.replaceChildren();
    }

    const remainingBonus = Math.max(0, state.bonus.length - state.foundBonus.length);
    dom.summaryBonusRemaining.textContent =
      remainingBonus === 0
        ? 'Todos encontrados'
        : remainingBonus + (remainingBonus === 1 ? ' restante' : ' restantes');

    const bonusFrag = document.createDocumentFragment();
    if (state.foundBonus.length === 0) {
      const p = document.createElement('p');
      p.className = 'empty-note';
      p.textContent = 'Nenhuma palavra bônus encontrada nesta partida.';
      bonusFrag.appendChild(p);
    } else {
      for (let i = 0; i < state.foundBonus.length; i += 1) {
        const key = state.foundBonus[i];
        bonusFrag.appendChild(createWordChip(state.bonusMap[key] || key, 'word-chip-bonus'));
      }
    }
    dom.summaryBonusList.replaceChildren(bonusFrag);

    openDialog(dom.dialogSummary);
  }

  function handleNextMatchClick() {
    const state = appState.match;
    if (!state || !state.canAdvance) return;

    const remaining = Math.max(0, state.words.length - state.foundWords.length);
    if (remaining === 0) {
      advanceToNextMatch();
      return;
    }

    dom.confirmNextMessage.textContent =
      'Ainda ' +
      (remaining === 1 ? 'falta 1 palavra' : 'faltam ' + remaining + ' palavras') +
      ' no quadro desta partida. Deseja ir para a próxima mesmo assim?';
    openDialog(dom.dialogConfirmNext);
  }

  function startMatchForLevel(level, savedMatch, keepCursorFlag) {
    appState.currentLevel = level;
    appState.match = Engine.createMatchState(level, savedMatch || null);
    appState.selectedIndices = [];
    appState.isPaused = false;
    appState.matchCounted = appState.match.status === 'completed';
    if (!keepCursorFlag) {
      appState.cursorAdvancedOnComplete = false;
    }
    appState.lastTickAt = Date.now();
    appState.lastSavedAt = Date.now();

    dom.appShell.classList.remove('is-paused');
    dom.pausedVeil.hidden = true;
    dom.toastBanner.hidden = true;

    renderHud();
    renderWordGrid(null);
    renderInputArea();

    if (dom.wordGridScroller) {
      dom.wordGridScroller.scrollTop = 0;
    }

    const isFreshMatch =
      !savedMatch &&
      appState.match.status === 'playing' &&
      appState.match.foundWords.length === 0 &&
      appState.match.foundBonus.length === 0;

    if (isFreshMatch && appState.match.challenge) {
      openChallengeIntro(true);
    }
  }

  function advanceToNextMatch() {
    if (LEVELS.length === 0) return;

    if (appState.match && appState.match.canAdvance) {
      recordMatchCompletionIfNeeded();
    }

    const shouldAdvanceCursor = !appState.cursorAdvancedOnComplete;
    Storage.clearActiveMatch();

    if (shouldAdvanceCursor) {
      Storage.advanceCursor(LEVELS.length);
    }

    const nextIdx = Storage.getCurrentLevelIndex(LEVELS.length);
    const nextLevel = LEVELS[nextIdx] || LEVELS[0];
    startMatchForLevel(nextLevel, null, false);
  }

  function replayCurrentMatch() {
    if (!appState.currentLevel) return;
    Storage.clearActiveMatch();
    startMatchForLevel(appState.currentLevel, null, true);
  }

  function skipToAnotherMatch() {
    if (LEVELS.length === 0) return;
    Storage.clearActiveMatch();
    if (!appState.cursorAdvancedOnComplete) {
      Storage.advanceCursor(LEVELS.length);
    }
    const nextIdx = Storage.getCurrentLevelIndex(LEVELS.length);
    const nextLevel = LEVELS[nextIdx] || LEVELS[0];
    startMatchForLevel(nextLevel, null, false);
  }

  function startTimerLoop() {
    clearInterval(appState.timerInterval);
    appState.lastTickAt = Date.now();

    appState.timerInterval = setInterval(function () {
      const state = appState.match;
      if (!state || state.status !== 'playing') return;

      const now = Date.now();
      const dt = (now - appState.lastTickAt) / 1000;
      appState.lastTickAt = now;

      if (appState.isPaused || document.hidden || isAnyDialogOpen()) {
        return;
      }

      const prevShown = Math.ceil(state.remainingSeconds);
      Engine.tickTimer(state, dt);
      const nextShown = Math.ceil(state.remainingSeconds);

      if (nextShown !== prevShown || state.status === 'timeout') {
        renderHud();
      }

      if (state.status === 'timeout') {
        AudioFX.playTimeout();
        vibrate([25, 35, 25]);
        Storage.clearActiveMatch();
        renderInputArea();
        openSummaryModal();
        return;
      }

      if (now - appState.lastSavedAt >= 5000) {
        persistActiveMatch();
      }
    }, 250);
  }

  function handleKeydown(event) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (isAnyDialogOpen()) return;
    if (!appState.match || appState.match.status !== 'playing' || appState.isPaused) return;

    if (event.key === 'Backspace') {
      event.preventDefault();
      handleBackspace();
      return;
    }

    if (event.key === 'Escape') {
      event.preventDefault();
      handleClear();
      return;
    }

    if (event.key === 'Enter') {
      event.preventDefault();
      handleSubmit();
      return;
    }

    if (event.key === ' ' || event.code === 'Space') {
      event.preventDefault();
      handleShuffle();
      return;
    }

    if (event.key && event.key.length === 1) {
      const norm = Engine.normalizeKey(event.key);
      if (!/^[A-ZÇ]$/.test(norm)) return;

      const tray = appState.match.tray;
      const used = new Set(appState.selectedIndices);
      for (let i = 0; i < tray.length; i += 1) {
        if (!used.has(i) && Engine.normalizeKey(tray[i]) === norm) {
          event.preventDefault();
          handleTrayTileTap(i);
          return;
        }
      }

      event.preventDefault();
      triggerComposerShake();
    }
  }

  function setupEventListeners() {
    dom.btnBackspace.addEventListener('click', handleBackspace);
    dom.btnShuffle.addEventListener('click', handleShuffle);
    dom.btnHint.addEventListener('click', handleHint);
    dom.btnSubmit.addEventListener('click', handleSubmit);

    dom.btnChallengeBadge.addEventListener('click', function () {
      openChallengeIntro(false);
    });
    dom.btnStartChallenge.addEventListener('click', function () {
      closeDialog(dom.dialogChallenge);
    });

    dom.btnNextMatch.addEventListener('click', handleNextMatchClick);
    dom.btnConfirmNextOk.addEventListener('click', function () {
      closeDialog(dom.dialogConfirmNext);
      advanceToNextMatch();
    });

    dom.btnPause.addEventListener('click', function () {
      pauseGame(true);
    });
    dom.btnResume.addEventListener('click', function () {
      closeDialog(dom.dialogPause);
    });
    dom.btnPauseBonus.addEventListener('click', function () {
      openBonusModal(true);
    });
    dom.btnPauseSkip.addEventListener('click', function () {
      closeDialog(dom.dialogPause);
      skipToAnotherMatch();
    });
    dom.btnPauseRestart.addEventListener('click', function () {
      closeDialog(dom.dialogPause);
      replayCurrentMatch();
    });
    dom.btnPauseSettings.addEventListener('click', function () {
      openSettingsModal(true);
    });

    dom.btnSummaryNext.addEventListener('click', function () {
      closeDialog(dom.dialogSummary);
      advanceToNextMatch();
    });
    dom.btnSummaryReplay.addEventListener('click', function () {
      closeDialog(dom.dialogSummary);
      replayCurrentMatch();
    });

    for (let i = 0; i < dom.themeOptions.length; i += 1) {
      const chip = dom.themeOptions[i];
      chip.addEventListener('click', function () {
        updateSettings({ theme: chip.dataset.themeOption });
      });
    }

    dom.toggleSound.addEventListener('change', function () {
      updateSettings({ sound: dom.toggleSound.checked });
    });

    dom.toggleHaptics.addEventListener('change', function () {
      updateSettings({ haptics: dom.toggleHaptics.checked });
      if (dom.toggleHaptics.checked) vibrate(10);
    });

    document.addEventListener('keydown', handleKeydown);

    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        persistActiveMatch();
        if (appState.match && appState.match.status === 'playing' && !appState.isPaused && !isAnyDialogOpen()) {
          pauseGame(true);
        }
      } else {
        appState.lastTickAt = Date.now();
      }
    });

    global.addEventListener('pagehide', persistActiveMatch);

    global.addEventListener('beforeinstallprompt', function (event) {
      event.preventDefault();
      appState.deferredInstallPrompt = event;
      dom.btnInstall.hidden = false;
    });

    dom.btnInstall.addEventListener('click', async function () {
      const promptEvent = appState.deferredInstallPrompt;
      if (!promptEvent) return;
      dom.btnInstall.hidden = true;
      appState.deferredInstallPrompt = null;
      try {
        await promptEvent.prompt();
        await promptEvent.userChoice;
      } catch (_err) {
        // Ignorado se o usuário cancelar
      }
    });

    global.addEventListener('appinstalled', function () {
      appState.deferredInstallPrompt = null;
      dom.btnInstall.hidden = true;
      showToast('Trocaletra instalado com sucesso!', 'success');
    });

    if (typeof ResizeObserver === 'function' && dom.wordGridScroller) {
      const observer = new ResizeObserver(fitWordGrid);
      observer.observe(dom.wordGridScroller);
    } else {
      global.addEventListener('resize', fitWordGrid);
    }
  }

  function registerServiceWorker() {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    if (typeof location !== 'undefined' && location.protocol === 'file:') return;
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(function () {});
  }

  function init() {
    syncSettingsUI();
    setupAllDialogs();
    setupEventListeners();

    if (LEVELS.length > 0) {
      const savedActive = Storage.getActiveMatch();
      const currentIdx = Storage.getCurrentLevelIndex(LEVELS.length);
      let level = LEVELS[currentIdx] || LEVELS[0];
      let savedToRestore = null;

      if (savedActive && savedActive.status === 'playing') {
        if (savedActive.levelId === level.id) {
          savedToRestore = savedActive;
        } else {
          for (let i = 0; i < LEVELS.length; i += 1) {
            if (LEVELS[i].id === savedActive.levelId) {
              level = LEVELS[i];
              savedToRestore = savedActive;
              break;
            }
          }
        }
      } else if (savedActive) {
        Storage.clearActiveMatch();
      }

      startMatchForLevel(level, savedToRestore, false);
    }

    startTimerLoop();
    registerServiceWorker();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
