# Desk Presence Tracker

A minimalist, zero-gamification self-report presence tracker built to complement passive activity monitoring ([ActivityWatch](https://activitywatch.net/)). Available as an installable **PWA** (Desktop & Mobile Web) plus a native **Android Companion App & 4×1 Flip-Styled Widget**.

---

## Core Features

### 1. Desktop & Web PWA (`index.html`, `app.js`, `db.js`, `sw.js`)
- **On-Demand Sessions & Check-in Prompts:** Recurring check-in countdown (15m–60m configurable) using Web Notifications, custom audio (`sounds/notification.wav`), and flashing title alerts, plus up to **2 × 5m snoozes** per check-in.
- **ActivityWatch Integration (`aw-client.js`):** Queries local `http://localhost:5600/api/0/` (`aw-watcher-window`, `aw-watcher-afk`, `aw-watcher-web-*`) at check-in time:
  - Splits browser usage by active tab title and ignores short `< 60s` noise.
  - Distinguishes **audible hands-off video playback** from true **silent AFK** (subtracting silent AFK overlap from window durations so time isn't double-counted, and surfacing last-active window context before/after AFK stretches).
  - Strictly factual — never auto-tags items on your behalf.
- **Desktop Break Mode:** `Take Break` / `Back at Desk` pauses the check-in countdown, switches the timer to elapsed break mode in break purple (`#bc8cff`), suppresses overdue modals, warns if ActivityWatch sees `>= 2m` continuous desk activity during a break, and logs `'Intentional Break'` directly to the proportional timeline.
- **UI Themes & Weekly Insights:** Switch anytime between **Default Dark** and mechanical 3D split-flap **Flip UI**, plus **Analytics & Wrapped** summaries on the setup screen.
- **Reliable Local Persistence:** Stores history and in-progress mid-day sessions in IndexedDB (`desk-presence-db`) with automatic reload recovery, full `.json` backup export/import, and per-day CSV export (`Slot_Index`, `Timestamp_Local`, `Timestamp_ISO`, `State_Key`, `Category_Label`, `Elapsed_Minutes_From_Start`, `App_Activity`, `Duration_Minutes`, `Note`).

### 2. Real-Time Phone ↔ PC Break Sync (`sync-client.js`)
- Uses **Firebase Realtime Database REST + Server-Sent Events (SSE)** (`<firebaseUrl>/presence/<syncId>.json?auth=<firebaseSecret>`).
- **Zero Secrets in Git:** `syncEnabled`, `firebaseUrl`, `firebaseSecret`, and `syncId` are entered in **Settings** (`Version v27`) and stored only in `localStorage` / Android `SharedPreferences`.
- **Desktop-Master Architecture:** Desktop owns IndexedDB logs and check-ins. When toggled remotely (`"working" ↔ "break"`), Desktop updates Break Mode without echo and computes accurate break duration (`breakStartedAt → breakEndedAt`).
- **Minimal Mobile Web View:** Opening the web app on a small screen (`<= 600px`) or with `?remote=1` while Sync is configured hides Desktop panels/modals and shows only a status pill, live `MM:SS` timer, and one `Take Break` / `Back at Desk` toggle.

### 3. Native Android Companion App & 4×1 Widget (`android/`)
- **4×1 Home-Screen Widget (`BreakWidgetProvider`):** Left button toggles `Break` / `Back` (or `Sync` when idle); right split-hinge tile renders a live zero-battery `Chronometer` and opens the app on tap.
- **In-App 3D Flip Clock (`MainActivity`, `FlipCardView`):** Full `#000000` UI replicating the mechanical split-flap `MIN` | `SEC` animation with a one-time **Firebase Break Sync** dialog (**Show secret** + full `.json?auth=...` URL auto-parsing).
- **Foreground `Chronometer` Notification (`PresenceMonitorService`):** Persistent lock-screen/shade notification with quick **Take Break** / **Back at Desk** actions while a desktop session is active, stopping automatically when desktop returns to `idle`.

---

## Quick Start & Installation

### Web PWA
- **Hosted:** Open `https://dpt-pi.vercel.app`
- **Local:** Double-click `start.bat` or run `node server.js` and open `http://localhost:3000` (note `server.js` also provides an `/api/aw/` reverse proxy to `127.0.0.1:5600`).
- **Install:** Use Chrome/Edge **Install Desk Presence Tracker** on desktop, or **Add to Home Screen** on Android Chrome / iOS Safari.

### Native Android APK
Build from `android/` (requires JDK 17 + Android SDK 34):
```powershell
cd android
.\gradlew.bat testDebugUnitTest assembleDebug --no-daemon
```
Install onto an attached phone (USB Debugging enabled):
```powershell
adb install -r "android\app\build\outputs\apk\debug\app-debug.apk"
```
On Samsung / One UI devices, disable battery optimization for **Desk Presence** so the background SSE listener stays alive while locked.

---

## Background Notification Limitations (PWA)
- **App Open or Minimized (Desktop & Android):** Reliable — timers compare wall-clock deltas against `nextCheckInDue` even when throttled.
- **App Fully Closed (Desktop/Android Web):** Browsers cannot wake a terminated client-side PWA (`Periodic Background Sync` runs only at multi-hour intervals). Keep the PWA minimized during active tracking; mid-day sessions resume automatically from IndexedDB if closed.
- **iOS Safari:** Heavily restricts background audio/timers when locked and requires APNs web push for background alerts on iOS 16.4+.
