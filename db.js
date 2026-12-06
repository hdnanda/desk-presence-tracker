/**
 * db.js - IndexedDB storage layer for Desk Presence Tracker
 * Manages completed day logs, active in-progress sessions, and user settings.
 */

const DB_NAME = 'DeskPresenceDB';
const DB_VERSION = 1;

class PresenceDB {
  constructor() {
    this.db = null;
    this.initPromise = null;
  }

  async init() {
    if (this.initPromise) return this.initPromise;

    this.initPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (event) => {
        const db = event.target.result;
        // 1. Completed Days Store: keyPath = 'date' (YYYY-MM-DD)
        if (!db.objectStoreNames.contains('days')) {
          db.createObjectStore('days', { keyPath: 'date' });
        }

        // 2. Active Session Store: single record with key 'current'
        if (!db.objectStoreNames.contains('active_session')) {
          db.createObjectStore('active_session', { keyPath: 'id' });
        }

        // 3. Settings Store: key-value store with key 'key'
        if (!db.objectStoreNames.contains('settings')) {
          db.createObjectStore('settings', { keyPath: 'key' });
        }
      };

      request.onsuccess = async (event) => {
        this.db = event.target.result;
        await this.migrateFromLocalStorage();
        resolve(this.db);
      };

      request.onerror = (event) => {
        console.error('IndexedDB open error:', event.target.error);
        reject(event.target.error);
      };
    });

    return this.initPromise;
  }

  /**
   * Migrate any legacy days stored in localStorage into IndexedDB
   */
  async migrateFromLocalStorage() {
    try {
      const legacyRaw = localStorage.getItem('desk_presence_history') || localStorage.getItem('desk_presence_days');
      if (legacyRaw) {
        const legacyDays = JSON.parse(legacyRaw);
        if (Array.isArray(legacyDays)) {
          for (const day of legacyDays) {
            if (day && day.date) {
              await this.saveDay(day);
            }
          }
          console.log(`Migrated ${legacyDays.length} legacy days from localStorage to IndexedDB.`);
        }
      }
    } catch (err) {
      console.warn('Error during legacy localStorage migration:', err);
    }
  }

  // --- Day Records (Completed Sessions) ---

  async saveDay(dayRecord) {
    await this.init();
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction('days', 'readwrite');
      const store = tx.objectStore('days');
      const getReq = store.get(dayRecord.date);

      getReq.onsuccess = () => {
        const existing = getReq.result;
        let recordToSave;

        if (existing) {
          const existingSessions = Array.isArray(existing.sessions) && existing.sessions.length > 0
            ? existing.sessions
            : [{ startedAt: existing.startedAt, endedAt: existing.endedAt, interval: existing.interval }];

          const newSessionMeta = {
            startedAt: dayRecord.startedAt,
            endedAt: dayRecord.endedAt,
            interval: dayRecord.interval
          };

          const existingLog = Array.isArray(existing.log) ? existing.log : [];
          const newLog = Array.isArray(dayRecord.log) ? dayRecord.log : [];

          recordToSave = {
            date: dayRecord.date,
            interval: dayRecord.interval || existing.interval,
            startedAt: existing.startedAt && existing.startedAt < dayRecord.startedAt
              ? existing.startedAt
              : dayRecord.startedAt,
            endedAt: dayRecord.endedAt || existing.endedAt,
            sessions: [...existingSessions, newSessionMeta],
            log: [...existingLog, ...newLog]
          };
        } else {
          recordToSave = {
            ...dayRecord,
            sessions: dayRecord.sessions || [{
              startedAt: dayRecord.startedAt,
              endedAt: dayRecord.endedAt,
              interval: dayRecord.interval
            }]
          };
        }

        const putReq = store.put(recordToSave);
        putReq.onsuccess = () => resolve(recordToSave);
        putReq.onerror = () => reject(putReq.error);
      };

      getReq.onerror = () => reject(getReq.error);
    });
  }

  async getDay(dateStr) {
    await this.init();
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction('days', 'readonly');
      const store = tx.objectStore('days');
      const req = store.get(dateStr);

      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  async getAllDays() {
    await this.init();
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction('days', 'readonly');
      const store = tx.objectStore('days');
      const req = store.getAll();

      req.onsuccess = () => {
        const list = req.result || [];
        // Sort descending by date (most recent first)
        list.sort((a, b) => new Date(b.date || b.startedAt) - new Date(a.date || a.startedAt));
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  }

  // --- Active In-Progress Session ---

  async saveActiveSession(sessionData) {
    await this.init();
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction('active_session', 'readwrite');
      const store = tx.objectStore('active_session');
      const req = store.put({ id: 'current', ...sessionData });

      req.onsuccess = () => resolve(true);
      req.onerror = () => reject(req.error);
    });
  }

  async getActiveSession() {
    await this.init();
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction('active_session', 'readonly');
      const store = tx.objectStore('active_session');
      const req = store.get('current');

      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  async clearActiveSession() {
    await this.init();
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction('active_session', 'readwrite');
      const store = tx.objectStore('active_session');
      const req = store.delete('current');

      req.onsuccess = () => resolve(true);
      req.onerror = () => reject(req.error);
    });
  }

  // --- Settings ---

  async getSetting(key, defaultValue = null) {
    await this.init();
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction('settings', 'readonly');
      const store = tx.objectStore('settings');
      const req = store.get(key);

      req.onsuccess = () => {
        resolve(req.result ? req.result.value : defaultValue);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async setSetting(key, value) {
    await this.init();
    return new Promise((resolve, reject) => {
      const tx = this.db.transaction('settings', 'readwrite');
      const store = tx.objectStore('settings');
      const req = store.put({ key, value });

      req.onsuccess = () => resolve(true);
      req.onerror = () => reject(req.error);
    });
  }

  // --- Backup Export & Import (Migrate History Across Origins) ---

  async exportAllData() {
    await this.init();
    const days = await this.getAllDays();
    const activeSession = await this.getActiveSession();
    const defaultIntervalMinutes = await this.getSetting('defaultIntervalMinutes', 30);
    const theme = await this.getSetting('theme', 'default');

    return {
      app: 'Desk Presence Tracker',
      version: 1,
      exportedAt: new Date().toISOString(),
      days,
      activeSession,
      settings: {
        defaultIntervalMinutes,
        theme
      }
    };
  }

  async importBackupData(backup) {
    await this.init();
    if (!backup || !Array.isArray(backup.days)) {
      throw new Error('Invalid backup file format (missing days array).');
    }

    let daysCount = 0;
    let entriesAdded = 0;

    for (const day of backup.days) {
      if (!day || !day.date || !Array.isArray(day.log)) continue;

      const existing = await this.getDay(day.date);
      if (!existing) {
        await new Promise((resolve, reject) => {
          const tx = this.db.transaction('days', 'readwrite');
          const req = tx.objectStore('days').put(day);
          req.onsuccess = () => resolve(true);
          req.onerror = () => reject(req.error);
        });
        daysCount++;
        entriesAdded += day.log.length;
      } else {
        const existingKeys = new Set(
          (existing.log || []).map((e) => `${e.at}::${e.state}::${e.app || ''}`)
        );
        const newEntries = day.log.filter(
          (e) => !existingKeys.has(`${e.at}::${e.state}::${e.app || ''}`)
        );

        if (newEntries.length > 0) {
          const mergedLog = [...(existing.log || []), ...newEntries].sort(
            (a, b) => new Date(a.at) - new Date(b.at)
          );
          const mergedDay = {
            ...existing,
            startedAt: existing.startedAt && day.startedAt && day.startedAt < existing.startedAt
              ? day.startedAt
              : existing.startedAt,
            endedAt: existing.endedAt && day.endedAt && day.endedAt > existing.endedAt
              ? day.endedAt
              : existing.endedAt,
            log: mergedLog
          };
          await new Promise((resolve, reject) => {
            const tx = this.db.transaction('days', 'readwrite');
            const req = tx.objectStore('days').put(mergedDay);
            req.onsuccess = () => resolve(true);
            req.onerror = () => reject(req.error);
          });
          daysCount++;
          entriesAdded += newEntries.length;
        }
      }
    }

    if (backup.settings) {
      if (backup.settings.defaultIntervalMinutes) {
        await this.setSetting('defaultIntervalMinutes', backup.settings.defaultIntervalMinutes);
      }
      if (backup.settings.theme) {
        await this.setSetting('theme', backup.settings.theme);
      }
    }

    const currentActive = await this.getActiveSession();
    if (!currentActive && backup.activeSession && backup.activeSession.startedAt) {
      await this.saveActiveSession(backup.activeSession);
    }

    return { daysCount, entriesAdded };
  }
}

// Global database instance
window.presenceDB = new PresenceDB();
