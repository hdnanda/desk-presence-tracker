/**
 * app.js - Desk Presence Tracker Core Application Logic
 */

const APP_VERSION = 'v28';

// Category Definitions
const CATEGORIES = {
  working: {
    key: 'working',
    label: 'At desk, working',
    color: 'var(--cat-working)',
    hex: '#2ea043'
  },
  not_working: {
    key: 'not_working',
    label: 'At desk, not working',
    color: 'var(--cat-not-working)',
    hex: '#d29922'
  },
  away: {
    key: 'away',
    label: 'Away from desk / not engaging',
    color: 'var(--cat-away)',
    hex: '#58a6ff'
  },
  break: {
    key: 'break',
    label: 'Intentional break',
    color: 'var(--cat-break)',
    hex: '#bc8cff'
  }
};

class DeskTrackerApp {
  constructor() {
    this.currentSession = null;
    this.timerIntervalId = null;
    this.titleFlashIntervalId = null;
    this.originalTitle = document.title;
    this.audioCtx = null;
    this.chimeBuffer = null;
    this.chimeArrayBuffer = null;
    this.chimeAudio = null;
    this.swRegistration = null;

    // Default configuration
    this.selectedIntervalMinutes = 30;
    this.snoozeLimit = 2;
    this.currentTheme = 'default';

    // Split slot state tracking (Phase 3)
    this.splitSlotContext = null;
    this.splitToastTimeout = null;

    // ActivityWatch state (Phase 5)
    this.currentAwActivities = [];
    this.isAwViewActive = false;
    this.lastBreakAwCheckAt = 0;
    this.breakAwCheckInFlight = false;
    this.breakAwDismissedForStartedAt = null;

    // Cloud Sync & Mobile Remote state
    this.isMobileRemoteMode = false;
    this.remoteState = null;
    this.remoteTimerIntervalId = null;
    this.lastSyncedUpdatedAtMs = 0;

    this.cacheDOMElements();
    this.bindEvents();
  }

  cacheDOMElements() {
    // Screens
    this.screenSetup = document.getElementById('screen-setup');
    this.screenActive = document.getElementById('screen-active');

    // Modals
    this.modalCheckin = document.getElementById('modal-checkin');
    this.modalSummary = document.getElementById('modal-summary');
    this.modalSettings = document.getElementById('modal-settings');

    // Setup screen elements
    this.setupIntervalSelector = document.getElementById('setup-interval-selector');
    this.btnStartSession = document.getElementById('btn-start-session');
    this.historyContainer = document.getElementById('history-container');

    // Setup Tabs, Weekly Analytics & Wrapped (hidden during active session)
    this.tabHistory = document.getElementById('tab-history');
    this.tabAnalytics = document.getElementById('tab-analytics');
    this.panelHistory = document.getElementById('panel-history');
    this.panelAnalytics = document.getElementById('panel-analytics');
    this.analyticsRangeLabel = document.getElementById('analytics-range-label');
    this.btnOpenWrapped = document.getElementById('btn-open-wrapped');
    this.weeklyFocusTime = document.getElementById('weekly-focus-time');
    this.weeklyWorkingPct = document.getElementById('weekly-working-pct');
    this.weeklyDaysCount = document.getElementById('weekly-days-count');
    this.weeklyPeakHour = document.getElementById('weekly-peak-hour');
    this.weeklyDaysTableBody = document.getElementById('weekly-days-table-body');
    this.weeklyTopAppsBody = document.getElementById('weekly-top-apps-body');
    this.modalWrapped = document.getElementById('modal-wrapped');
    this.wrappedProgressBar = document.getElementById('wrapped-progress-bar');
    this.wrappedKicker = document.getElementById('wrapped-kicker');
    this.wrappedStage = document.getElementById('wrapped-stage');
    this.wrappedStepLabel = document.getElementById('wrapped-step-label');
    this.btnWrappedPrev = document.getElementById('btn-wrapped-prev');
    this.btnWrappedNext = document.getElementById('btn-wrapped-next');
    this.btnWrappedClose = document.getElementById('btn-wrapped-close');

    // Active session screen elements
    this.timerHero = document.getElementById('timer-hero');
    this.timerHeroSubtext = document.getElementById('timer-hero-subtext');
    this.timerCountdown = document.getElementById('timer-countdown');
    this.flipMin = document.getElementById('flip-min');
    this.flipSec = document.getElementById('flip-sec');
    this.flipCardMin = document.getElementById('flip-card-min');
    this.flipCardSec = document.getElementById('flip-card-sec');
    this.sessionStartedLabel = document.getElementById('session-started-label');
    this.statElapsed = document.getElementById('stat-elapsed');
    this.statCheckins = document.getElementById('stat-checkins');
    this.statWorkingPct = document.getElementById('stat-working-pct');
    this.activeTimelineBar = document.getElementById('active-timeline-bar');
    this.timelineIntervalsCount = document.getElementById('timeline-intervals-count');
    this.btnManualCheckin = document.getElementById('btn-manual-checkin');
    this.btnToggleBreak = document.getElementById('btn-toggle-break');
    this.btnEndDay = document.getElementById('btn-end-day');
    this.awBreakBanner = document.getElementById('aw-break-banner');
    this.awBreakBannerDetail = document.getElementById('aw-break-banner-detail');
    this.btnAwEndBreak = document.getElementById('btn-aw-end-break');
    this.btnAwDismissBreak = document.getElementById('btn-aw-dismiss-break');

    // Check-in modal elements
    this.modalCheckinTitle = document.getElementById('modal-checkin-title');
    this.modalCheckinTime = document.getElementById('modal-checkin-time');
    this.checkinNoteInput = document.getElementById('checkin-note-input');
    this.btnSnooze = document.getElementById('btn-snooze');
    this.snoozeCountBadge = document.getElementById('snooze-count-badge');
    this.categoryButtons = document.querySelectorAll('.category-choice-btn');

    // ActivityWatch elements (Phase 5)
    this.headerAwStatus = document.getElementById('header-aw-status');
    this.headerAwDot = document.getElementById('header-aw-dot');
    this.headerAwText = document.getElementById('header-aw-text');
    this.awCheckinView = document.getElementById('aw-checkin-view');
    this.manualCheckinView = document.getElementById('manual-checkin-view');
    this.awStatusPill = document.getElementById('aw-status-pill');
    this.awStatusDot = document.getElementById('aw-status-dot');
    this.awStatusText = document.getElementById('aw-status-text');
    this.awActivitiesList = document.getElementById('aw-activities-list');
    this.awOfflineBanner = document.getElementById('aw-offline-banner');
    this.btnSubmitAwCheckin = document.getElementById('btn-submit-aw-checkin');
    this.btnAddManualActivity = document.getElementById('btn-add-manual-activity');
    this.btnSwitchToManual = document.getElementById('btn-switch-to-manual');
    this.btnSwitchToAw = document.getElementById('btn-switch-to-aw');
    this.manualSwitchBackContainer = document.getElementById('manual-switch-back-container');
    this.keyboardShortcutHint = document.getElementById('keyboard-shortcut-hint');

    // Split slot toast elements
    this.splitSlotToast = document.getElementById('split-slot-toast');
    this.splitToastDot = document.getElementById('split-toast-dot');
    this.splitToastLabel = document.getElementById('split-toast-label');
    this.btnAddSplit = document.getElementById('btn-add-split');
    this.btnDismissSplit = document.getElementById('btn-dismiss-split');

    // Summary modal elements
    this.modalSummarySubtitle = document.getElementById('modal-summary-subtitle');
    this.summaryTimelineBar = document.getElementById('summary-timeline-bar');
    this.summaryTableBody = document.getElementById('summary-table-body');
    this.btnSummaryExportCsv = document.getElementById('btn-summary-export-csv');
    this.btnSummaryClose = document.getElementById('btn-summary-close');

    // Settings & Theme elements
    this.btnThemeToggle = document.getElementById('btn-theme-toggle');
    this.btnActiveThemeToggle = document.getElementById('btn-active-theme-toggle');
    this.settingThemeSelector = document.getElementById('setting-theme-selector');
    this.metaThemeColor = document.getElementById('meta-theme-color');
    this.btnSettings = document.getElementById('btn-settings');
    this.settingDefaultInterval = document.getElementById('setting-default-interval');
    this.btnTestSound = document.getElementById('btn-test-sound');
    this.btnExportBackup = document.getElementById('btn-export-backup');
    this.btnImportBackup = document.getElementById('btn-import-backup');
    this.inputImportBackup = document.getElementById('input-import-backup');
    this.backupStatusMsg = document.getElementById('backup-status-msg');
    this.btnSaveSettings = document.getElementById('btn-save-settings');
    this.settingAppVersion = document.getElementById('setting-app-version');
    if (this.settingAppVersion) {
      this.settingAppVersion.textContent = `Version ${APP_VERSION}`;
    }

    // Cloud Sync & Mobile Remote elements
    this.screenRemote = document.getElementById('screen-remote');
    this.remoteStatusPill = document.getElementById('remote-status-pill');
    this.remoteSyncDot = document.getElementById('remote-sync-dot');
    this.remoteStatusLabel = document.getElementById('remote-status-label');
    this.remoteTimerHero = document.getElementById('remote-timer-hero');
    this.remoteTimerSubtext = document.getElementById('remote-timer-subtext');
    this.remoteTimer = document.getElementById('remote-timer');
    this.btnRemoteToggleBreak = document.getElementById('btn-remote-toggle-break');
    this.settingSyncEnabled = document.getElementById('setting-sync-enabled');
    this.settingFirebaseUrl = document.getElementById('setting-firebase-url');
    this.settingFirebaseSecret = document.getElementById('setting-firebase-secret');
    this.settingSyncId = document.getElementById('setting-sync-id');
    this.btnTestSync = document.getElementById('btn-test-sync');
    this.syncTestFeedback = document.getElementById('sync-test-feedback');
    this.settingSyncStatus = document.getElementById('setting-sync-status');

    // Notification banner
    this.notifBanner = document.getElementById('notif-permission-banner');
    this.btnRequestNotif = document.getElementById('btn-request-notif');
  }

  async init() {
    await window.presenceDB.init();

    // Register Service Worker
    this.registerServiceWorker();

    // Preload custom notification audio
    this.preloadChimeAudio();

    // Load saved settings
    await this.loadSettings();

    // Check if running in minimal Phone Remote mode
    this.isMobileRemoteMode = this.shouldUseRemoteMode();
    if (this.isMobileRemoteMode) {
      this.enterMobileRemoteMode();
      return;
    }

    // Check Notification permission
    this.checkNotificationPermission();

    // Check live ActivityWatch status for header indicator and keep it updated
    this.refreshHeaderAwStatus();
    if (!this.awStatusIntervalId) {
      this.awStatusIntervalId = setInterval(() => {
        if (!document.hidden && !this.isMobileRemoteMode) {
          this.refreshHeaderAwStatus();
        }
      }, 30000);
    }

    // Start real-time Break Mode SSE listener if sync is configured
    this.startCloudSyncIfConfigured();

    // Check for in-progress session (Phase 2 Mid-day Resume)
    const activeSession = await window.presenceDB.getActiveSession();
    if (activeSession) {
      console.log('Resuming active session from IndexedDB:', activeSession);
      this.resumeSession(activeSession);
    } else {
      this.showScreen('setup');
      await this.renderHistoryList();
    }
  }

  // --- Service Worker & Notifications ---

  updateAwStatusBadges(isConnected) {
    if (this.headerAwStatus && this.headerAwDot && this.headerAwText) {
      this.headerAwStatus.classList.toggle('is-connected', isConnected);
      this.headerAwStatus.classList.toggle('is-disconnected', !isConnected);
      this.headerAwDot.classList.toggle('connected', isConnected);
      this.headerAwDot.classList.toggle('disconnected', !isConnected);
      this.headerAwText.textContent = isConnected ? 'AW connected' : 'AW not connected';

      if (isConnected && window.awClient) {
        const mode = window.awClient.activeBase === window.awClient.primaryBase ? 'direct' : 'proxy';
        const bucketInfo = window.awClient.windowBucketId ? ` • ${window.awClient.windowBucketId}` : '';
        this.headerAwStatus.title = `ActivityWatch connected (${mode}${bucketInfo}) — click to refresh`;
      } else {
        this.headerAwStatus.title = 'ActivityWatch not connected — click to retry';
      }
    }

    if (this.awStatusDot && this.awStatusText) {
      if (isConnected) {
        this.awStatusDot.style.background = 'var(--cat-working)';
        this.awStatusText.textContent = 'AW Active';
      } else {
        this.awStatusDot.style.background = 'var(--text-muted)';
        this.awStatusText.textContent = 'AW Offline';
      }
    }
  }

  async refreshHeaderAwStatus() {
    if (!window.awClient || this._checkingAwStatus) return;
    this._checkingAwStatus = true;
    try {
      const isConnected = await window.awClient.checkConnection();
      this.updateAwStatusBadges(isConnected);
    } catch (err) {
      this.updateAwStatusBadges(false);
    } finally {
      this._checkingAwStatus = false;
    }
  }

