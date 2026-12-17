/**
 * sync-client.js - Lightweight Firebase RTDB REST + SSE sync for Desk Presence Tracker
 * No credentials or database URLs are stored in source; all config lives in localStorage.
 */

class SyncClient {
  constructor() {
    this.eventSource = null;
    this.reconnectTimerId = null;
    this.reconnectDelayMs = 1000;
    this.maxReconnectDelayMs = 30000;
    this.isListening = false;
    this.status = 'disconnected'; // 'disconnected' | 'connecting' | 'connected' | 'error'
    this.nodeState = null;
    this.onStateCallback = null;
    this.onStatusCallback = null;
    this.hasReceivedInitialPut = false;
  }

  getConfig() {
    try {
      const enabledRaw = localStorage.getItem('syncEnabled');
      const firebaseUrl = (localStorage.getItem('firebaseUrl') || '').trim().replace(/\/+$/, '');
      const firebaseSecret = (localStorage.getItem('firebaseSecret') || '').trim();
      const syncId = (localStorage.getItem('syncId') || '').trim();
      return {
        syncEnabled: enabledRaw === 'true',
        firebaseUrl,
        firebaseSecret,
        syncId
      };
    } catch (_) {
      return {
        syncEnabled: false,
        firebaseUrl: '',
        firebaseSecret: '',
        syncId: ''
      };
    }
  }

  setConfig({ syncEnabled, firebaseUrl, firebaseSecret, syncId }) {
    const cleanUrl = (firebaseUrl || '').trim().replace(/\/+$/, '');
    const cleanSecret = (firebaseSecret || '').trim();
    const cleanSyncId = (syncId || '').trim();
    const enabledBool = Boolean(syncEnabled);

    try {
      localStorage.setItem('syncEnabled', enabledBool ? 'true' : 'false');
      localStorage.setItem('firebaseUrl', cleanUrl);
      localStorage.setItem('firebaseSecret', cleanSecret);
      localStorage.setItem('syncId', cleanSyncId);
    } catch (err) {
      console.warn('Failed to persist sync config to localStorage:', err);
    }

    return this.getConfig();
  }

  isConfigured(cfgOverride = null) {
    const cfg = cfgOverride || this.getConfig();
    return Boolean(
      cfg.syncEnabled &&
      cfg.firebaseUrl &&
      /^https?:\/\//i.test(cfg.firebaseUrl) &&
      cfg.syncId
    );
  }

  buildEndpointUrl(cfgOverride = null) {
    const cfg = cfgOverride || this.getConfig();
    const baseUrl = (cfg.firebaseUrl || '').trim().replace(/\/+$/, '');
    const syncId = (cfg.syncId || '').trim();
    const secret = (cfg.firebaseSecret || '').trim();

    if (!baseUrl || !/^https?:\/\//i.test(baseUrl) || !syncId) {
      return null;
    }

    const encodedId = encodeURIComponent(syncId);
    const authQuery = secret ? `?auth=${encodeURIComponent(secret)}` : '';
    return `${baseUrl}/presence/${encodedId}.json${authQuery}`;
  }

  async fetchState(cfgOverride = null) {
    const url = this.buildEndpointUrl(cfgOverride);
    if (!url) {
      throw new Error('Firebase URL and Sync ID are required.');
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(url, {
        method: 'GET',
        headers: { 'Accept': 'application/json' },
        signal: controller.signal
      });
      if (!res.ok) {
        let detail = '';
        try {
          detail = await res.text();
        } catch (_) {}
        throw new Error(`HTTP ${res.status}${detail ? `: ${detail}` : ''}`);
      }
      const data = await res.json();
      if (!cfgOverride) {
        this.nodeState = data && typeof data === 'object' ? { ...data } : null;
      }
      return data;
    } finally {
      clearTimeout(timeoutId);
    }
  }

  async testConnection(cfgOverride = null) {
    try {
      const state = await this.fetchState(cfgOverride);
      return { ok: true, state };
    } catch (err) {
      return { ok: false, error: err.message || 'Connection failed' };
    }
  }

