# Desk Presence Tracker (PWA)

A minimalist self-report presence and engagement tracker designed to complement passive device activity monitoring (such as ActivityWatch).

---

## Quick Start

Double-click `start.bat` (or run `node server.js` in this directory) and navigate to:
```
http://localhost:3000
```

---

## Installation Instructions

### Desktop (Google Chrome or Microsoft Edge)
1. Open `http://localhost:3000` in Google Chrome or Microsoft Edge.
2. In the browser address bar (omnibox), click the **Install** icon (or click the three-dot menu `⋮` &rarr; **Save and share** &rarr; **Install Desk Presence Tracker**).
3. The tracker will now launch as a dedicated, standalone window with its own taskbar icon and desktop shortcut, free of browser chrome.

### Android (Chrome)
1. Host or access the app over local Wi-Fi or HTTPS.
2. In Chrome on Android, tap the three-dot menu (`⋮`).
3. Tap **Install app** (or **Add to Home screen**).
4. The app installs to your home screen and app drawer as an independent standalone app.

### iOS (Safari)
1. Open the app URL in Safari.
2. Tap the **Share** button (the square with an arrow pointing up).
3. Scroll down and tap **Add to Home Screen**.
4. Tap **Add**.

---

## Background Notification Reality & Limitations

Being honest about what an installed Progressive Web App (PWA) can and cannot do:

### 1. App Open or Minimized (Desktop & Android) — **Reliable**
* When the PWA is open, minimized to the taskbar, or running in a background window, JavaScript timers remain active.
* While modern operating systems and browsers throttle background tabs down to 1s or 1m intervals, our app checks the real clock delta against `nextCheckInDue`.
* When the interval elapses:
  - The **Web Notifications API** generates a system toast alert.
  - The **Web Audio API** plays the dual-tone sound chime.
  - The document title alternates with a `⚠️ [Check-in Needed]` marquee.

### 2. Tab / Window Discarding (Memory Saver / Sleeping Tabs)
* If your browser has "Memory Saver" (Chrome) or "Sleeping Tabs" (Edge) enabled with aggressive policies, background tabs can sometimes be suspended.
* Running the tracker as an **installed PWA window** (rather than a tab among 50 browser tabs) significantly lowers the risk of tab discarding.

### 3. App Fully Closed / Process Terminated — **Hard Constraint**
* **The Reality:** A purely client-side PWA cannot wake up or fire notifications if the browser/PWA process is completely killed or closed.
  - Periodic Background Sync (`periodicSync`) does **not** solve this: browser engines enforce minimum intervals of several hours to days and require high Site Engagement scores.
  - Operating systems (Windows, Android, iOS) will not execute arbitrary background JavaScript for a closed web application without a native background service or push daemon.
* **Our Solution:**
  1. **Keep it minimized:** When working, keep the standalone PWA minimized in the background. It consumes minimal RAM and CPU.
  2. **Mid-day Session Resumption:** If you accidentally close or reboot mid-day, reopening the PWA immediately restores your day session, computes elapsed time, and prompts you if a check-in was missed while away.

### 4. iOS Safari Constraints
* iOS Safari strictly limits background audio and background execution once the phone is locked or Safari is backgrounded.
* Web Notifications on iOS PWA require iOS 16.4+ and only work reliably via remote Apple Push Notification service (APNs). For reliable recurring local background alerts on an iPhone with the screen off, a native iOS app with local notifications (`UNNotificationRequest`) is required.

---

## ActivityWatch Correlation & CSV Export

* Click **Export CSV** on any day's history card or the End of Day summary.
* The CSV contains:
  - `Interval_Index`: Sequential interval counter
  - `Timestamp_Local`: Formatted local time string
  - `Timestamp_ISO`: Full ISO-8601 string (compatible with ActivityWatch query buckets)
  - `State_Key`: `working`, `not_working`, `away`, or `break`
  - `Category_Label`: Full human-readable category name
  - `Elapsed_Minutes_From_Start`: Minutes elapsed from the start of the session