  async registerServiceWorker() {
    if ('serviceWorker' in navigator) {
      try {
        const reg = await navigator.serviceWorker.register('./sw.js');
        this.swRegistration = reg;
        reg.update().catch(() => {});
        console.log('Service Worker registered with scope:', reg.scope);
      } catch (err) {
        console.warn('Service Worker registration failed:', err);
      }
    }
  }

  checkNotificationPermission() {
    if ('Notification' in window) {
      if (Notification.permission === 'default') {
        this.notifBanner.style.display = 'flex';
      } else {
        this.notifBanner.style.display = 'none';
      }
    }
  }

  async requestNotificationPermission() {
    if ('Notification' in window) {
      const permission = await Notification.requestPermission();
      if (permission === 'granted') {
        this.notifBanner.style.display = 'none';
        this.showNotification('Notifications Enabled', 'You will receive check-in alerts even when this tab is in the background.');
      } else {
        this.notifBanner.style.display = 'none';
      }
    }
  }

  showNotification(title, body) {
    if (!('Notification' in window) || Notification.permission !== 'granted') {
      return;
    }

    const options = {
      body,
      icon: 'icons/icon-192.png',
      badge: 'icons/icon-192.png',
      tag: 'desk-presence-checkin',
      renotify: true,
      requireInteraction: true
    };

    // Try showing notification via active service worker registration first
    if (this.swRegistration && this.swRegistration.showNotification) {
      this.swRegistration.showNotification(title, options).catch(() => {
        new Notification(title, options);
      });
    } else {
      new Notification(title, options);
    }
  }

  // --- Audio Playback (Custom Notification Sound) ---

  async preloadChimeAudio() {
    try {
      this.chimeAudio = new Audio('./sounds/notification.wav');
      this.chimeAudio.preload = 'auto';

      const res = await fetch('./sounds/notification.wav');
      if (res.ok) {
        this.chimeArrayBuffer = await res.arrayBuffer();
      }
    } catch (e) {
      console.warn('Failed to preload notification audio:', e);
    }
  }