  async pushState(patchObj) {
    if (!this.isConfigured()) return null;
    const url = this.buildEndpointUrl();
    if (!url) return null;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(url, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json'
        },
        body: JSON.stringify(patchObj),
        signal: controller.signal
      });
      if (!res.ok) {
        throw new Error(`Sync PATCH failed: HTTP ${res.status}`);
      }
      const returned = await res.json().catch(() => null);
      if (this.nodeState && typeof this.nodeState === 'object') {
        this.applyPatchToNode('/', patchObj);
      } else {
        this.nodeState = { ...patchObj };
      }
      return returned || this.nodeState;
    } catch (err) {
      console.warn('Sync pushState error:', err);
      return null;
    } finally {
      clearTimeout(timeoutId);
    }
  }

  setStatus(nextStatus, detail = '') {
    if (this.status === nextStatus && !detail) return;
    this.status = nextStatus;
    if (typeof this.onStatusCallback === 'function') {
      this.onStatusCallback(nextStatus, detail);
    }
  }

  startListening({ onState, onStatusChange } = {}) {
    this.onStateCallback = onState || null;
    this.onStatusCallback = onStatusChange || null;

    if (!this.isConfigured()) {
      this.stopListening();
      return;
    }

    const url = this.buildEndpointUrl();
    if (this.isListening && this.eventSource && this.listeningUrl === url && this.eventSource.readyState !== EventSource.CLOSED) {
      this.setStatus(this.status);
      if (this.nodeState && typeof this.onStateCallback === 'function') {
        this.onStateCallback({ ...this.nodeState }, { eventType: 'cached', initial: false });
      }
      return;
    }

    this.stopListening(false);
    this.isListening = true;
    this.listeningUrl = url;
    this.reconnectDelayMs = 1000;
    this.connectEventSource();
  }

  connectEventSource() {
    if (!this.isListening || !this.isConfigured()) return;

    const url = this.buildEndpointUrl();
    if (!url) return;

    if (this.reconnectTimerId) {
      clearTimeout(this.reconnectTimerId);
      this.reconnectTimerId = null;
    }

    if (this.eventSource) {
      try { this.eventSource.close(); } catch (_) {}
      this.eventSource = null;
    }

    this.hasReceivedInitialPut = false;
    this.setStatus('connecting');

    try {
      const es = new EventSource(url);
      this.eventSource = es;

      es.onopen = () => {
        this.reconnectDelayMs = 1000;
        this.setStatus('connected');
      };

      es.addEventListener('put', (event) => {
        this.reconnectDelayMs = 1000;
        if (this.status !== 'connected') {
          this.setStatus('connected');
        }
        try {
          const payload = JSON.parse(event.data);
          const isInitial = !this.hasReceivedInitialPut;
          this.hasReceivedInitialPut = true;
          this.applyPutToNode(payload.path || '/', payload.data);
          if (typeof this.onStateCallback === 'function') {
            this.onStateCallback(this.nodeState ? { ...this.nodeState } : null, { eventType: 'put', initial: isInitial });
          }
        } catch (err) {
          console.warn('Failed to parse SSE put payload:', err);
        }
      });

      es.addEventListener('patch', (event) => {
        this.reconnectDelayMs = 1000;
        if (this.status !== 'connected') {
          this.setStatus('connected');
        }
        try {
          const payload = JSON.parse(event.data);
          this.applyPatchToNode(payload.path || '/', payload.data);
          if (typeof this.onStateCallback === 'function' && this.nodeState) {
            this.onStateCallback({ ...this.nodeState }, { eventType: 'patch', initial: false });
          }
        } catch (err) {
          console.warn('Failed to parse SSE patch payload:', err);
        }
      });

      es.addEventListener('keep-alive', () => {
        if (this.status !== 'connected') {
          this.setStatus('connected');
        }
      });

      es.addEventListener('auth_revoked', () => {
        this.setStatus('error', 'Authentication secret revoked');
        this.stopListening(false);
      });

      es.onerror = () => {
        if (!this.isListening) return;
        this.setStatus('error', 'Reconnecting...');
        if (this.eventSource) {
          try { this.eventSource.close(); } catch (_) {}
          this.eventSource = null;
        }
        this.scheduleReconnect();
      };
    } catch (err) {
      this.setStatus('error', err.message || 'SSE error');
      this.scheduleReconnect();
    }
  }

  scheduleReconnect() {
    if (!this.isListening || this.reconnectTimerId) return;
    const delay = this.reconnectDelayMs;
    this.reconnectDelayMs = Math.min(this.maxReconnectDelayMs, this.reconnectDelayMs * 2);

    this.reconnectTimerId = setTimeout(() => {
      this.reconnectTimerId = null;
      if (this.isListening) {
        this.connectEventSource();
      }
    }, delay);
  }

  stopListening(resetCallbacks = true) {
    this.isListening = false;
    this.listeningUrl = null;
    if (this.reconnectTimerId) {
      clearTimeout(this.reconnectTimerId);
      this.reconnectTimerId = null;
    }
    if (this.eventSource) {
      try { this.eventSource.close(); } catch (_) {}
      this.eventSource = null;
    }
    this.setStatus('disconnected');
    if (resetCallbacks) {
      this.onStateCallback = null;
      this.onStatusCallback = null;
    }
  }

  applyPutToNode(pathStr, data) {
    const cleanPath = (pathStr || '/').replace(/^\/+|\/+$/g, '');
    if (!cleanPath) {
      this.nodeState = data && typeof data === 'object' ? { ...data } : null;
      return;
    }

    if (!this.nodeState || typeof this.nodeState !== 'object') {
      this.nodeState = {};
    }
    const parts = cleanPath.split('/');
    let target = this.nodeState;
    for (let i = 0; i < parts.length - 1; i++) {
      if (!target[parts[i]] || typeof target[parts[i]] !== 'object') {
        target[parts[i]] = {};
      }
      target = target[parts[i]];
    }
    const leafKey = parts[parts.length - 1];
    if (data === null) {
      delete target[leafKey];
    } else {
      target[leafKey] = data;
    }
  }

  applyPatchToNode(pathStr, data) {
    if (!data || typeof data !== 'object') return;
    const cleanPath = (pathStr || '/').replace(/^\/+|\/+$/g, '');
    if (!this.nodeState || typeof this.nodeState !== 'object') {
      this.nodeState = {};
    }

    let target = this.nodeState;
    if (cleanPath) {
      const parts = cleanPath.split('/');
      for (const part of parts) {
        if (!target[part] || typeof target[part] !== 'object') {
          target[part] = {};
        }
        target = target[part];
      }
    }

    Object.entries(data).forEach(([k, v]) => {
      if (v === null) {
        delete target[k];
      } else {
        target[k] = v;
      }
    });
  }
}

window.syncClient = new SyncClient();
