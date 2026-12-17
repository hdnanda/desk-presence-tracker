/**
 * aw-client.js - ActivityWatch REST API client for Desk Presence Tracker
 * Queries local ActivityWatch v0.13.2 for factual window & AFK activity.
 */

class AWClient {
  constructor() {
    this.primaryBase = 'http://localhost:5600/api/0';
    this.proxyBase = '/api/aw';
    this.activeBase = null;
    this.windowBucketId = null;
    this.afkBucketId = null;
    this.webBucketId = null;
    this.isAvailable = false;
    this.lastCheckTime = 0;
    this.minActivityDurationSec = 60;
  }

  /**
   * Determine whether AW is accessible (direct or via local proxy)
   */
  async checkConnection() {
    // 1. Try direct connection first
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 1200);
      const res = await fetch(`${this.primaryBase}/info`, {
        signal: controller.signal,
        headers: { 'Accept': 'application/json' }
      });
      clearTimeout(timeoutId);
      if (res.ok) {
        this.activeBase = this.primaryBase;
        this.isAvailable = true;
        await this.discoverBuckets();
        return true;
      }
    } catch (e) {
      // Direct connection failed or blocked by CORS
    }

    // 2. Try local server reverse-proxy fallback
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 1500);
      const res = await fetch(`${this.proxyBase}/info`, {
        signal: controller.signal,
        headers: { 'Accept': 'application/json' }
      });
      clearTimeout(timeoutId);
      if (res.ok) {
        this.activeBase = this.proxyBase;
        this.isAvailable = true;
        await this.discoverBuckets();
        return true;
      }
    } catch (e) {
      // Proxy also unavailable (e.g. running on file:// or AW completely off)
    }

    this.isAvailable = false;
    return false;
  }

  /**
   * Discovers the exact window and AFK bucket IDs from the running instance
   */
  async discoverBuckets() {
    if (!this.activeBase) return false;

    try {
      const res = await fetch(`${this.activeBase}/buckets/`);
      if (!res.ok) return false;
      const buckets = await res.json();

      for (const [id, bucket] of Object.entries(buckets)) {
        if (bucket.type === 'currentwindow' || bucket.client === 'aw-watcher-window') {
          this.windowBucketId = id;
        } else if (bucket.type === 'afkstatus' || bucket.client === 'aw-watcher-afk') {
          this.afkBucketId = id;
        } else if (bucket.type === 'web.tab.current' || bucket.client === 'aw-client-web') {
          this.webBucketId = id;
        }
      }

      return Boolean(this.windowBucketId);
    } catch (err) {
      console.warn('Failed to discover AW buckets:', err);
      return false;
    }
  }

  /**
   * Query and aggregate activity between startTime and endTime
   * @param {string|Date} startTime - ISO string or Date
   * @param {string|Date} endTime - ISO string or Date
   * @returns {Promise<Array>} Array of aggregated activities
   */
  async queryActivities(startTime, endTime = new Date(), sessionStartTime = null) {
    const connected = await this.checkConnection();
    if (!connected || !this.windowBucketId) {
      return [];
    }

    const startMs = new Date(startTime).getTime();
    const endMs = new Date(endTime).getTime();
    const startISO = new Date(startTime).toISOString();
    const endISO = new Date(endTime).toISOString();

    // Session start boundary: prevents unbounded queries, while allowing the search
    // to go back as far as needed into the session without an arbitrary 2-minute cutoff
    const sessionStartMs = sessionStartTime 
      ? Math.min(new Date(sessionStartTime).getTime(), startMs) 
      : Math.min(startMs - 4 * 3600 * 1000, startMs);
    const sessionStartISO = new Date(sessionStartMs).toISOString();

    const activities = [];
    const appMap = new Map();
    let rawWindowEvents = [];
    let rawWebEvents = [];
    let rawAfkEvents = [];
    const webDomainMap = new Map();

    // 1. Fetch window, web-watcher (for domains + audible media), and AFK events in parallel for [startISO, endISO]
    try {
      const winUrl = `${this.activeBase}/buckets/${encodeURIComponent(this.windowBucketId)}/events?start=${encodeURIComponent(startISO)}&end=${encodeURIComponent(endISO)}&limit=500`;
      const webPromise = this.webBucketId
        ? fetch(`${this.activeBase}/buckets/${encodeURIComponent(this.webBucketId)}/events?start=${encodeURIComponent(startISO)}&end=${encodeURIComponent(endISO)}&limit=500`).catch(() => null)
        : Promise.resolve(null);
      const afkPromise = this.afkBucketId
        ? fetch(`${this.activeBase}/buckets/${encodeURIComponent(this.afkBucketId)}/events?start=${encodeURIComponent(startISO)}&end=${encodeURIComponent(endISO)}&limit=200`).catch(() => null)
        : Promise.resolve(null);

      const [res, webRes, afkRes] = await Promise.all([fetch(winUrl), webPromise, afkPromise]);

      if (webRes && webRes.ok) {
        try {
          rawWebEvents = await webRes.json();
          for (const wev of rawWebEvents) {
            const wTitle = this.formatBrowserTabTitle((wev.data && wev.data.title) || '');
            const wUrl = (wev.data && wev.data.url) || '';
            if (wTitle && wUrl) {
              try {
                const host = new URL(wUrl).hostname.replace(/^www\./, '');
                if (host && !webDomainMap.has(wTitle)) {
                  webDomainMap.set(wTitle, host);
                }
              } catch (_) {}
            }
          }
        } catch (_) {}
      }

      if (res.ok) {
        rawWindowEvents = await res.json();
      }

      if (afkRes && afkRes.ok) {
        try {
          rawAfkEvents = await afkRes.json();
        } catch (_) {}
      }
    } catch (err) {
      console.warn('Error querying AW events:', err);
    }

    // 2. Build merged audible intervals from web-watcher (where audible === true)
    const rawAudibleIntervals = [];
    const audibleTabEvents = [];
    for (const wev of rawWebEvents) {
      if (wev.data && wev.data.audible === true) {
        const wStart = new Date(wev.timestamp).getTime();
        const wDur = typeof wev.duration === 'number' ? wev.duration : 0;
        const wEnd = wStart + (wDur * 1000);
        if (!Number.isNaN(wStart) && wEnd > wStart) {
          rawAudibleIntervals.push({ startMs: wStart, endMs: wEnd });
          audibleTabEvents.push({
            startMs: wStart,
            endMs: wEnd,
            title: this.formatBrowserTabTitle(wev.data.title || '')
          });
        }
      }
    }
    const audibleIntervals = this.mergeIntervals(rawAudibleIntervals, 2000);

    // 3. Consolidate AFK heartbeats into disjoint stretches and subtract audible media overlaps
    const rawAfkList = [];
    for (const ev of rawAfkEvents) {
      if (ev.data && ev.data.status === 'afk') {
        const aStart = new Date(ev.timestamp).getTime();
        const aDur = typeof ev.duration === 'number' ? ev.duration : 0;
        const aEnd = aStart + (aDur * 1000);
        if (!Number.isNaN(aStart) && aEnd > aStart) {
          rawAfkList.push({ startMs: aStart, endMs: aEnd });
        }
      }
    }
    const mergedAfkStretches = this.mergeIntervals(rawAfkList, 0);

    const rawSilentAfkPieces = [];
    const audibleDuringAfkRanges = [];

    for (const stretch of mergedAfkStretches) {
      if (audibleIntervals.length > 0) {
        const { pieces } = this.subtractIntervals(stretch.startMs, stretch.endMs, audibleIntervals);
        rawSilentAfkPieces.push(...pieces);

        // Track audible portions that overlapped AFK so we can annotate the corresponding tab factually
        for (const aud of audibleIntervals) {
          const ovStart = Math.max(stretch.startMs, aud.startMs);
          const ovEnd = Math.min(stretch.endMs, aud.endMs);
          if (ovEnd > ovStart) {
            audibleDuringAfkRanges.push({ startMs: ovStart, endMs: ovEnd });
          }
        }
      } else {
        rawSilentAfkPieces.push(stretch);
      }
    }

    const mergedAudibleAfkRanges = this.mergeIntervals(audibleDuringAfkRanges, 2000);
    const silentAfkStretches = this.mergeIntervals(rawSilentAfkPieces, 0)
      .map((s) => ({ ...s, durationSec: (s.endMs - s.startMs) / 1000 }))
      .filter((s) => s.durationSec >= this.minActivityDurationSec);

    // Identify tab titles that actually had audible playback during an AFK stretch
    const audibleAfkTabTitles = new Set();
    for (const ae of audibleTabEvents) {
      const { overlapSec } = this.subtractIntervals(ae.startMs, ae.endMs, mergedAudibleAfkRanges);
      if (overlapSec > 0 && ae.title) {
        audibleAfkTabTitles.add(ae.title);
      }
    }

    // 4. Accumulate window/tab durations AFTER subtracting silent AFK intervals (preventing double-counting)
    const rawWindowIntervals = [];
    for (const ev of rawWindowEvents) {
      const rawApp = (ev.data && ev.data.app) || 'Unknown';
      const cleanAppName = this.formatAppName(rawApp);
      const rawDur = typeof ev.duration === 'number' ? ev.duration : 0;
      const rawTitle = (ev.data && ev.data.title) || '';

      const evStart = new Date(ev.timestamp).getTime();
      const evEnd = evStart + (rawDur * 1000);
      let activeDur = rawDur;

      if (!Number.isNaN(evStart) && evEnd > evStart) {
        rawWindowIntervals.push({ startMs: evStart, endMs: evEnd });
        if (silentAfkStretches.length > 0) {
          const { remainingSec } = this.subtractIntervals(evStart, evEnd, silentAfkStretches);
          activeDur = remainingSec;
        }
      }

      const overlappedAudibleAfk = (!Number.isNaN(evStart) && evEnd > evStart && mergedAudibleAfkRanges.length > 0)
        ? this.subtractIntervals(evStart, evEnd, mergedAudibleAfkRanges).overlapSec > 0
        : false;

      if (this.isBrowserApp(rawApp)) {
        const tabTitle = this.formatBrowserTabTitle(rawTitle);
        const groupKey = `tab::${cleanAppName}::${tabTitle}`;
        if (!appMap.has(groupKey)) {
          const domain = webDomainMap.get(tabTitle);
          const detail = domain ? `${cleanAppName} • ${domain}` : cleanAppName;
          appMap.set(groupKey, {
            name: tabTitle,
            rawApp: rawApp,
            titles: new Set([detail]),
            durationSec: 0,
            audibleWhileHandsOff: false,
            type: 'tab'
          });
        }
        const entry = appMap.get(groupKey);
        entry.durationSec += activeDur;
        if (overlappedAudibleAfk && (audibleAfkTabTitles.size === 0 || audibleAfkTabTitles.has(tabTitle))) {
          entry.audibleWhileHandsOff = true;
        }
      } else {
        if (!appMap.has(cleanAppName)) {
          appMap.set(cleanAppName, {
            name: cleanAppName,
            rawApp: rawApp,
            titles: new Set(),
            durationSec: 0,
            audibleWhileHandsOff: false,
            type: 'app'
          });
        }

        const entry = appMap.get(cleanAppName);
        entry.durationSec += activeDur;
        if (rawTitle && entry.titles.size < 3) {
          entry.titles.add(rawTitle);
        }
      }
    }

    // 4B. Web-watcher fallback for uncovered gaps (e.g. if aw-watcher-window stalled or missed events)
    // Subtract both covered window intervals AND silent AFK stretches so time is never double-counted.
    if (rawWebEvents.length > 0) {
      const excludedFromWeb = this.mergeIntervals([...rawWindowIntervals, ...silentAfkStretches], 0);
      const webBrowserLabel = this.getWebWatcherBrowserName();
      const webRawApp = webBrowserLabel === 'Microsoft Edge' ? 'msedge.exe'
        : webBrowserLabel === 'Firefox' ? 'firefox.exe'
        : webBrowserLabel === 'Brave' ? 'brave.exe'
        : 'chrome.exe';

      for (const wev of rawWebEvents) {
        const wStart = new Date(wev.timestamp).getTime();
        const wDur = typeof wev.duration === 'number' ? wev.duration : 0;
        const wEnd = wStart + (wDur * 1000);
        if (Number.isNaN(wStart) || wEnd <= wStart) continue;

        const { remainingSec } = this.subtractIntervals(wStart, wEnd, excludedFromWeb);
        if (remainingSec <= 0) continue;

        const rawTitle = (wev.data && wev.data.title) || '';
        const tabTitle = this.formatBrowserTabTitle(rawTitle);
        const groupKey = `tab::${webBrowserLabel}::${tabTitle}`;
        if (!appMap.has(groupKey)) {
          const domain = webDomainMap.get(tabTitle);
          const detail = domain ? `${webBrowserLabel} • ${domain}` : webBrowserLabel;
          appMap.set(groupKey, {
            name: tabTitle,
            rawApp: webRawApp,
            titles: new Set([detail]),
            durationSec: 0,
            audibleWhileHandsOff: false,
            type: 'tab'
          });
        }

        const entry = appMap.get(groupKey);
        entry.durationSec += remainingSec;

        const overlappedAudibleAfk = mergedAudibleAfkRanges.length > 0
          ? this.subtractIntervals(wStart, wEnd, mergedAudibleAfkRanges).overlapSec > 0
          : false;
        if (overlappedAudibleAfk && wev.data && wev.data.audible === true) {
          entry.audibleWhileHandsOff = true;
        }
      }
    }

    // 5. Emit remaining silent AFK stretches (>= 60s) with Phase 6 window context
    for (const stretch of silentAfkStretches) {
      const beforeWin = await this.queryWindowBefore(stretch.startMs, sessionStartISO);
      const afterWin = this.findWindowAfter(stretch.endMs, rawWindowEvents, rawWebEvents);

      const nowMs = Date.now();
      const isOngoing = (nowMs - stretch.endMs) < 30000;
      const subtitle = this.formatAfkSubtitle(beforeWin, afterWin, isOngoing);

      activities.push({
        name: 'Away from computer',
        rawApp: 'aw-watcher-afk',
        title: 'No mouse or keyboard input detected by AFK watcher',
        subtitle: subtitle,
        durationSec: Math.round(stretch.durationSec),
        durationFormatted: this.formatDuration(stretch.durationSec),
        type: 'afk'
      });
    }

    // 6. Convert map to array and filter by >= 60s AFTER subtracting silent AFK overlap
    for (const item of appMap.values()) {
      if (item.durationSec >= this.minActivityDurationSec) {
        let topTitles = Array.from(item.titles).slice(0, 2).join(' • ');
        if (item.audibleWhileHandsOff) {
          topTitles = topTitles
            ? `${topTitles} • audio active while hands-off`
            : 'audio active while hands-off';
        }
        activities.push({
          name: item.name,
          rawApp: item.rawApp,
          title: topTitles || item.name,
          subtitle: null,
          durationSec: Math.round(item.durationSec),
          durationFormatted: this.formatDuration(item.durationSec),
          type: item.type || 'app'
        });
      }
    }

    // Sort descending by duration
    activities.sort((a, b) => b.durationSec - a.durationSec);
    return activities;
  }

  /**
   * Merges overlapping or adjacent [startMs, endMs] intervals
   */
  mergeIntervals(intervals, maxGapMs = 0) {
    if (!intervals || intervals.length === 0) return [];
    const valid = intervals
      .filter((i) => typeof i.startMs === 'number' && typeof i.endMs === 'number' && i.endMs > i.startMs)
      .sort((a, b) => a.startMs - b.startMs);

    if (valid.length === 0) return [];

    const merged = [{ startMs: valid[0].startMs, endMs: valid[0].endMs }];
    for (let i = 1; i < valid.length; i++) {
      const cur = valid[i];
      const last = merged[merged.length - 1];
      if (cur.startMs <= last.endMs + maxGapMs) {
        last.endMs = Math.max(last.endMs, cur.endMs);
      } else {
        merged.push({ startMs: cur.startMs, endMs: cur.endMs });
      }
    }
    return merged;
  }

  /**
   * Subtracts sorted/merged intervals from [baseStartMs, baseEndMs]
   * and returns remaining pieces, remainingSec, and overlapSec.
   */
  subtractIntervals(baseStartMs, baseEndMs, mergedSubtracts) {
    if (baseEndMs <= baseStartMs) {
      return { pieces: [], remainingSec: 0, overlapSec: 0 };
    }
    if (!mergedSubtracts || mergedSubtracts.length === 0) {
      const sec = (baseEndMs - baseStartMs) / 1000;
      return { pieces: [{ startMs: baseStartMs, endMs: baseEndMs }], remainingSec: sec, overlapSec: 0 };
    }

    let cursor = baseStartMs;
    const pieces = [];

    for (const sub of mergedSubtracts) {
      if (sub.endMs <= cursor) continue;
      if (sub.startMs >= baseEndMs) break;
      if (sub.startMs > cursor) {
        pieces.push({ startMs: cursor, endMs: Math.min(sub.startMs, baseEndMs) });
      }
      cursor = Math.max(cursor, sub.endMs);
      if (cursor >= baseEndMs) break;
    }

    if (cursor < baseEndMs) {
      pieces.push({ startMs: cursor, endMs: baseEndMs });
    }

    const totalBaseSec = (baseEndMs - baseStartMs) / 1000;
    const remainingSec = pieces.reduce((sum, p) => sum + ((p.endMs - p.startMs) / 1000), 0);
    return {
      pieces,
      remainingSec,
      overlapSec: Math.max(0, totalBaseSec - remainingSec)
    };
  }

  getWebWatcherBrowserName() {
    const id = (this.webBucketId || '').toLowerCase();
    if (id.includes('edge')) return 'Microsoft Edge';
    if (id.includes('firefox')) return 'Firefox';
    if (id.includes('brave')) return 'Brave';
    return 'Google Chrome';
  }

  /**
   * Queries for the single most recent window-watcher (or web-watcher fallback) event
   * whose start time is <= the AFK stretch's start time, bounded only by session start.
   * @param {number} afkStartMs - Timestamp in ms when AFK stretch started
   * @param {string} sessionStartISO - ISO string of session start boundary
   * @returns {Promise<Object|null>} Most recent window event before AFK
   */
  async queryWindowBefore(afkStartMs, sessionStartISO) {
    if (!this.activeBase || (!this.windowBucketId && !this.webBucketId)) return null;

    let bestWin = null;
    const endISO = new Date(afkStartMs + 2000).toISOString();

    if (this.windowBucketId) {
      try {
        const url = `${this.activeBase}/buckets/${encodeURIComponent(this.windowBucketId)}/events?start=${encodeURIComponent(sessionStartISO)}&end=${encodeURIComponent(endISO)}&limit=10`;
        const res = await fetch(url);
        if (res.ok) {
          const events = await res.json();
          for (const ev of events) {
            if (ev && ev.data && ev.data.title && ev.data.title.trim().length > 0) {
              bestWin = ev;
              break;
            }
          }
          if (!bestWin && events.length > 0 && events[0].data && events[0].data.app) {
            bestWin = events[0];
          }
        }
      } catch (err) {
        console.warn('Error querying window before AFK:', err);
      }
    }

    // Fallback to web-watcher if window-watcher has no recent event before AFK
    const bestWinMs = bestWin ? new Date(bestWin.timestamp).getTime() : 0;
    if (this.webBucketId && (!bestWin || (afkStartMs - bestWinMs) > 5 * 60 * 1000)) {
      try {
        const webUrl = `${this.activeBase}/buckets/${encodeURIComponent(this.webBucketId)}/events?start=${encodeURIComponent(sessionStartISO)}&end=${encodeURIComponent(endISO)}&limit=10`;
        const res = await fetch(webUrl);
        if (res.ok) {
          const webEvents = await res.json();
          for (const wev of webEvents) {
            if (wev && wev.data && wev.data.title && wev.data.title.trim().length > 0) {
              const wevMs = new Date(wev.timestamp).getTime();
              if (!bestWin || wevMs > bestWinMs) {
                bestWin = {
                  timestamp: wev.timestamp,
                  duration: wev.duration,
                  data: {
                    app: this.getWebWatcherBrowserName(),
                    title: this.formatBrowserTabTitle(wev.data.title)
                  }
                };
              }
              break;
            }
          }
        }
      } catch (err) {
        console.warn('Error querying web fallback before AFK:', err);
      }
    }

    return bestWin;
  }

  /**
   * Finds the window in focus immediately after AFK ended (with web-watcher fallback)
   */
  findWindowAfter(afkEndMs, rawWindowEvents, rawWebEvents = []) {
    const pickFirstAfter = (events, isWeb = false) => {
      if (!events || events.length === 0) return null;
      const sorted = [...events].sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

      for (const w of sorted) {
        const wStart = new Date(w.timestamp).getTime();
        const wEnd = wStart + ((w.duration || 0) * 1000);
        const hasInfo = w.data && (w.data.title || w.data.app);

        if ((wStart <= afkEndMs && wEnd >= afkEndMs) || (wStart >= afkEndMs && wStart <= afkEndMs + 60000)) {
          if (!hasInfo) continue;
          if (!isWeb) return w;
          return {
            timestamp: w.timestamp,
            duration: w.duration,
            data: {
              app: this.getWebWatcherBrowserName(),
              title: this.formatBrowserTabTitle(w.data.title)
            }
          };
        }
      }
      return null;
    };

    return pickFirstAfter(rawWindowEvents, false) || pickFirstAfter(rawWebEvents, true);
  }

  /**
   * Synchronous helper for local/test events
   */
  findWindowsAroundAfk(afkStartMs, afkEndMs, windowEvents) {
    if (!windowEvents || windowEvents.length === 0) {
      return { beforeWin: null, afterWin: null, isOngoing: false };
    }

    const sorted = [...windowEvents].sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

    let beforeWin = null;
    for (const w of sorted) {
      const wStart = new Date(w.timestamp).getTime();
      if (wStart <= afkStartMs + 2000) {
        beforeWin = w;
      }
    }

    let afterWin = null;
    const nowMs = Date.now();
    const isOngoing = (nowMs - afkEndMs) < 30000;

    for (const w of sorted) {
      const wStart = new Date(w.timestamp).getTime();
      const wEnd = wStart + ((w.duration || 0) * 1000);

      if (wStart <= afkEndMs && wEnd >= afkEndMs) {
        afterWin = w;
        break;
      }
      if (wStart >= afkEndMs && wStart <= afkEndMs + 60000) {
        afterWin = w;
        break;
      }
    }

    return { beforeWin, afterWin, isOngoing };
  }

  /**
   * Formats the factual subtitle for an AFK activity
   */
  formatAfkSubtitle(beforeWin, afterWin, isOngoing = false) {
    if (!beforeWin || !beforeWin.data || (!beforeWin.data.title && !beforeWin.data.app)) {
      return null;
    }

    const beforeTitle = this.cleanWindowTitle(beforeWin.data);
    if (!beforeTitle) return null;

    if (isOngoing) {
      return `Last active window before: ${beforeTitle} (same window still open)`;
    }

    if (afterWin && afterWin.data) {
      const afterTitle = this.cleanWindowTitle(afterWin.data);
      const isSame = (beforeWin.data.app === afterWin.data.app && beforeWin.data.title === afterWin.data.title);

      if (isSame) {
        return `Last active window before: ${beforeTitle} (same window still open after)`;
      } else if (afterTitle) {
        return `Last active window before: ${beforeTitle} • Window after: ${afterTitle}`;
      }
    }

    return `Last active window before: ${beforeTitle}`;
  }

  /**
   * Cleans and formats window title for readability
   */
  cleanWindowTitle(winData) {
    if (!winData) return null;
    const app = this.formatAppName(winData.app);
    const title = winData.title ? winData.title.trim() : '';

    if (!title) return app;
    return title;
  }

  /**
   * Returns true if the executable is a web browser whose tabs should be split per title
   */
  isBrowserApp(rawApp) {
    if (!rawApp) return false;
    const lower = rawApp.toLowerCase();
    return [
      'chrome.exe', 'google-chrome', 'chromium',
      'msedge.exe', 'microsoft-edge',
      'firefox.exe', 'firefox',
      'brave.exe', 'brave-browser',
      'opera.exe', 'vivaldi.exe', 'arc.exe'
    ].includes(lower);
  }

  /**
   * Strips trailing browser suffixes while keeping the actual page/tab title factual
   */
  formatBrowserTabTitle(rawTitle) {
    if (!rawTitle) return 'Untitled Tab';
    let clean = rawTitle.trim();
    if (clean.includes('[Check-in Needed] Desk Presence')) {
      clean = 'Desk Presence Tracker';
    }
    clean = clean.replace(/\s*-\s*(Google Chrome|Microsoft Edge|Mozilla Firefox|Brave|Opera|Vivaldi|Arc)$/i, '').trim();
    return clean || 'Untitled Tab';
  }

  /**
   * Cleans executable filenames into pleasant app labels
   */
  formatAppName(rawApp) {
    if (!rawApp) return 'Unknown';
    let name = rawApp.replace(/\.exe$/i, '').replace(/\.Root$/i, '');

    const knownMap = {
      'chrome': 'Google Chrome',
      'msedge': 'Microsoft Edge',
      'firefox': 'Firefox',
      'brave': 'Brave',
      'opera': 'Opera',
      'vivaldi': 'Vivaldi',
      'arc': 'Arc',
      'Code': 'VS Code',
      'Antigravity': 'Antigravity IDE',
      'WhatsApp': 'WhatsApp',
      'Telegram': 'Telegram',
      'Discord': 'Discord',
      'Slack': 'Slack',
      'Spotify': 'Spotify',
      'Notion': 'Notion',
      'explorer': 'Windows Explorer',
      'WindowsTerminal': 'Terminal',
      'powershell': 'PowerShell'
    };

    return knownMap[name] || name;
  }

  /**
   * Checks whether ActivityWatch has detected continuous not-afk activity
   * of at least minContinuousSec while the user is on break.
   */
  async getBreakReturnActivity(breakStartedAtMs, minContinuousSec = 120) {
    if (!this.isAvailable || !this.activeBase) {
      return { detected: false, activeSec: 0 };
    }
    if (!this.afkBucketId) {
      await this.discoverBuckets();
    }
    if (!this.afkBucketId) {
      return { detected: false, activeSec: 0 };
    }

    const nowMs = Date.now();
    if (!breakStartedAtMs || nowMs <= breakStartedAtMs) {
      return { detected: false, activeSec: 0 };
    }

    try {
      const startIso = encodeURIComponent(new Date(breakStartedAtMs).toISOString());
      const endIso = encodeURIComponent(new Date(nowMs).toISOString());
      const url = `${this.activeBase}/buckets/${encodeURIComponent(this.afkBucketId)}/events?start=${startIso}&end=${endIso}&limit=100`;
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 1500);
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timeoutId);
      if (!res.ok) return { detected: false, activeSec: 0 };

      const rawEvents = await res.json();
      if (!Array.isArray(rawEvents) || rawEvents.length === 0) {
        return { detected: false, activeSec: 0 };
      }

      const sorted = rawEvents
        .map((ev) => {
          const evStart = new Date(ev.timestamp).getTime();
          const durSec = typeof ev.duration === 'number' ? ev.duration : 0;
          const evEnd = evStart + durSec * 1000;
          return {
            status: ev.data && ev.data.status,
            startMs: Math.max(evStart, breakStartedAtMs),
            endMs: Math.min(evEnd, nowMs)
          };
        })
        .filter((ev) => !Number.isNaN(ev.startMs) && ev.endMs > ev.startMs)
        .sort((a, b) => a.startMs - b.startMs);

      if (sorted.length === 0) {
        return { detected: false, activeSec: 0 };
      }

      // Walk backwards from the latest event while status === 'not-afk' is continuous
      let continuousMs = 0;
      let chainStartMs = null;
      for (let i = sorted.length - 1; i >= 0; i--) {
        const ev = sorted[i];
        if (ev.status !== 'not-afk') break;
        if (chainStartMs !== null && (chainStartMs - ev.endMs) > 5000) {
          break;
        }
        continuousMs += (ev.endMs - ev.startMs);
        chainStartMs = ev.startMs;
      }

      const activeSec = Math.round(continuousMs / 1000);
      return {
        detected: activeSec >= minContinuousSec,
        activeSec
      };
    } catch (e) {
      return { detected: false, activeSec: 0 };
    }
  }

  /**
   * Formats seconds into clean short string: e.g. "12m", "45s", "1h 05m"
   */
  formatDuration(seconds) {
    const totalSecs = Math.round(seconds);
    if (totalSecs < 60) {
      return `${totalSecs}s`;
    }
    const mins = Math.floor(totalSecs / 60);
    const hours = Math.floor(mins / 60);
    const remMins = mins % 60;

    if (hours > 0) {
      return `${hours}h ${remMins.toString().padStart(2, '0')}m`;
    }
    return `${mins}m`;
  }
}

// Global instance
window.awClient = new AWClient();