  unlockAudioContext() {
    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return null;
      if (!this.audioCtx) {
        this.audioCtx = new AudioContext();
      }
      if (this.audioCtx.state === 'suspended') {
        this.audioCtx.resume().catch(() => {});
      }
      return this.audioCtx;
    } catch (_) {
      return null;
    }
  }

  async playChime() {
    try {
      const ctx = this.unlockAudioContext();

      if (ctx) {
        if (!this.chimeBuffer && !this.chimeArrayBuffer) {
          const res = await fetch('./sounds/notification.wav');
          if (res.ok) {
            this.chimeArrayBuffer = await res.arrayBuffer();
          }
        }

        if (!this.chimeBuffer && this.chimeArrayBuffer) {
          // Clone buffer because decodeAudioData detaches the passed ArrayBuffer
          const copy = this.chimeArrayBuffer.slice(0);
          this.chimeBuffer = await ctx.decodeAudioData(copy);
        }

        if (this.chimeBuffer) {
          const source = ctx.createBufferSource();
          source.buffer = this.chimeBuffer;
          source.connect(ctx.destination);
          source.start(0);
          return;
        }
      }

      // Fallback to HTMLAudioElement
      if (!this.chimeAudio) {
        this.chimeAudio = new Audio('./sounds/notification.wav');
      }
      this.chimeAudio.currentTime = 0;
      await this.chimeAudio.play();
    } catch (e) {
      console.warn('Audio notification playback failed:', e);
    }
  }

  // --- Title Flashing Marquee ---

  startTitleFlash() {
    if (this.titleFlashIntervalId) return;

    let isAlert = true;
    this.titleFlashIntervalId = setInterval(() => {
      document.title = isAlert ? '⚠️ [Check-in Needed] Desk Presence' : this.originalTitle;
      isAlert = !isAlert;
    }, 900);
  }

  stopTitleFlash() {
    if (this.titleFlashIntervalId) {
      clearInterval(this.titleFlashIntervalId);
      this.titleFlashIntervalId = null;
    }
    document.title = this.originalTitle;
  }

  // --- Navigation & Screen Management ---

  showScreen(name) {
    this.screenSetup.classList.remove('active');
    this.screenActive.classList.remove('active');
    if (this.screenRemote) {
      this.screenRemote.classList.remove('active');
    }

    if (name === 'setup') {
      this.screenSetup.classList.add('active');
    } else if (name === 'active') {
      this.screenActive.classList.add('active');
    } else if (name === 'remote' && this.screenRemote) {
      this.screenRemote.classList.add('active');
    }
  }

  // --- Settings (Phase 3) ---

  async loadSettings() {
    const savedInterval = await window.presenceDB.getSetting('defaultIntervalMinutes', 30);
    this.selectedIntervalMinutes = parseInt(savedInterval, 10) || 30;

    let fallbackTheme = 'default';
    try {
      fallbackTheme = localStorage.getItem('deskPresenceTheme') || 'default';
    } catch (_) {}
    const savedTheme = await window.presenceDB.getSetting('theme', fallbackTheme);
    this.applyTheme(savedTheme, false);

    // Update settings modal input
    if (this.settingDefaultInterval) {
      this.settingDefaultInterval.value = this.selectedIntervalMinutes.toString();
    }

    // Update setup buttons
    this.setupIntervalSelector.querySelectorAll('.interval-btn').forEach((btn) => {
      if (parseInt(btn.dataset.minutes, 10) === this.selectedIntervalMinutes) {
        btn.classList.add('active');
      } else {
        btn.classList.remove('active');
      }
    });

    // Populate Cloud Sync Settings UI
    if (window.syncClient) {
      const syncCfg = window.syncClient.getConfig();
      if (this.settingSyncEnabled) this.settingSyncEnabled.checked = Boolean(syncCfg.syncEnabled);
      if (this.settingFirebaseUrl) this.settingFirebaseUrl.value = syncCfg.firebaseUrl || '';
      if (this.settingFirebaseSecret) this.settingFirebaseSecret.value = syncCfg.firebaseSecret || '';
      if (this.settingSyncId) this.settingSyncId.value = syncCfg.syncId || '';
      this.updateSyncStatusBadge(window.syncClient.status);
    }
  }

  applyTheme(themeName, persist = true) {
    const theme = themeName === 'flip' ? 'flip' : 'default';
    this.currentTheme = theme;

    if (theme === 'flip') {
      document.documentElement.dataset.theme = 'flip';
    } else {
      delete document.documentElement.dataset.theme;
    }

    if (this.metaThemeColor) {
      this.metaThemeColor.setAttribute('content', theme === 'flip' ? '#000000' : '#0f1115');
    }

    if (this.btnThemeToggle) {
      this.btnThemeToggle.setAttribute('aria-checked', theme === 'flip' ? 'true' : 'false');
    }

    if (this.btnActiveThemeToggle) {
      this.btnActiveThemeToggle.setAttribute('aria-checked', theme === 'flip' ? 'true' : 'false');
    }

    if (this.settingThemeSelector) {
      this.settingThemeSelector.querySelectorAll('[data-theme-choice]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.themeChoice === theme);
      });
    }

    if (persist) {
      try {
        localStorage.setItem('deskPresenceTheme', theme);
      } catch (_) {}
      window.presenceDB.setSetting('theme', theme).catch(() => {});
    }
  }

  async saveSettings() {
    const interval = parseInt(this.settingDefaultInterval.value, 10) || 30;
    this.selectedIntervalMinutes = interval;
    await window.presenceDB.setSetting('defaultIntervalMinutes', interval);

    // Update setup buttons
    this.setupIntervalSelector.querySelectorAll('.interval-btn').forEach((btn) => {
      if (parseInt(btn.dataset.minutes, 10) === interval) {
        btn.classList.add('active');
      } else {
        btn.classList.remove('active');
      }
    });

    // Persist Cloud Sync configuration in localStorage
    if (window.syncClient) {
      window.syncClient.setConfig({
        syncEnabled: this.settingSyncEnabled ? this.settingSyncEnabled.checked : false,
        firebaseUrl: this.settingFirebaseUrl ? this.settingFirebaseUrl.value : '',
        firebaseSecret: this.settingFirebaseSecret ? this.settingFirebaseSecret.value : '',
        syncId: this.settingSyncId ? this.settingSyncId.value : ''
      });
    }

    this.modalSettings.classList.remove('active');

    const nextRemoteMode = this.shouldUseRemoteMode();
    if (nextRemoteMode) {
      this.isMobileRemoteMode = true;
      this.enterMobileRemoteMode();
    } else if (this.isMobileRemoteMode) {
      await this.exitMobileRemoteMode();
    } else {
      this.startCloudSyncIfConfigured();
      if (this.currentSession && window.syncClient && window.syncClient.isConfigured()) {
        const mode = this.currentSession.onBreak ? 'break' : 'working';
        const nowMs = Date.now();
        this.currentSession.syncUpdatedAt = nowMs;
        this.lastSyncedUpdatedAtMs = nowMs;
        window.syncClient.pushState(this.buildSyncPayload(mode, { updatedAt: nowMs }));
      }
    }
  }

  // --- Cloud Sync & Phone Remote Mode ---

  shouldUseRemoteMode() {
    if (!window.syncClient || !window.syncClient.isConfigured()) return false;
    const params = new URLSearchParams(window.location.search);
    if (params.get('remote') === '1') return true;
    return Boolean(window.matchMedia && window.matchMedia('(max-width: 600px)').matches);
  }

  parseTimestampMs(val) {
    if (typeof val === 'number' && !Number.isNaN(val)) return val;
    if (typeof val === 'string' && val.trim()) {
      if (/^\d+$/.test(val.trim())) return parseInt(val.trim(), 10);
      const parsed = Date.parse(val);
      return Number.isNaN(parsed) ? null : parsed;
    }
    return null;
  }

  updateSyncStatusBadge(status) {
    if (!this.settingSyncStatus) return;
    this.settingSyncStatus.classList.remove('is-connected', 'is-connecting', 'is-error');
    if (status === 'connected') {
      this.settingSyncStatus.textContent = 'Connected';
      this.settingSyncStatus.classList.add('is-connected');
    } else if (status === 'connecting') {
      this.settingSyncStatus.textContent = 'Connecting...';
      this.settingSyncStatus.classList.add('is-connecting');
    } else if (status === 'error') {
      this.settingSyncStatus.textContent = 'Error / Retry';
      this.settingSyncStatus.classList.add('is-error');
    } else {
      this.settingSyncStatus.textContent = 'Disconnected';
    }
  }

  async testSyncConnection() {
    if (!window.syncClient || !this.syncTestFeedback) return;
    const draftCfg = {
      syncEnabled: true,
      firebaseUrl: this.settingFirebaseUrl ? this.settingFirebaseUrl.value : '',
      firebaseSecret: this.settingFirebaseSecret ? this.settingFirebaseSecret.value : '',
      syncId: this.settingSyncId ? this.settingSyncId.value : ''
    };
    this.syncTestFeedback.classList.remove('is-ok', 'is-err');
    this.syncTestFeedback.textContent = 'Testing...';

    const result = await window.syncClient.testConnection(draftCfg);
    if (result.ok) {
      const modeText = result.state && result.state.mode ? `mode: ${result.state.mode}` : 'node empty (ready)';
      this.syncTestFeedback.classList.add('is-ok');
      this.syncTestFeedback.textContent = `Connected (${modeText})`;
    } else {
      this.syncTestFeedback.classList.add('is-err');
      this.syncTestFeedback.textContent = result.error || 'Connection failed';
    }
  }

  buildSyncPayload(mode, extra = {}) {
    const nowMs = Date.now();
    if (!this.currentSession || mode === 'idle') {
      return {
        mode: 'idle',
        sessionId: null,
        startedAt: null,
        breakStartedAt: null,
        breakEndedAt: null,
        pausedRemainingMs: null,
        nextCheckInDue: null,
        updatedAt: nowMs,
        updatedBy: 'desktop',
        ...extra
      };
    }

    return {
      mode,
      sessionId: this.currentSession.sessionId || `sess_${new Date(this.currentSession.startedAt).getTime()}`,
      startedAt: this.currentSession.startedAt,
      breakStartedAt: this.currentSession.breakStartedAt || null,
      breakEndedAt: null,
      pausedRemainingMs: this.currentSession.pausedRemainingMs || null,
      nextCheckInDue: this.currentSession.nextCheckInDue || null,
      updatedAt: nowMs,
      updatedBy: 'desktop',
      ...extra
    };
  }

  startCloudSyncIfConfigured() {
    if (!window.syncClient) return;
    if (!window.syncClient.isConfigured()) {
      window.syncClient.stopListening();
      this.updateSyncStatusBadge('disconnected');
      return;
    }

    window.syncClient.startListening({
      onState: (remoteState, meta) => {
        this.handleRemoteSyncUpdate(remoteState, meta);
      },
      onStatusChange: (status) => {
        this.updateSyncStatusBadge(status);
        if (this.isMobileRemoteMode) {
          this.renderMobileRemoteUI();
        }
      }
    });
  }

  async handleRemoteSyncUpdate(remoteState, meta = {}) {
    if (!remoteState || typeof remoteState !== 'object' || !remoteState.mode) {
      if (this.isMobileRemoteMode) {
        this.remoteState = null;
        this.renderMobileRemoteUI();
        return;
      }
      if (meta && meta.initial && this.currentSession && window.syncClient && window.syncClient.isConfigured()) {
        const mode = this.currentSession.onBreak ? 'break' : 'working';
        const nowMs = Date.now();
        this.currentSession.syncUpdatedAt = nowMs;
        this.lastSyncedUpdatedAtMs = nowMs;
        window.syncClient.pushState(this.buildSyncPayload(mode, { updatedAt: nowMs }));
      }
      return;
    }

    const remoteUpdatedAtMs = this.parseTimestampMs(remoteState.updatedAt) || 0;
    this.remoteState = { ...remoteState };

    if (this.isMobileRemoteMode) {
      this.renderMobileRemoteUI();
      return;
    }

    // Desktop is single source of truth; ignore our own echo updates
    if (remoteState.updatedBy === 'desktop') {
      // On initial reload/connect, heal Firebase if local nextCheckInDue differs by >2s (e.g. after updating SW)
      if (meta && meta.initial && this.currentSession && window.syncClient && window.syncClient.isConfigured()) {
        const localMode = this.currentSession.onBreak ? 'break' : 'working';
        const remoteDue = this.parseTimestampMs(remoteState.nextCheckInDue) || 0;
        const localDue = this.currentSession.nextCheckInDue || 0;
        if (remoteState.mode !== localMode || Math.abs(remoteDue - localDue) > 2000) {
          const nowMs = Date.now();
          this.currentSession.syncUpdatedAt = nowMs;
          this.lastSyncedUpdatedAtMs = nowMs;
          window.syncClient.pushState(this.buildSyncPayload(localMode, { updatedAt: nowMs }));
        }
      }
      return;
    }

    const minKnownTs = Math.max(
      this.lastSyncedUpdatedAtMs || 0,
      (this.currentSession && this.currentSession.syncUpdatedAt) || 0
    );
    if (remoteUpdatedAtMs > 0 && remoteUpdatedAtMs <= minKnownTs) {
      return;
    }
    if (remoteUpdatedAtMs > 0) {
      this.lastSyncedUpdatedAtMs = remoteUpdatedAtMs;
    }

    if (!this.currentSession) return;

    if (remoteState.mode === 'break' && !this.currentSession.onBreak) {
      await this.startBreakMode({
        remoteBreakStartedAt: remoteState.breakStartedAt,
        remoteUpdatedAt: remoteUpdatedAtMs,
        skipSyncPush: true
      });
    } else if (remoteState.mode === 'working' && this.currentSession.onBreak) {
      await this.endBreakMode({
        remoteBreakEndedAt: remoteState.breakEndedAt,
        remoteBreakStartedAt: remoteState.breakStartedAt,
        remoteUpdatedAt: remoteUpdatedAtMs,
        skipSyncPush: true
      });
    } else if (remoteState.mode === 'idle') {
      await this.endDaySession({
        endedAtMs: this.parseTimestampMs(remoteState.breakEndedAt) || remoteUpdatedAtMs || Date.now(),
        skipSyncPush: true
      });
    }
  }

  enterMobileRemoteMode() {
    document.body.classList.add('mobile-remote-mode');
    if (this.timerIntervalId) {
      clearInterval(this.timerIntervalId);
      this.timerIntervalId = null;
    }
    this.stopTitleFlash();
    [this.modalCheckin, this.modalSummary, this.modalWrapped].forEach((m) => {
      if (m) m.classList.remove('active');
    });

    this.showScreen('remote');
    this.startCloudSyncIfConfigured();

    this.renderMobileRemoteUI();
    this.startRemoteTimerLoop();
  }

  async exitMobileRemoteMode() {
    this.isMobileRemoteMode = false;
    document.body.classList.remove('mobile-remote-mode');
    if (this.remoteTimerIntervalId) {
      clearInterval(this.remoteTimerIntervalId);
      this.remoteTimerIntervalId = null;
    }
    this.startCloudSyncIfConfigured();
    const activeSession = await window.presenceDB.getActiveSession();
    if (activeSession) {
      this.resumeSession(activeSession);
    } else {
      this.showScreen('setup');
      await this.renderHistoryList();
    }
  }

  updateRemoteTimerDisplay() {
    if (!this.isMobileRemoteMode || !this.remoteTimer) return;
    const state = this.remoteState;
    if (!state || state.mode === 'idle') {
      this.remoteTimer.textContent = '--:--';
      return;
    }

    const now = Date.now();
    if (state.mode === 'break') {
      const startMs = this.parseTimestampMs(state.breakStartedAt) || now;
      const secs = Math.max(0, Math.floor((now - startMs) / 1000));
      const mins = Math.floor(secs / 60);
      const remSecs = secs % 60;
      this.remoteTimer.textContent = `${mins.toString().padStart(2, '0')}:${remSecs.toString().padStart(2, '0')}`;
      return;
    }

    if (state.mode === 'working') {
      const dueMs = this.parseTimestampMs(state.nextCheckInDue);
      if (dueMs && dueMs > now) {
        const totalSecs = Math.ceil((dueMs - now) / 1000);
        const mins = Math.floor(totalSecs / 60);
        const secs = totalSecs % 60;
        this.remoteTimer.textContent = `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
      } else {
        const startedMs = this.parseTimestampMs(state.startedAt) || now;
        const elapsedSecs = Math.max(0, Math.floor((now - startedMs) / 1000));
        const mins = Math.floor(elapsedSecs / 60);
        const secs = elapsedSecs % 60;
        this.remoteTimer.textContent = `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
      }
    }
  }

  startRemoteTimerLoop() {
    if (this.remoteTimerIntervalId) clearInterval(this.remoteTimerIntervalId);
    this.updateRemoteTimerDisplay();
    this.remoteTimerIntervalId = setInterval(() => this.updateRemoteTimerDisplay(), 1000);
  }

  renderMobileRemoteUI() {
    if (!this.screenRemote) return;
    const state = this.remoteState;
    const mode = state && state.mode ? state.mode : 'idle';

    if (this.remoteStatusPill) {
      this.remoteStatusPill.classList.remove('is-working', 'is-break', 'is-idle');
      if (mode === 'working') this.remoteStatusPill.classList.add('is-working');
      else if (mode === 'break') this.remoteStatusPill.classList.add('is-break');
      else this.remoteStatusPill.classList.add('is-idle');
    }

    if (this.remoteStatusLabel) {
      if (mode === 'working') this.remoteStatusLabel.textContent = 'Working';
      else if (mode === 'break') this.remoteStatusLabel.textContent = 'On Break';
      else this.remoteStatusLabel.textContent = 'No Active Session';
    }

    if (this.remoteTimerHero) {
      this.remoteTimerHero.classList.toggle('is-on-break', mode === 'break');
    }

    if (this.remoteTimerSubtext) {
      if (mode === 'break') this.remoteTimerSubtext.textContent = 'On Break';
      else if (mode === 'working') {
        const dueMs = this.parseTimestampMs(state && state.nextCheckInDue);
        this.remoteTimerSubtext.textContent = (dueMs && dueMs > Date.now()) ? 'Next Check-in In' : 'Session Elapsed';
      } else {
        this.remoteTimerSubtext.textContent = 'Desktop Idle';
      }
    }

    if (this.btnRemoteToggleBreak) {
      if (mode === 'working') {
        this.btnRemoteToggleBreak.disabled = false;
        this.btnRemoteToggleBreak.textContent = 'Take Break';
        this.btnRemoteToggleBreak.classList.remove('is-active');
      } else if (mode === 'break') {
        this.btnRemoteToggleBreak.disabled = false;
        this.btnRemoteToggleBreak.textContent = 'Back at Desk';
        this.btnRemoteToggleBreak.classList.add('is-active');
      } else {
        this.btnRemoteToggleBreak.disabled = true;
        this.btnRemoteToggleBreak.textContent = 'Waiting for Desktop Session';
        this.btnRemoteToggleBreak.classList.remove('is-active');
      }
    }

    this.updateRemoteTimerDisplay();
  }

  async handleRemoteToggleBreak() {
    if (!window.syncClient || !this.remoteState) return;
    const mode = this.remoteState.mode;
    if (mode !== 'working' && mode !== 'break') return;

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    let patch;

    if (mode === 'working') {
      const dueMs = this.parseTimestampMs(this.remoteState.nextCheckInDue);
      const pausedRemainingMs = dueMs ? Math.max(0, dueMs - nowMs) : (this.remoteState.pausedRemainingMs || null);
      patch = {
        mode: 'break',
        breakStartedAt: nowIso,
        breakEndedAt: null,
        pausedRemainingMs,
        updatedAt: nowMs,
        updatedBy: 'mobile-web'
      };
    } else {
      const remaining = this.remoteState.pausedRemainingMs;
      const restoredDue = (typeof remaining === 'number' && remaining > 0) ? (nowMs + remaining) : this.remoteState.nextCheckInDue;
      patch = {
        mode: 'working',
        breakEndedAt: nowIso,
        breakStartedAt: null,
        pausedRemainingMs: null,
        ...(restoredDue ? { nextCheckInDue: restoredDue } : {}),
        updatedAt: nowMs,
        updatedBy: 'mobile-web'
      };
    }

    this.remoteState = { ...this.remoteState, ...patch };
    this.renderMobileRemoteUI();
    await window.syncClient.pushState(patch);
  }

  // --- Session Lifecycle ---

  async startNewSession() {
    this.unlockAudioContext();
    const now = new Date();
    const nowMs = now.getTime();
    const dateStr = now.toISOString().slice(0, 10);
    const intervalMs = this.selectedIntervalMinutes * 60 * 1000;

    this.currentSession = {
      sessionId: `sess_${nowMs}`,
      date: dateStr,
      interval: this.selectedIntervalMinutes,
      startedAt: now.toISOString(),
      log: [],
      nextCheckInDue: nowMs + intervalMs,
      snoozeCount: 0,
      syncUpdatedAt: nowMs
    };
    this.lastSyncedUpdatedAtMs = nowMs;

    await window.presenceDB.saveActiveSession(this.currentSession);
    if (window.syncClient && window.syncClient.isConfigured()) {
      window.syncClient.pushState(this.buildSyncPayload('working', { updatedAt: nowMs }));
    }
    this.enterActiveSession();
  }

  resumeSession(sessionData) {
    this.currentSession = sessionData;
    if (!this.currentSession.sessionId) {
      this.currentSession.sessionId = `sess_${new Date(this.currentSession.startedAt).getTime()}`;
    }
    this.selectedIntervalMinutes = sessionData.interval || 30;
    this.enterActiveSession();
  }

  enterActiveSession() {
    this.showScreen('active');

    const startDate = new Date(this.currentSession.startedAt);
    const timeStr = startDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    this.sessionStartedLabel.textContent = `Session started today at ${timeStr} (${this.currentSession.interval}m intervals)`;

    this.updateBreakModeUI();
    this.updateStatsAndTimeline();
    this.startTimerLoop();

    // Check if check-in is already due or overdue (suppressed while on break)
    if (!this.currentSession.onBreak && Date.now() >= this.currentSession.nextCheckInDue) {
      this.triggerCheckInPrompt();
    }
  }

  updateBreakModeUI() {
    const isOnBreak = Boolean(this.currentSession && this.currentSession.onBreak);
    if (this.timerHero) {
      this.timerHero.classList.toggle('is-on-break', isOnBreak);
    }
    if (this.timerHeroSubtext) {
      this.timerHeroSubtext.textContent = isOnBreak ? 'On Break' : 'Next Check-in In';
    }
    if (this.btnToggleBreak) {
      this.btnToggleBreak.textContent = isOnBreak ? 'Back at Desk' : 'Take Break';
      this.btnToggleBreak.classList.toggle('is-active', isOnBreak);
    }
    if (!isOnBreak && this.awBreakBanner) {
      this.awBreakBanner.style.display = 'none';
    }
  }

  async toggleBreakMode() {
    if (!this.currentSession) return;
    if (this.currentSession.onBreak) {
      await this.endBreakMode();
    } else {
      await this.startBreakMode();
    }
  }

  async startBreakMode(options = {}) {
    if (!this.currentSession || this.currentSession.onBreak) return;
    const nowMs = Date.now();
    const breakStartMs = (options.remoteBreakStartedAt && this.parseTimestampMs(options.remoteBreakStartedAt)) || nowMs;
    const intervalMs = (this.currentSession.interval || this.selectedIntervalMinutes || 30) * 60 * 1000;
    const remaining = this.currentSession.nextCheckInDue
      ? Math.max(0, this.currentSession.nextCheckInDue - nowMs)
      : intervalMs;

    this.currentSession.onBreak = true;
    this.currentSession.breakStartedAt = new Date(breakStartMs).toISOString();
    this.currentSession.pausedRemainingMs = remaining > 0 ? remaining : intervalMs;
    this.currentSession.syncUpdatedAt = Math.max(nowMs, this.parseTimestampMs(options.remoteUpdatedAt) || 0);
    if (!options.skipSyncPush) {
      this.lastSyncedUpdatedAtMs = this.currentSession.syncUpdatedAt;
    }
    this.lastBreakAwCheckAt = 0;
    this.breakAwDismissedForStartedAt = null;

    if (this.modalCheckin && this.modalCheckin.classList.contains('active')) {
      this.modalCheckin.classList.remove('active');
    }
    this.stopTitleFlash();

    await window.presenceDB.saveActiveSession(this.currentSession);
    this.updateBreakModeUI();

    const breakElapsedSecs = Math.max(0, Math.floor((nowMs - breakStartMs) / 1000));
    const mins = Math.floor(breakElapsedSecs / 60);
    const secs = breakElapsedSecs % 60;
    this.updateCountdownDisplay(mins.toString().padStart(2, '0'), secs.toString().padStart(2, '0'));

    if (!options.skipSyncPush && window.syncClient && window.syncClient.isConfigured()) {
      window.syncClient.pushState(this.buildSyncPayload('break', { updatedAt: this.currentSession.syncUpdatedAt }));
    }
  }

  finalizeBreakLogEntry(endMs = Date.now(), options = {}) {
    if (!this.currentSession || !this.currentSession.onBreak) {
      return { breakDurationSec: 0, restoredRemaining: null };
    }
    const rawStart = this.currentSession.breakStartedAt || options.remoteBreakStartedAt;
    const breakStartMs = rawStart ? this.parseTimestampMs(rawStart) : endMs;
    const safeStartMs = (breakStartMs !== null && !Number.isNaN(breakStartMs)) ? breakStartMs : endMs;
    const breakDurationSec = Math.max(0, Math.round((endMs - safeStartMs) / 1000));

    if (breakDurationSec >= 10) {
      this.currentSession.log.push({
        state: 'break',
        at: new Date(endMs).toISOString(),
        app: 'Intentional Break',
        durationSec: breakDurationSec
      });
    }

    const restoredRemaining = this.currentSession.pausedRemainingMs;
    delete this.currentSession.onBreak;
    delete this.currentSession.breakStartedAt;
    delete this.currentSession.pausedRemainingMs;

    return { breakDurationSec, restoredRemaining };
  }

  async endBreakMode(options = {}) {
    if (!this.currentSession || !this.currentSession.onBreak) return;
    const wallNowMs = Date.now();
    const breakEndMs = (options.remoteBreakEndedAt && this.parseTimestampMs(options.remoteBreakEndedAt)) || wallNowMs;
    const { restoredRemaining } = this.finalizeBreakLogEntry(breakEndMs, options);
    const intervalMs = (this.currentSession.interval || this.selectedIntervalMinutes || 30) * 60 * 1000;
    this.currentSession.nextCheckInDue = wallNowMs + (restoredRemaining || intervalMs);
    this.currentSession.syncUpdatedAt = Math.max(wallNowMs, this.parseTimestampMs(options.remoteUpdatedAt) || 0);
    if (!options.skipSyncPush) {
      this.lastSyncedUpdatedAtMs = this.currentSession.syncUpdatedAt;
    }

    await window.presenceDB.saveActiveSession(this.currentSession);
    this.updateBreakModeUI();
    this.updateStatsAndTimeline();

    const totalSecs = Math.ceil((this.currentSession.nextCheckInDue - wallNowMs) / 1000);
    const mins = Math.floor(Math.max(0, totalSecs) / 60);
    const secs = Math.max(0, totalSecs) % 60;
    this.updateCountdownDisplay(mins.toString().padStart(2, '0'), secs.toString().padStart(2, '0'));

    if (!options.skipSyncPush && window.syncClient && window.syncClient.isConfigured()) {
      window.syncClient.pushState(this.buildSyncPayload('working', {
        breakStartedAt: null,
        breakEndedAt: new Date(breakEndMs).toISOString(),
        pausedRemainingMs: null,
        updatedAt: this.currentSession.syncUpdatedAt
      }));
    }
  }

  async checkAwBreakSafetyNet(breakStartMs, nowMs) {
    if (this.breakAwCheckInFlight || !this.currentSession || !this.currentSession.onBreak) return;
    if (this.breakAwDismissedForStartedAt === this.currentSession.breakStartedAt) return;
    if (nowMs - this.lastBreakAwCheckAt < 20000) return;
    if (!window.awClient || !window.awClient.isAvailable || !this.awBreakBanner) return;

    this.lastBreakAwCheckAt = nowMs;
    this.breakAwCheckInFlight = true;
    try {
      const result = await window.awClient.getBreakReturnActivity(breakStartMs, 120);
      if (result.detected && this.currentSession && this.currentSession.onBreak) {
        if (this.awBreakBannerDetail) {
          const durText = window.awClient.formatDuration(result.activeSec);
          this.awBreakBannerDetail.textContent = `ActivityWatch detected ${durText} of continuous activity at your desk.`;
        }
        this.awBreakBanner.style.display = 'flex';
      }
    } finally {
      this.breakAwCheckInFlight = false;
    }
  }

  startTimerLoop() {
    if (this.timerIntervalId) clearInterval(this.timerIntervalId);

    const updateTimer = () => {
      if (!this.currentSession) return;

      const now = Date.now();
      const elapsedMs = Math.max(0, now - new Date(this.currentSession.startedAt).getTime());
      this.statElapsed.textContent = this.formatDuration(elapsedMs);

      if (this.currentSession.onBreak) {
        const breakStartMs = this.currentSession.breakStartedAt
          ? new Date(this.currentSession.breakStartedAt).getTime()
          : now;
        const safeBreakStart = Number.isNaN(breakStartMs) ? now : breakStartMs;
        const breakElapsedSecs = Math.max(0, Math.floor((now - safeBreakStart) / 1000));
        const mins = Math.floor(breakElapsedSecs / 60);
        const secs = breakElapsedSecs % 60;
        this.updateCountdownDisplay(mins.toString().padStart(2, '0'), secs.toString().padStart(2, '0'));

        if (breakElapsedSecs >= 120) {
          this.checkAwBreakSafetyNet(safeBreakStart, now);
        }
        return;
      }

      const msRemaining = this.currentSession.nextCheckInDue - now;
      if (msRemaining <= 0) {
        this.updateCountdownDisplay('00', '00');
        if (!this.modalCheckin.classList.contains('active')) {
          this.triggerCheckInPrompt();
        }
      } else {
        const totalSecs = Math.ceil(msRemaining / 1000);
        const mins = Math.floor(totalSecs / 60);
        const secs = totalSecs % 60;
        this.updateCountdownDisplay(mins.toString().padStart(2, '0'), secs.toString().padStart(2, '0'));
      }
    };

    updateTimer();
    this.timerIntervalId = setInterval(updateTimer, 1000);
  }

  updateFlipCard(cardEl, nextVal) {
    if (!cardEl) return;

    const topStatic = cardEl.querySelector('.flip-top .flip-digits');
    const bottomStatic = cardEl.querySelector('.flip-bottom .flip-digits');
    const topLeaf = cardEl.querySelector('.flip-leaf-top .flip-digits');
    const bottomLeaf = cardEl.querySelector('.flip-leaf-bottom .flip-digits');

    if (!topStatic || !bottomStatic || !topLeaf || !bottomLeaf) return;

    const prevVal = cardEl.dataset.value;
    if (cardEl.dataset.initialized !== 'true') {
      topStatic.textContent = nextVal;
      bottomStatic.textContent = nextVal;
      topLeaf.textContent = nextVal;
      bottomLeaf.textContent = nextVal;
      cardEl.dataset.value = nextVal;
      cardEl.dataset.initialized = 'true';
      return;
    }

    if (prevVal === nextVal) return;

    if (cardEl._flipTimeout) {
      clearTimeout(cardEl._flipTimeout);
    }

    // Standard split-flap mechanics:
    // Top static reveals the NEW digit underneath as topLeaf (OLD) folds down;
    // Bottom static holds the OLD digit until bottomLeaf (NEW) unfolds onto it.
    topStatic.textContent = nextVal;
    bottomStatic.textContent = prevVal;
    topLeaf.textContent = prevVal;
    bottomLeaf.textContent = nextVal;
    cardEl.dataset.value = nextVal;

    cardEl.classList.remove('is-flipping');
    void cardEl.offsetWidth;
    cardEl.classList.add('is-flipping');

    cardEl._flipTimeout = setTimeout(() => {
      bottomStatic.textContent = nextVal;
      cardEl.classList.remove('is-flipping');
      cardEl._flipTimeout = null;
    }, 450);
  }

  updateCountdownDisplay(minsStr, secsStr) {
    this.timerCountdown.textContent = `${minsStr}:${secsStr}`;
    this.updateFlipCard(this.flipCardMin, minsStr);
    this.updateFlipCard(this.flipCardSec, secsStr);
  }

  // --- Check-in Prompt & Modal ---

  async triggerCheckInPrompt(isSplit = false) {
    if (isSplit && this.splitSlotContext) {
      this.isAwViewActive = false;
      this.awCheckinView.style.display = 'none';
      this.manualCheckinView.style.display = 'block';
      this.btnSubmitAwCheckin.style.display = 'none';
      if (this.manualSwitchBackContainer) this.manualSwitchBackContainer.style.display = 'none';

      const firstEntry = this.splitSlotContext.entry;
      const cat = CATEGORIES[firstEntry.state] || { label: firstEntry.state };
      if (this.modalCheckinTitle) this.modalCheckinTitle.textContent = 'Add Split Entry for Slot (2 of 2)';
      const timeStr = new Date(this.splitSlotContext.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      this.modalCheckinTime.textContent = `Sharing timestamp ${timeStr} with "${cat.label}"`;
      this.btnSnooze.style.display = 'none';
      if (this.checkinNoteInput) {
        this.checkinNoteInput.value = '';
        this.checkinNoteInput.placeholder = 'Optional note for 2nd part of this slot...';
      }
      if (this.keyboardShortcutHint) {
        this.keyboardShortcutHint.textContent = 'Press 1 - 4 on keyboard';
      }
      this.modalCheckin.classList.add('active');
      return;
    }

    this.splitSlotContext = null;
    // Play chime sound
    this.playChime();

    // Trigger Notification
    this.showNotification('Desk Presence Check-in', 'Time to log where you were and what you were doing.');

    // Start title flash
    this.startTitleFlash();

    // Format current time
    const now = new Date();
    const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    if (this.modalCheckinTitle) this.modalCheckinTitle.textContent = 'Where were you?';
    this.modalCheckinTime.textContent = `Check-in time: ${timeStr}`;

    // Update Snooze button state (Phase 4)
    this.btnSnooze.style.display = 'inline-flex';
    const currentSnoozes = this.currentSession.snoozeCount || 0;
    this.snoozeCountBadge.textContent = `(${currentSnoozes}/${this.snoozeLimit})`;
    if (currentSnoozes >= this.snoozeLimit) {
      this.btnSnooze.disabled = true;
      this.btnSnooze.style.opacity = '0.4';
      this.btnSnooze.title = 'Maximum snoozes reached for this check-in';
    } else {
      this.btnSnooze.disabled = false;
      this.btnSnooze.style.opacity = '1';
      this.btnSnooze.title = 'Postpone this check-in by 5 minutes';
    }

    if (this.checkinNoteInput) {
      this.checkinNoteInput.value = '';
      this.checkinNoteInput.placeholder = 'Optional note (e.g. solving a doubt about X)...';
    }

    // Immediately display checkin modal so the check-in is never blocked or stalled
    this.modalCheckin.classList.add('active');

    // Query ActivityWatch in background
    const intervalMs = (this.currentSession.interval || 30) * 60 * 1000;
    let sinceTimestamp;
    if (this.currentSession.log && this.currentSession.log.length > 0) {
      sinceTimestamp = this.currentSession.log[this.currentSession.log.length - 1].at;
    } else {
      // First check-in: look back the interval window so recent activity is captured
      const startedTime = new Date(this.currentSession.startedAt).getTime();
      sinceTimestamp = new Date(Math.min(startedTime, now.getTime() - intervalMs)).toISOString();
    }

    if (window.awClient) {
      try {
        const activities = await window.awClient.queryActivities(sinceTimestamp, now, this.currentSession.startedAt);
        const isConnected = window.awClient.isAvailable;

        this.updateAwStatusBadges(isConnected);

        if (activities && activities.length > 0) {
          this.isAwViewActive = true;
          this.renderAwActivitiesList(activities);
          this.awCheckinView.style.display = 'block';
          this.manualCheckinView.style.display = 'none';
          this.btnSubmitAwCheckin.style.display = 'inline-flex';
          if (this.keyboardShortcutHint) {
            this.keyboardShortcutHint.textContent = 'Tag activities above, then Save';
          }
          if (this.manualSwitchBackContainer) {
            this.manualSwitchBackContainer.style.display = 'none';
          }
          return;
        } else {
          // 0 activities returned
          if (isConnected) {
            if (this.awOfflineBanner) {
              this.awOfflineBanner.textContent = 'No recent ActivityWatch events detected. Select a category below:';
              this.awOfflineBanner.style.display = 'block';
            }
          } else {
            if (this.awOfflineBanner) {
              this.awOfflineBanner.textContent = 'ActivityWatch not reachable. Using manual category selection.';
              this.awOfflineBanner.style.display = 'block';
            }
          }
        }
      } catch (err) {
        console.warn('Error fetching AW activities in check-in:', err);
        this.updateAwStatusBadges(false);
        if (this.awOfflineBanner) {
          this.awOfflineBanner.textContent = 'ActivityWatch error. Using manual category selection.';
          this.awOfflineBanner.style.display = 'block';
        }
      }
    }

    // Fallback: Manual category view
    this.isAwViewActive = false;
    this.awCheckinView.style.display = 'none';
    this.manualCheckinView.style.display = 'block';
    this.btnSubmitAwCheckin.style.display = 'none';
    if (this.keyboardShortcutHint) {
      this.keyboardShortcutHint.textContent = 'Press 1 - 4 on keyboard';
    }
    if (this.checkinNoteInput) {
      setTimeout(() => this.checkinNoteInput.focus(), 80);
    }
  }

  renderAwActivitiesList(activities) {
    this.awActivitiesList.innerHTML = '';
    this.currentAwActivities = activities;

    activities.forEach((item, index) => {
      const row = document.createElement('div');
      row.className = 'aw-activity-item';
      row.dataset.index = index;

      const detailText = item.title || item.name;
      const durFormatted = item.durationFormatted || (item.durationSec ? `${Math.round(item.durationSec / 60)}m` : '0m');

      row.innerHTML = `
        <div class="aw-item-header">
          <div class="aw-item-title-box">
            <div class="aw-app-name" title="${this.escapeHtml(item.name)}">${this.escapeHtml(item.name)}</div>
            ${item.subtitle ? `
              <div class="aw-afk-subtitle" title="${this.escapeHtml(item.subtitle)}">${this.escapeHtml(item.subtitle)}</div>
            ` : `
              <div class="aw-app-detail" title="${this.escapeHtml(detailText)}">${this.escapeHtml(detailText)}</div>
            `}
          </div>
          <div class="aw-app-duration">${this.escapeHtml(durFormatted)}</div>
        </div>
        <div class="aw-item-tags">
          <button type="button" class="tag-pill" data-tag="working" title="At desk, working">
            <span class="legend-dot working"></span> Work
          </button>
          <button type="button" class="tag-pill" data-tag="not_working" title="At desk, not working">
            <span class="legend-dot not_working"></span> Not working
          </button>
          <button type="button" class="tag-pill" data-tag="away" title="Away from desk">
            <span class="legend-dot away"></span> Away
          </button>
          <button type="button" class="tag-pill" data-tag="break" title="Intentional break">
            <span class="legend-dot break"></span> Break
          </button>
          <button type="button" class="tag-pill btn-custom-tag" title="Add a custom tag">
            + Custom
          </button>
        </div>
        <div class="aw-item-note-row" style="margin-top: 4px;">
          <input 
            type="text" 
            class="item-note-input" 
            placeholder="Optional note for ${this.escapeHtml(item.name)}..." 
            maxlength="160"
            autocomplete="off"
            value="${this.escapeHtml(item.note || '')}"
          />
        </div>
      `;

      // Highlight pre-selected tag if any
      if (item.selectedTag) {
        const activeBtn = row.querySelector(`.tag-pill[data-tag="${item.selectedTag}"]`);
        if (activeBtn) activeBtn.classList.add('active');
      }

      // Attach tag pill clicks
      const tagPills = row.querySelectorAll('.tag-pill:not(.btn-custom-tag)');
      tagPills.forEach((btn) => {
        btn.addEventListener('click', () => {
          const tag = btn.dataset.tag;
          if (item.selectedTag === tag) {
            item.selectedTag = null;
            btn.classList.remove('active');
          } else {
            row.querySelectorAll('.tag-pill').forEach((p) => p.classList.remove('active'));
            btn.classList.add('active');
            item.selectedTag = tag;
            delete item.customTag;
          }
        });
      });

      // Attach custom tag button click
      const btnCustom = row.querySelector('.btn-custom-tag');
      btnCustom.addEventListener('click', () => {
        const customName = prompt('Enter custom tag name (e.g. Meeting, Call, Exercise):');
        if (customName && customName.trim()) {
          const cleanTag = customName.trim();
          item.selectedTag = 'custom';
          item.customTag = cleanTag;
          row.querySelectorAll('.tag-pill').forEach((p) => p.classList.remove('active'));
          btnCustom.textContent = `✓ ${cleanTag}`;
          btnCustom.classList.add('active');
          btnCustom.dataset.custom = 'true';
        }
      });

      // Attach note input
      const noteInput = row.querySelector('.item-note-input');
      noteInput.addEventListener('input', (e) => {
        item.note = e.target.value.trim();
      });

      this.awActivitiesList.appendChild(row);
    });
  }

  addUntrackedActivity() {
    const name = prompt('Activity name (e.g. Phone call, Reading book, Stretching):');
    if (!name || !name.trim()) return;

    const durationStr = prompt('Estimated duration in minutes (e.g. 5, 10, 15):', '5');
    const durationMin = parseInt(durationStr, 10) || 5;

    const newActivity = {
      name: name.trim(),
      title: 'Self-reported untracked activity',
      subtitle: null,
      durationSec: durationMin * 60,
      durationFormatted: `${durationMin}m`,
      type: 'manual',
      selectedTag: null
    };

    this.currentAwActivities.push(newActivity);
    this.renderAwActivitiesList(this.currentAwActivities);
  }

  async submitAwCheckin() {
    if (!this.currentSession) return;

    // Sync input values from the DOM
    const rows = this.awActivitiesList.querySelectorAll('.aw-activity-item');
    rows.forEach((row, idx) => {
      const noteInput = row.querySelector('.item-note-input');
      if (noteInput && this.currentAwActivities[idx]) {
        this.currentAwActivities[idx].note = noteInput.value.trim();
      }
    });

    // Collect tagged items
    const taggedItems = this.currentAwActivities.filter((item) => Boolean(item.selectedTag));

    if (taggedItems.length === 0) {
      alert('Please tap at least one category tag (Work, Not working, Away, Break, or Custom) on an activity before saving.');
      return;
    }

    // Common slot timestamp for all activities in this check-in
    const checkInTime = new Date().toISOString();

    taggedItems.forEach((item) => {
      const entry = {
        state: item.selectedTag,
        at: checkInTime,
        app: item.name,
        durationSec: item.durationSec || 0,
        ...(item.subtitle ? { windowContext: item.subtitle } : {}),
        ...(item.customTag ? { customTag: item.customTag } : {}),
        ...(item.note ? { note: item.note } : {})
      };
      this.currentSession.log.push(entry);
    });

    // Reset snooze counter for next interval
    this.currentSession.snoozeCount = 0;

    // Reschedule next check-in interval
    const intervalMs = this.currentSession.interval * 60 * 1000;
    const nowMs = Date.now();
    this.currentSession.nextCheckInDue = nowMs + intervalMs;
    this.currentSession.syncUpdatedAt = nowMs;
    this.lastSyncedUpdatedAtMs = nowMs;

    // Persist to IndexedDB
    await window.presenceDB.saveActiveSession(this.currentSession);
    if (window.syncClient && window.syncClient.isConfigured()) {
      window.syncClient.pushState(this.buildSyncPayload('working', { updatedAt: nowMs }));
    }

    // Close modal & stop alerts
    this.modalCheckin.classList.remove('active');
    this.stopTitleFlash();
    this.currentAwActivities = [];

    // Refresh UI
    this.updateStatsAndTimeline();
  }

  async handleSnooze() {
    if (!this.currentSession) return;
    const currentSnoozes = this.currentSession.snoozeCount || 0;
    if (currentSnoozes >= this.snoozeLimit) return;

    this.currentSession.snoozeCount = currentSnoozes + 1;
    // Postpone next check-in by 5 minutes
    const snoozeDurationMs = 5 * 60 * 1000;
    const nowMs = Date.now();
    this.currentSession.nextCheckInDue = nowMs + snoozeDurationMs;
    this.currentSession.syncUpdatedAt = nowMs;
    this.lastSyncedUpdatedAtMs = nowMs;

    await window.presenceDB.saveActiveSession(this.currentSession);
    if (window.syncClient && window.syncClient.isConfigured()) {
      window.syncClient.pushState(this.buildSyncPayload('working', { updatedAt: nowMs }));
    }

    this.modalCheckin.classList.remove('active');
    this.stopTitleFlash();
  }

  async recordCheckIn(categoryKey) {
    if (!this.currentSession) return;

    const note = this.checkinNoteInput ? this.checkinNoteInput.value.trim() : '';

    if (this.splitSlotContext) {
      // Second entry sharing the same slot timestamp
      const checkInTime = this.splitSlotContext.timestamp;
      const entry = {
        state: categoryKey,
        at: checkInTime,
        ...(note ? { note } : {})
      };
      this.currentSession.log.push(entry);

      this.dismissSplitToast();

      // Persist to IndexedDB
      await window.presenceDB.saveActiveSession(this.currentSession);

      // Close modal & stop alerts
      this.modalCheckin.classList.remove('active');
      this.stopTitleFlash();
      if (this.checkinNoteInput) this.checkinNoteInput.value = '';

      // Refresh UI
      this.updateStatsAndTimeline();
      return;
    }

    // Normal (first) entry for this slot
    const checkInTime = new Date().toISOString();
    const entry = {
      state: categoryKey,
      at: checkInTime,
      ...(note ? { note } : {})
    };
    this.currentSession.log.push(entry);

    // Reset snooze counter for next interval
    this.currentSession.snoozeCount = 0;

    // Reschedule next check-in interval
    const intervalMs = this.currentSession.interval * 60 * 1000;
    const nowMs = Date.now();
    this.currentSession.nextCheckInDue = nowMs + intervalMs;
    this.currentSession.syncUpdatedAt = nowMs;
    this.lastSyncedUpdatedAtMs = nowMs;

    // Persist to IndexedDB
    await window.presenceDB.saveActiveSession(this.currentSession);
    if (window.syncClient && window.syncClient.isConfigured()) {
      window.syncClient.pushState(this.buildSyncPayload('working', { updatedAt: nowMs }));
    }

    // Close modal & stop alerts
    this.modalCheckin.classList.remove('active');
    this.stopTitleFlash();
    if (this.checkinNoteInput) this.checkinNoteInput.value = '';

    // Show split slot action toast for this slot
    this.showSplitSlotToast(checkInTime, entry);

    // Refresh UI
    this.updateStatsAndTimeline();
  }

  showSplitSlotToast(timestamp, entry) {
    this.splitSlotContext = { timestamp, entry };
    const cat = CATEGORIES[entry.state] || { label: entry.state, hex: '#2ea043' };

    if (this.splitToastDot) {
      this.splitToastDot.style.background = cat.hex;
    }
    if (this.splitToastLabel) {
      const noteSnippet = entry.note ? ` ("${entry.note}")` : '';
      this.splitToastLabel.textContent = `Logged: ${cat.label}${noteSnippet}`;
    }
    if (this.splitSlotToast) {
      this.splitSlotToast.style.display = 'flex';
    }

    if (this.splitToastTimeout) clearTimeout(this.splitToastTimeout);
    this.splitToastTimeout = setTimeout(() => {
      this.dismissSplitToast();
    }, 10000); // 10-second opportunity to add split entry
  }

  openSplitCheckIn() {
    if (!this.splitSlotContext) return;
    if (this.splitToastTimeout) clearTimeout(this.splitToastTimeout);
    if (this.splitSlotToast) this.splitSlotToast.style.display = 'none';

    // Open modal in split mode (Entry 2 of 2)
    this.triggerCheckInPrompt(true);
  }

  dismissSplitToast() {
    if (this.splitToastTimeout) clearTimeout(this.splitToastTimeout);
    this.splitToastTimeout = null;
    this.splitSlotContext = null;
    if (this.splitSlotToast) {
      this.splitSlotToast.style.display = 'none';
    }
  }

  // --- End Day & Summary ---

  async endDaySession(options = {}) {
    if (!this.currentSession) return;

    if (this.timerIntervalId) clearInterval(this.timerIntervalId);
    this.stopTitleFlash();
    if (this.modalCheckin && this.modalCheckin.classList.contains('active')) {
      this.modalCheckin.classList.remove('active');
    }

    const nowMs = (options.endedAtMs && this.parseTimestampMs(options.endedAtMs)) || Date.now();
    if (this.currentSession.onBreak) {
      this.finalizeBreakLogEntry(nowMs);
    }

    const endedAt = new Date(nowMs).toISOString();
    const dayRecord = {
      date: this.currentSession.date,
      interval: this.currentSession.interval,
      startedAt: this.currentSession.startedAt,
      endedAt: endedAt,
      log: this.currentSession.log
    };

    // Save completed session (appending to existing day record if same date)
    const mergedDay = await window.presenceDB.saveDay(dayRecord);

    // Remove active in-progress session
    await window.presenceDB.clearActiveSession();

    // Show summary modal
    this.showSummaryModal(mergedDay || dayRecord);

    this.currentSession = null;
    this.updateBreakModeUI();
    this.lastSyncedUpdatedAtMs = Math.max(Date.now(), nowMs);

    if (!options.skipSyncPush && window.syncClient && window.syncClient.isConfigured()) {
      window.syncClient.pushState(this.buildSyncPayload('idle', { updatedAt: nowMs }));
    }
  }

  showSummaryModal(dayRecord) {
    const sessionCount = Array.isArray(dayRecord.sessions) ? dayRecord.sessions.length : 1;
    const sessionBadge = sessionCount > 1 ? ` | ${sessionCount} sessions` : '';
    this.modalSummarySubtitle.textContent = `Date: ${dayRecord.date}${sessionBadge} | ${dayRecord.log.length} check-ins`;

    // Render summary timeline
    this.renderTimelineBar(this.summaryTimelineBar, dayRecord.log, dayRecord.startedAt, dayRecord.endedAt, dayRecord.interval || 30);

    // Calculate category breakdown
    const stats = this.calculateBreakdown(dayRecord);
    this.summaryTableBody.innerHTML = '';

    Object.keys(CATEGORIES).forEach((key) => {
      const cat = CATEGORIES[key];
      const count = stats.counts[key] || 0;
      const mins = Math.round(stats.minutes[key] || 0);
      const pct = stats.percentages[key] || 0;
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td class="col-state">
          <span class="legend-dot ${key}"></span>
          <span>${cat.label}</span>
        </td>
        <td class="col-time">${count} ${count === 1 ? 'entry' : 'entries'} (${mins}m)</td>
        <td class="col-pct">${pct}%</td>
      `;
      this.summaryTableBody.appendChild(tr);
    });

    // Attach dayRecord to CSV button
    this.btnSummaryExportCsv.onclick = () => {
      this.exportDayCsv(dayRecord);
    };

    this.modalSummary.classList.add('active');
  }

  closeSummaryModal() {
    this.modalSummary.classList.remove('active');
    this.showScreen('setup');
    this.renderHistoryList();
    if (this.panelAnalytics && this.panelAnalytics.style.display !== 'none') {
      this.renderAnalyticsPanel();
    }
  }

  // --- Stats & Breakdown Calculations ---

  computeTimedSlots(log, startedAt = null, intervalMin = 30) {
    const slots = [];
    (log || []).forEach((entry) => {
      const lastSlot = slots[slots.length - 1];
      if (lastSlot && lastSlot.at === entry.at) {
        lastSlot.entries.push(entry);
      } else {
        slots.push({ at: entry.at, entries: [entry] });
      }
    });

    let prevAtMs = startedAt ? new Date(startedAt).getTime() : null;

    return slots.map((slot) => {
      const slotAtMs = new Date(slot.at).getTime();
      const wallElapsedSec = (prevAtMs !== null && !Number.isNaN(prevAtMs) && !Number.isNaN(slotAtMs))
        ? Math.max(0, (slotAtMs - prevAtMs) / 1000)
        : 0;
      if (!Number.isNaN(slotAtMs)) {
        prevAtMs = slotAtMs;
      }

      const explicitSecSum = slot.entries.reduce((sum, e) => sum + (e.durationSec > 0 ? e.durationSec : 0), 0);
      const fallbackSlotSec = (wallElapsedSec >= 5 && wallElapsedSec <= intervalMin * 60 * 2)
        ? wallElapsedSec
        : (intervalMin * 60);
      const missingCount = slot.entries.filter((e) => !(e.durationSec > 0)).length;

      let timedEntries;
      if (explicitSecSum > 0 && missingCount === 0) {
        timedEntries = slot.entries.map((e) => ({ entry: e, sec: e.durationSec }));
      } else if (explicitSecSum > 0 && missingCount > 0) {
        const remaining = Math.max(60, fallbackSlotSec - explicitSecSum);
        const perMissing = remaining / missingCount;
        timedEntries = slot.entries.map((e) => ({
          entry: e,
          sec: e.durationSec > 0 ? e.durationSec : perMissing
        }));
      } else {
        const perEntry = fallbackSlotSec / slot.entries.length;
        timedEntries = slot.entries.map((e) => ({ entry: e, sec: perEntry }));
      }

      const totalSec = timedEntries.reduce((sum, item) => sum + item.sec, 0);
      return {
        at: slot.at,
        entries: slot.entries,
        timedEntries,
        totalSec
      };
    });
  }

  calculateBreakdown(dayRecord) {
    const counts = { working: 0, not_working: 0, away: 0, break: 0 };
    const seconds = { working: 0, not_working: 0, away: 0, break: 0 };
    const minutes = { working: 0, not_working: 0, away: 0, break: 0 };
    let customCount = 0;
    let customSeconds = 0;
    const total = dayRecord.log.length;
    const intervalMin = dayRecord.interval || 30;

    const timedSlots = this.computeTimedSlots(dayRecord.log, dayRecord.startedAt, intervalMin);

    timedSlots.forEach((slot) => {
      slot.timedEntries.forEach(({ entry, sec }) => {
        if (counts[entry.state] !== undefined) {
          counts[entry.state]++;
          seconds[entry.state] += sec;
          minutes[entry.state] += (sec / 60);
        } else {
          customCount++;
          customSeconds += sec;
        }
      });
    });

    const totalSec = Object.values(seconds).reduce((a, b) => a + b, 0) + customSeconds;
    const percentages = {};
    Object.keys(counts).forEach((key) => {
      percentages[key] = totalSec > 0 ? Math.round((seconds[key] / totalSec) * 100) : 0;
    });

    return { counts, minutes, percentages, total, workingPct: percentages.working || 0, customCount };
  }

  updateStatsAndTimeline() {
    if (!this.currentSession) return;

    const count = this.currentSession.log.length;
    this.statCheckins.textContent = count;
    this.timelineIntervalsCount.textContent = `${count} logged`;

    if (count > 0) {
      const stats = this.calculateBreakdown(this.currentSession);
      this.statWorkingPct.textContent = `${stats.workingPct}%`;
    } else {
      this.statWorkingPct.textContent = '--%';
    }

    this.renderTimelineBar(
      this.activeTimelineBar,
      this.currentSession.log,
      this.currentSession.startedAt,
      null,
      this.currentSession.interval || 30
    );
  }

  // --- Timeline Rendering ---

  renderTimelineBar(containerElement, log, startedAt, endedAt = null, intervalMin = 30) {
    containerElement.innerHTML = '';

    if (!log || log.length === 0) {
      containerElement.innerHTML = '<div class="timeline-empty">No check-ins logged yet</div>';
      return;
    }

    const timedSlots = this.computeTimedSlots(log, startedAt, intervalMin);
    const grandTotalSec = timedSlots.reduce((sum, s) => sum + s.totalSec, 0);

    timedSlots.forEach((slot, idx) => {
      const seg = document.createElement('div');
      seg.className = 'timeline-segment';
      const slotWidthPct = grandTotalSec > 0 ? (slot.totalSec / grandTotalSec) * 100 : (100 / timedSlots.length);
      seg.style.width = `${slotWidthPct}%`;

      const timeStr = new Date(slot.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

      if (slot.entries.length === 1) {
        const entry = slot.entries[0];
        const catInfo = CATEGORIES[entry.state];
        if (catInfo) {
          seg.dataset.state = entry.state;
        } else {
          seg.dataset.state = 'custom';
        }
        const catLabel = catInfo ? catInfo.label : (entry.customTag || entry.state);
        const appSnippet = entry.app ? ` [${entry.app}]` : '';
        const mins = Math.max(1, Math.round(slot.totalSec / 60));
        const durSnippet = entry.durationSec
          ? (entry.durationSec < 60 ? ` (${entry.durationSec}s)` : ` (${Math.round(entry.durationSec / 60)}m)`)
          : ` (~${mins}m)`;
        const ctxSnippet = entry.windowContext ? ` [Context: ${entry.windowContext}]` : '';
        const noteStr = entry.note ? ` ("${entry.note}")` : '';
        seg.title = `#${idx + 1} at ${timeStr}: ${catLabel}${appSnippet}${durSnippet}${ctxSnippet}${noteStr}`;
      } else {
        // Multi-entry / split slot
        seg.classList.add('is-split');

        const titleLines = [`#${idx + 1} at ${timeStr} (${slot.entries.length} activities):`];

        slot.timedEntries.forEach(({ entry, sec }, entryIdx) => {
          const catInfo = CATEGORIES[entry.state];
          const catLabel = catInfo ? catInfo.label : (entry.customTag || entry.state);
          const appSnippet = entry.app ? ` [${entry.app}]` : '';
          const durSnippet = entry.durationSec
            ? (entry.durationSec < 60 ? ` (${entry.durationSec}s)` : ` (${Math.round(entry.durationSec / 60)}m)`)
            : '';
          const ctxSnippet = entry.windowContext ? ` [Context: ${entry.windowContext}]` : '';
          const noteStr = entry.note ? ` ("${entry.note}")` : '';
          titleLines.push(`[${entryIdx + 1}] ${catLabel}${appSnippet}${durSnippet}${ctxSnippet}${noteStr}`);

          const slice = document.createElement('div');
          slice.className = 'sub-slice';
          if (catInfo) {
            slice.dataset.state = entry.state;
          } else {
            slice.dataset.state = 'custom';
          }

          const pct = slot.totalSec > 0 ? (sec / slot.totalSec) * 100 : (100 / slot.entries.length);
          slice.style.width = `${pct}%`;

          seg.appendChild(slice);
        });

        seg.title = titleLines.join('\n');
      }

      containerElement.appendChild(seg);
    });
  }

    // --- Weekly Analytics & Wrapped (Setup Screen Only) ---

  switchSetupTab(tabName) {
    const isAnalytics = tabName === 'analytics';
    if (this.tabHistory && this.tabAnalytics) {
      this.tabHistory.classList.toggle('active', !isAnalytics);
      this.tabHistory.setAttribute('aria-selected', isAnalytics ? 'false' : 'true');
      this.tabAnalytics.classList.toggle('active', isAnalytics);
      this.tabAnalytics.setAttribute('aria-selected', isAnalytics ? 'true' : 'false');
    }
    if (this.panelHistory && this.panelAnalytics) {
      this.panelHistory.style.display = isAnalytics ? 'none' : 'block';
      this.panelAnalytics.style.display = isAnalytics ? 'block' : 'none';
    }
    if (isAnalytics) {
      this.renderAnalyticsPanel();
    }
  }

  formatHoursMins(totalMinutes) {
    const mins = Math.round(totalMinutes);
    if (mins < 60) return `${mins}m`;
    const h = Math.floor(mins / 60);
    const rem = mins % 60;
    return `${h}h ${rem.toString().padStart(2, '0')}m`;
  }

  formatHourLabel(hour24) {
    const h = ((hour24 % 24) + 24) % 24;
    const period = h >= 12 ? 'PM' : 'AM';
    const h12 = h % 12 === 0 ? 12 : h % 12;
    const nextH = (h + 1) % 24;
    const nextPeriod = nextH >= 12 ? 'PM' : 'AM';
    const next12 = nextH % 12 === 0 ? 12 : nextH % 12;
    return `${h12}${period}–${next12}${nextPeriod}`;
  }

  async computeWeeklyAnalytics() {
    const allDays = await window.presenceDB.getAllDays();
    const activeSession = await window.presenceDB.getActiveSession();

    const today = new Date();
    const weekDates = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      weekDates.push(d.toISOString().slice(0, 10));
    }

    const dayMap = new Map();
    allDays.forEach((d) => {
      if (d && d.date) dayMap.set(d.date, d);
    });

    // Include in-progress session in read-only analytics if it has logged entries
    if (activeSession && activeSession.date && Array.isArray(activeSession.log) && activeSession.log.length > 0) {
      const existing = dayMap.get(activeSession.date);
      if (existing) {
        dayMap.set(activeSession.date, {
          ...existing,
          log: [...(existing.log || []), ...activeSession.log]
        });
      } else {
        dayMap.set(activeSession.date, activeSession);
      }
    }

    const dailyRows = [];
    const totals = { workingMin: 0, notWorkingMin: 0, awayMin: 0, breakMin: 0, totalMin: 0, rescuedMin: 0 };
    const hourWorkingSec = new Array(24).fill(0);
    const appTotals = new Map();
    let bestDay = null;

    weekDates.forEach((dateStr) => {
      const rec = dayMap.get(dateStr);
      if (!rec || !rec.log || rec.log.length === 0) return;

      const timedSlots = this.computeTimedSlots(rec.log, rec.startedAt, rec.interval || 30);
      let dayWorkSec = 0;
      let dayOtherSec = 0;

      timedSlots.forEach((slot) => {
        const slotHour = new Date(slot.at).getHours();
        slot.timedEntries.forEach(({ entry, sec }) => {
          const mins = sec / 60;
          if (entry.state === 'working') {
            dayWorkSec += sec;
            totals.workingMin += mins;
            if (!Number.isNaN(slotHour)) hourWorkingSec[slotHour] += sec;
            if (entry.app === 'Away from computer' && entry.windowContext) {
              totals.rescuedMin += mins;
            }
          } else {
            dayOtherSec += sec;
            if (entry.state === 'not_working') totals.notWorkingMin += mins;
            else if (entry.state === 'away') totals.awayMin += mins;
            else if (entry.state === 'break') totals.breakMin += mins;
          }

          if (entry.app) {
            const key = `${entry.state}::${entry.app}`;
            if (!appTotals.has(key)) {
              appTotals.set(key, { name: entry.app, state: entry.state, customTag: entry.customTag, sec: 0 });
            }
            appTotals.get(key).sec += sec;
          }
        });
      });

      const dayTotalSec = dayWorkSec + dayOtherSec;
      const workingPct = dayTotalSec > 0 ? Math.round((dayWorkSec / dayTotalSec) * 100) : 0;
      totals.totalMin += dayTotalSec / 60;

      const row = {
        date: dateStr,
        record: rec,
        workMin: dayWorkSec / 60,
        otherMin: dayOtherSec / 60,
        workingPct
      };
      dailyRows.push(row);

      if (!bestDay || row.workMin > bestDay.workMin) {
        bestDay = row;
      }
    });

    const weeklyWorkingPct = totals.totalMin > 0
      ? Math.round((totals.workingMin / totals.totalMin) * 100)
      : 0;

    let peakHour = null;
    let maxHourSec = 0;
    hourWorkingSec.forEach((sec, h) => {
      if (sec > maxHourSec) {
        maxHourSec = sec;
        peakHour = h;
      }
    });

    const allApps = Array.from(appTotals.values()).sort((a, b) => b.sec - a.sec);
    const topWorkApps = allApps.filter((a) => a.state === 'working').slice(0, 3);
    const topDistractions = allApps.filter((a) => a.state === 'not_working' || a.state === 'away').slice(0, 3);

    return {
      startDate: weekDates[0],
      endDate: weekDates[weekDates.length - 1],
      dailyRows,
      totals,
      weeklyWorkingPct,
      peakHour,
      bestDay,
      topApps: allApps.slice(0, 8),
      topWorkApps,
      topDistractions
    };
  }

  async renderAnalyticsPanel() {
    const data = await this.computeWeeklyAnalytics();
    this.cachedWeeklyData = data;

    if (this.analyticsRangeLabel) {
      this.analyticsRangeLabel.textContent = `${data.startDate} to ${data.endDate}`;
    }
    if (this.weeklyFocusTime) {
      this.weeklyFocusTime.textContent = this.formatHoursMins(data.totals.workingMin);
    }
    if (this.weeklyWorkingPct) {
      this.weeklyWorkingPct.textContent = data.dailyRows.length > 0 ? `${data.weeklyWorkingPct}%` : '--%';
    }
    if (this.weeklyDaysCount) {
      this.weeklyDaysCount.textContent = `${data.dailyRows.length}/7`;
    }
    if (this.weeklyPeakHour) {
      this.weeklyPeakHour.textContent = data.peakHour !== null ? this.formatHourLabel(data.peakHour) : '--';
    }

    if (this.weeklyDaysTableBody) {
      this.weeklyDaysTableBody.innerHTML = '';
      if (data.dailyRows.length === 0) {
        this.weeklyDaysTableBody.innerHTML = `
          <tr>
            <td colspan="5" style="text-align: center; color: var(--text-muted); padding: 18px;">
              No sessions logged in the last 7 days yet.
            </td>
          </tr>
        `;
      } else {
        data.dailyRows.slice().reverse().forEach((row) => {
          const dateObj = new Date(row.date + 'T00:00:00');
          const label = dateObj.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
          const tr = document.createElement('tr');
          tr.innerHTML = `
            <td class="analytics-day-cell">${this.escapeHtml(label)}</td>
            <td class="analytics-num-cell">${this.formatHoursMins(row.workMin)}</td>
            <td class="analytics-num-cell">${this.formatHoursMins(row.otherMin)}</td>
            <td class="analytics-num-cell">${row.workingPct}%</td>
            <td><div class="analytics-mini-bar"></div></td>
          `;
          this.weeklyDaysTableBody.appendChild(tr);
          const barEl = tr.querySelector('.analytics-mini-bar');
          this.renderTimelineBar(barEl, row.record.log, row.record.startedAt, row.record.endedAt, row.record.interval || 30);
        });
      }
    }

    if (this.weeklyTopAppsBody) {
      this.weeklyTopAppsBody.innerHTML = '';
      if (data.topApps.length === 0) {
        this.weeklyTopAppsBody.innerHTML = `
          <tr>
            <td colspan="3" style="text-align: center; color: var(--text-muted); padding: 18px;">
              Tag activities during check-ins to see your top tabs and apps here.
            </td>
          </tr>
        `;
      } else {
        data.topApps.forEach((app) => {
          const cat = CATEGORIES[app.state] || { label: app.customTag || app.state };
          const tr = document.createElement('tr');
          tr.innerHTML = `
            <td><div class="analytics-app-name" title="${this.escapeHtml(app.name)}">${this.escapeHtml(app.name)}</div></td>
            <td>
              <span class="legend-item" style="font-size: 0.8rem;">
                <span class="legend-dot ${CATEGORIES[app.state] ? app.state : ''}"></span>
                ${this.escapeHtml(cat.label)}
              </span>
            </td>
            <td class="analytics-num-cell" style="text-align: right;">${this.formatHoursMins(app.sec / 60)}</td>
          `;
          this.weeklyTopAppsBody.appendChild(tr);
        });
      }
    }
  }

  async openWeeklyWrapped() {
    const data = await this.computeWeeklyAnalytics();
    this.wrappedData = data;
    this.wrappedSlideIndex = 0;
    this.wrappedSlides = this.buildWrappedSlides(data);
    this.renderWrappedSlide();
    if (this.modalWrapped) {
      this.modalWrapped.classList.add('active');
    }
  }

  buildWrappedSlides(data) {
    if (!data || data.dailyRows.length === 0) {
      return [
        {
          kicker: 'WEEKLY WRAPPED',
          html: `
            <div class="wrapped-title">Your week is a blank canvas.</div>
            <div class="wrapped-sub">Complete a tracking session and tag a few check-ins to unlock your Weekly Wrapped story.</div>
          `
        }
      ];
    }

    const bestDayLabel = data.bestDay
      ? new Date(data.bestDay.date + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })
      : '--';

    const topWorkRows = data.topWorkApps.length > 0
      ? data.topWorkApps.map((a, idx) => `
          <div class="wrapped-list-row">
            <span class="wrapped-list-title">#${idx + 1} ${this.escapeHtml(a.name)}</span>
            <span class="wrapped-list-val">${this.formatHoursMins(a.sec / 60)}</span>
          </div>
        `).join('')
      : `<div class="wrapped-sub">No ActivityWatch-tagged work items logged yet this week.</div>`;

    const distractionRows = data.topDistractions.length > 0
      ? data.topDistractions.map((a) => `
          <div class="wrapped-list-row">
            <span class="wrapped-list-title">${this.escapeHtml(a.name)}</span>
            <span class="wrapped-list-val">${this.formatHoursMins(a.sec / 60)}</span>
          </div>
        `).join('')
      : `<div class="wrapped-sub">Zero distractions logged in the last 7 days.</div>`;

    return [
      {
        kicker: '01 • YOUR WEEK IN FOCUS',
        html: `
          <div class="wrapped-title">You logged ${this.formatHoursMins(data.totals.workingMin)} of focused work.</div>
          <div class="wrapped-hero-number">${data.weeklyWorkingPct}%</div>
          <div class="wrapped-sub">working across ${data.dailyRows.length} active ${data.dailyRows.length === 1 ? 'day' : 'days'} (${this.formatHoursMins(data.totals.totalMin)} total tracked).</div>
        `
      },
      {
        kicker: '02 • TOP STUDY & WORK WINS',
        html: `
          <div class="wrapped-title">Where your best focus went</div>
          <div class="wrapped-list">${topWorkRows}</div>
        `
      },
      {
        kicker: '03 • PEAK FOCUS RHYTHM',
        html: `
          <div class="wrapped-title">Your strongest window</div>
          <div class="wrapped-hero-number">${data.peakHour !== null ? this.formatHourLabel(data.peakHour) : '--'}</div>
          <div class="wrapped-sub">Best day: <strong>${this.escapeHtml(bestDayLabel)}</strong> (${data.bestDay ? this.formatHoursMins(data.bestDay.workMin) : '0m'} focused, ${data.bestDay ? data.bestDay.workingPct : 0}%).</div>
        `
      },
      {
        kicker: '04 • DISTRACTION & WATCH AUDIT',
        html: `
          <div class="wrapped-title">Time outside work</div>
          <div class="wrapped-list">${distractionRows}</div>
          ${data.totals.rescuedMin >= 1 ? `<div class="wrapped-sub">Plus <strong>${this.formatHoursMins(data.totals.rescuedMin)}</strong> of hands-off video watching rescued as Work.</div>` : ''}
        `
      },
      {
        kicker: '05 • WEEK RECAP',
        html: `
          <div class="wrapped-title">Ready for next week</div>
          <div class="wrapped-recap-grid">
            <div class="stat-box">
              <div class="stat-value">${this.formatHoursMins(data.totals.workingMin)}</div>
              <div class="stat-label">Focused</div>
            </div>
            <div class="stat-box">
              <div class="stat-value">${data.weeklyWorkingPct}%</div>
              <div class="stat-label">Working %</div>
            </div>
            <div class="stat-box">
              <div class="stat-value">${data.peakHour !== null ? this.formatHourLabel(data.peakHour) : '--'}</div>
              <div class="stat-label">Peak Hour</div>
            </div>
            <div class="stat-box">
              <div class="stat-value">${data.dailyRows.length}/7</div>
              <div class="stat-label">Active Days</div>
            </div>
          </div>
        `
      }
    ];
  }

  renderWrappedSlide() {
    if (!this.wrappedSlides || this.wrappedSlides.length === 0) return;
    const total = this.wrappedSlides.length;
    const slide = this.wrappedSlides[this.wrappedSlideIndex];

    if (this.wrappedProgressBar) {
      this.wrappedProgressBar.style.gridTemplateColumns = `repeat(${total}, 1fr)`;
      this.wrappedProgressBar.innerHTML = this.wrappedSlides.map((_, idx) => {
        const cls = idx < this.wrappedSlideIndex ? 'done' : (idx === this.wrappedSlideIndex ? 'active' : '');
        return `<div class="wrapped-progress-seg ${cls}"></div>`;
      }).join('');
    }
    if (this.wrappedKicker) this.wrappedKicker.textContent = slide.kicker;
    if (this.wrappedStage) this.wrappedStage.innerHTML = slide.html;
    if (this.wrappedStepLabel) this.wrappedStepLabel.textContent = `${this.wrappedSlideIndex + 1} / ${total}`;
    if (this.btnWrappedPrev) this.btnWrappedPrev.disabled = this.wrappedSlideIndex === 0;
    if (this.btnWrappedNext) {
      this.btnWrappedNext.textContent = this.wrappedSlideIndex === total - 1 ? 'Done' : 'Next';
    }
  }

  closeWrappedModal() {
    if (this.modalWrapped) this.modalWrapped.classList.remove('active');
  }

  // --- History List (Setup Screen) ---

  async renderHistoryList() {
    const days = await window.presenceDB.getAllDays();
    this.historyContainer.innerHTML = '';

    if (!days || days.length === 0) {
      this.historyContainer.innerHTML = `
        <div class="history-empty">
          No past sessions yet. Start a session above to begin logging presence.
        </div>
      `;
      return;
    }

    days.forEach((day) => {
      const stats = this.calculateBreakdown(day);
      const item = document.createElement('div');
      item.className = 'history-item';

      const dateObj = new Date(day.date + 'T00:00:00');
      const formattedDate = dateObj.toLocaleDateString(undefined, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric'
      });

      item.innerHTML = `
        <div class="history-item-top">
          <div class="history-date">${formattedDate}</div>
          <div class="history-meta">
            <span>${day.log.length} check-ins</span>
            <span class="history-working-badge">${stats.workingPct}% working</span>
            <button class="icon-btn btn-sm btn-export-history" data-date="${day.date}" title="Export CSV for this day">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path>
                <polyline points="7 10 12 15 17 10"></polyline>
                <line x1="12" y1="15" x2="12" y2="3"></line>
              </svg>
              CSV
            </button>
          </div>
        </div>
        <div class="history-mini-bar" id="history-bar-${day.date}"></div>
      `;

      this.historyContainer.appendChild(item);

      // Render mini timeline bar
      const barEl = item.querySelector(`#history-bar-${day.date}`);
      this.renderTimelineBar(barEl, day.log, day.startedAt, day.endedAt, day.interval || 30);

      // Attach CSV click
      const exportBtn = item.querySelector('.btn-export-history');
      exportBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.exportDayCsv(day);
      });
    });
  }

  // --- Full JSON Backup Export / Import ---
  setBackupStatus(msg, isError = false) {
    if (!this.backupStatusMsg) return;
    this.backupStatusMsg.textContent = msg;
    this.backupStatusMsg.style.color = isError ? 'var(--danger, #f87171)' : 'var(--accent, #4ade80)';
  }

  async exportBackupJson() {
    try {
      const data = await window.presenceDB.exportAllData();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const dateStr = new Date().toISOString().slice(0, 10);
      a.download = `desk-presence-backup-${dateStr}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      this.setBackupStatus(`Exported ${data.days.length} day(s) of history.`);
    } catch (err) {
      this.setBackupStatus(`Export failed: ${err.message}`, true);
    }
  }

  async importBackupFile(file) {
    if (!file) return;
    try {
      const text = await file.text();
      const backup = JSON.parse(text);
      const result = await window.presenceDB.importBackupData(backup);
      await this.loadSettings();
      await this.renderHistoryList();
      if (this.panelAnalytics && this.panelAnalytics.style.display !== 'none') {
        await this.renderAnalyticsPanel();
      }
      this.setBackupStatus(
        `Imported ${result.daysCount} day(s) (${result.entriesAdded} check-in(s) merged).`
      );
    } catch (err) {
      this.setBackupStatus(`Import failed: ${err.message}`, true);
    } finally {
      if (this.inputImportBackup) {
        this.inputImportBackup.value = '';
      }
    }
  }

  // --- CSV Export (Phase 5 with App Activities & Durations) ---

  exportDayCsv(dayRecord) {
    if (!dayRecord || !dayRecord.log || dayRecord.log.length === 0) {
      alert('No check-ins available to export for this day.');
      return;
    }

    const headers = [
      'Slot_Index',
      'Timestamp_Local',
      'Timestamp_ISO',
      'State_Key',
      'Category_Label',
      'Elapsed_Minutes_From_Start',
      'App_Activity',
      'Duration_Minutes',
      'Note'
    ];
    const startTimeMs = new Date(dayRecord.startedAt).getTime();

    let slotCounter = 0;
    let prevTimestamp = null;
    let itemInSlotCounter = 1;

    const rows = dayRecord.log.map((entry) => {
      const entryTimeMs = new Date(entry.at).getTime();
      const elapsedMin = Math.max(0, Math.round((entryTimeMs - startTimeMs) / 60000));
      const cat = CATEGORIES[entry.state] || { label: entry.customTag || entry.state };
      const localTimeStr = new Date(entry.at).toLocaleString();

      let slotLabel;
      if (entry.at !== prevTimestamp) {
        slotCounter++;
        prevTimestamp = entry.at;
        itemInSlotCounter = 1;
        slotLabel = `${slotCounter}`;
      } else {
        itemInSlotCounter++;
        slotLabel = `${slotCounter} (item ${itemInSlotCounter})`;
      }

      const appName = (entry.app || '').replace(/"/g, '""');
      const durMin = entry.durationSec ? (entry.durationSec / 60).toFixed(1) : '';
      const escapedNote = (entry.note || '').replace(/"/g, '""');

      return [
        slotLabel,
        `"${localTimeStr}"`,
        `"${entry.at}"`,
        `"${entry.state}"`,
        `"${cat.label}"`,
        elapsedMin,
        `"${appName}"`,
        durMin,
        `"${escapedNote}"`
      ].join(',');
    });

    const csvContent = [headers.join(','), ...rows].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);

    const a = document.createElement('a');
    a.href = url;
    a.download = `desk-presence-${dayRecord.date}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  // --- Helpers ---

  escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  formatDuration(ms) {
    const totalSecs = Math.floor(ms / 1000);
    const hours = Math.floor(totalSecs / 3600);
    const mins = Math.floor((totalSecs % 3600) / 60);
    const secs = totalSecs % 60;
    return `${hours.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }

  // --- Event Bindings ---

  bindEvents() {
    // Interval selection on setup screen
    this.setupIntervalSelector.addEventListener('click', (e) => {
      const btn = e.target.closest('.interval-btn');
      if (!btn) return;
      this.setupIntervalSelector.querySelectorAll('.interval-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      this.selectedIntervalMinutes = parseInt(btn.dataset.minutes, 10);
    });

    // Start session
    this.btnStartSession.addEventListener('click', () => {
      this.startNewSession();
    });

    // Manual checkin
    this.btnManualCheckin.addEventListener('click', () => {
      this.triggerCheckInPrompt();
    });

    // Break mode toggle & AW safety-net banner
    if (this.btnToggleBreak) {
      this.btnToggleBreak.addEventListener('click', () => {
        this.toggleBreakMode();
      });
    }
    if (this.btnAwEndBreak) {
      this.btnAwEndBreak.addEventListener('click', () => {
        this.endBreakMode();
      });
    }
    if (this.btnAwDismissBreak) {
      this.btnAwDismissBreak.addEventListener('click', () => {
        if (this.currentSession) {
          this.breakAwDismissedForStartedAt = this.currentSession.breakStartedAt || null;
        }
        if (this.awBreakBanner) {
          this.awBreakBanner.style.display = 'none';
        }
      });
    }

    // End session
    this.btnEndDay.addEventListener('click', () => {
      if (confirm('Are you sure you want to end this tracking session?')) {
        this.endDaySession();
      }
    });

    // Setup tabs (History vs Weekly Analytics)
    if (this.tabHistory) {
      this.tabHistory.addEventListener('click', () => this.switchSetupTab('history'));
    }
    if (this.tabAnalytics) {
      this.tabAnalytics.addEventListener('click', () => this.switchSetupTab('analytics'));
    }
    if (this.btnOpenWrapped) {
      this.btnOpenWrapped.addEventListener('click', () => this.openWeeklyWrapped());
    }
    if (this.btnWrappedPrev) {
      this.btnWrappedPrev.addEventListener('click', () => {
        if (this.wrappedSlideIndex > 0) {
          this.wrappedSlideIndex--;
          this.renderWrappedSlide();
        }
      });
    }
    if (this.btnWrappedNext) {
      this.btnWrappedNext.addEventListener('click', () => {
        if (this.wrappedSlides && this.wrappedSlideIndex < this.wrappedSlides.length - 1) {
          this.wrappedSlideIndex++;
          this.renderWrappedSlide();
        } else {
          this.closeWrappedModal();
        }
      });
    }
    if (this.btnWrappedClose) {
      this.btnWrappedClose.addEventListener('click', () => this.closeWrappedModal());
    }

    // Check-in category selection (Mouse / Touch)
    this.categoryButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const cat = btn.dataset.category;
        this.recordCheckIn(cat);
      });
    });

    // Split Slot Toast actions
    if (this.btnAddSplit) {
      this.btnAddSplit.addEventListener('click', () => {
        this.openSplitCheckIn();
      });
    }

    if (this.btnDismissSplit) {
      this.btnDismissSplit.addEventListener('click', () => {
        this.dismissSplitToast();
      });
    }

    // ActivityWatch View Switching & Actions (Phase 5)
    if (this.btnSwitchToManual) {
      this.btnSwitchToManual.addEventListener('click', () => {
        this.isAwViewActive = false;
        this.awCheckinView.style.display = 'none';
        this.manualCheckinView.style.display = 'block';
        this.btnSubmitAwCheckin.style.display = 'none';
        if (this.manualSwitchBackContainer) this.manualSwitchBackContainer.style.display = 'block';
        if (this.keyboardShortcutHint) {
          this.keyboardShortcutHint.textContent = 'Press 1 - 4 on keyboard';
        }
      });
    }

    if (this.btnSwitchToAw) {
      this.btnSwitchToAw.addEventListener('click', () => {
        this.isAwViewActive = true;
        this.manualCheckinView.style.display = 'none';
        this.awCheckinView.style.display = 'block';
        this.btnSubmitAwCheckin.style.display = 'inline-flex';
        if (this.manualSwitchBackContainer) this.manualSwitchBackContainer.style.display = 'none';
        if (this.keyboardShortcutHint) {
          this.keyboardShortcutHint.textContent = 'Tag activities above, then Save';
        }
      });
    }

    if (this.btnAddManualActivity) {
      this.btnAddManualActivity.addEventListener('click', () => {
        this.addUntrackedActivity();
      });
    }

    if (this.btnSubmitAwCheckin) {
      this.btnSubmitAwCheckin.addEventListener('click', () => {
        this.submitAwCheckin();
      });
    }

    // Keyboard shortcuts (1, 2, 3, 4, Enter, S)
    window.addEventListener('keydown', (e) => {
      if (!this.modalCheckin.classList.contains('active')) return;

      // Do not intercept keystrokes when typing into any input field
      const activeEl = document.activeElement;
      if (activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA')) {
        if (e.key === 'Escape') {
          activeEl.blur();
        }
        return;
      }

      // In AW view: Enter submits check-in
      if (this.isAwViewActive && e.key === 'Enter') {
        this.submitAwCheckin();
        return;
      }

      // In manual view: 1, 2, 3, 4 shortcuts
      if (!this.isAwViewActive) {
        if (e.key === '1') this.recordCheckIn('working');
        else if (e.key === '2') this.recordCheckIn('not_working');
        else if (e.key === '3') this.recordCheckIn('away');
        else if (e.key === '4') this.recordCheckIn('break');
      }

      if (e.key === 's' || e.key === 'S') {
        if (!this.btnSnooze.disabled) this.handleSnooze();
      }
    });

    // Snooze button
    this.btnSnooze.addEventListener('click', () => {
      this.handleSnooze();
    });

    // Close summary modal
    this.btnSummaryClose.addEventListener('click', () => {
      this.closeSummaryModal();
    });

    // Settings Modal Open/Close/Test
    this.btnSettings.addEventListener('click', () => {
      this.modalSettings.classList.add('active');
    });

    this.btnSaveSettings.addEventListener('click', () => {
      this.saveSettings();
    });

    if (this.btnTestSync) {
      this.btnTestSync.addEventListener('click', () => {
        this.testSyncConnection();
      });
    }

    if (this.btnRemoteToggleBreak) {
      this.btnRemoteToggleBreak.addEventListener('click', () => {
        this.handleRemoteToggleBreak();
      });
    }

    if (this.btnExportBackup) {
      this.btnExportBackup.addEventListener('click', () => {
        this.exportBackupJson();
      });
    }

    if (this.btnImportBackup && this.inputImportBackup) {
      this.btnImportBackup.addEventListener('click', () => {
        this.inputImportBackup.click();
      });
      this.inputImportBackup.addEventListener('change', (e) => {
        const file = e.target.files && e.target.files[0];
        this.importBackupFile(file);
      });
    }

    this.btnTestSound.addEventListener('click', () => {
      this.playChime();
    });

    // Notification permission request
    this.btnRequestNotif.addEventListener('click', () => {
      this.requestNotificationPermission();
    });

    // Header AW connection status box (manual refresh + focus/visibility refresh)
    if (this.headerAwStatus) {
      this.headerAwStatus.addEventListener('click', () => {
        if (this.headerAwText) this.headerAwText.textContent = 'Checking AW...';
        this.refreshHeaderAwStatus();
      });
      this.headerAwStatus.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          if (this.headerAwText) this.headerAwText.textContent = 'Checking AW...';
          this.refreshHeaderAwStatus();
        }
      });
    }

    window.addEventListener('focus', () => this.refreshHeaderAwStatus());
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) this.refreshHeaderAwStatus();
    });

    // Theme toggle switch (header + active screen + settings modal)
    [this.btnThemeToggle, this.btnActiveThemeToggle].forEach((toggleBtn) => {
      if (!toggleBtn) return;
      toggleBtn.addEventListener('click', () => {
        const nextTheme = this.currentTheme === 'flip' ? 'default' : 'flip';
        this.applyTheme(nextTheme, true);
      });
    });

    if (this.settingThemeSelector) {
      this.settingThemeSelector.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-theme-choice]');
        if (!btn) return;
        this.applyTheme(btn.dataset.themeChoice, true);
      });
    }

    // Close modals on clicking outside card
    [this.modalSummary, this.modalSettings, this.modalWrapped].forEach((modal) => {
      if (!modal) return;
      modal.addEventListener('click', (e) => {
        if (e.target === modal) {
          modal.classList.remove('active');
        }
      });
    });

    // Weekly Wrapped keyboard navigation
    window.addEventListener('keydown', (e) => {
      if (!this.modalWrapped || !this.modalWrapped.classList.contains('active')) return;
      if (e.key === 'Escape') this.closeWrappedModal();
      else if (e.key === 'ArrowRight' && this.btnWrappedNext) this.btnWrappedNext.click();
      else if (e.key === 'ArrowLeft' && this.btnWrappedPrev) this.btnWrappedPrev.click();
    });
  }
}

// Bootstrap on DOM ready
document.addEventListener('DOMContentLoaded', () => {
  const app = new DeskTrackerApp();
  app.init();
  window.deskApp = app;
});
