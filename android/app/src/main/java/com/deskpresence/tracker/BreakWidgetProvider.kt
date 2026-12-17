package com.deskpresence.tracker

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.View
import android.widget.RemoteViews
import android.widget.Toast
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

class BreakWidgetProvider : AppWidgetProvider() {

    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        updateWidgets(context, appWidgetManager, appWidgetIds, PresenceRepository.latestState)
        val config = ConfigStore.load(context)
        if (!config.isConfigured) return

        val pendingResult = goAsync()
        CoroutineScope(Dispatchers.IO).launch {
            try {
                val res = PresenceRepository.fetchState(config)
                res.onSuccess { state ->
                    updateWidgets(context, appWidgetManager, appWidgetIds, state)
                    if (state.mode == "working" || state.mode == "break") {
                        PresenceMonitorService.startOrUpdate(context)
                    }
                }
            } finally {
                pendingResult.finish()
            }
        }
    }

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        when (intent.action) {
            ACTION_WIDGET_TOGGLE -> {
                val config = ConfigStore.load(context)
                if (!config.isConfigured) {
                    Handler(Looper.getMainLooper()).post {
                        Toast.makeText(context, "Open Desk Presence app to enter Firebase Sync details", Toast.LENGTH_SHORT).show()
                    }
                    val openApp = Intent(context, MainActivity::class.java).apply {
                        flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
                    }
                    context.startActivity(openApp)
                    return
                }

                val pendingResult = goAsync()
                CoroutineScope(Dispatchers.IO).launch {
                    try {
                        val wasIdle = PresenceRepository.latestState.mode == "idle"
                        if (wasIdle) {
                            val fetched = PresenceRepository.fetchState(config)
                            fetched.onSuccess { freshState ->
                                updateAllWidgets(context, freshState)
                                if (freshState.mode == "working" || freshState.mode == "break") {
                                    PresenceMonitorService.startOrUpdate(context)
                                } else {
                                    Handler(Looper.getMainLooper()).post {
                                        Toast.makeText(context, "No active desktop session", Toast.LENGTH_SHORT).show()
                                    }
                                }
                            }.onFailure { err ->
                                Handler(Looper.getMainLooper()).post {
                                    Toast.makeText(context, err.message ?: "Sync failed", Toast.LENGTH_SHORT).show()
                                }
                            }
                        } else {
                            val result = PresenceRepository.toggleBreak(context, "phone-widget")
                            result.onSuccess { state ->
                                updateAllWidgets(context, state)
                                PresenceMonitorService.startOrUpdate(context)
                                Handler(Looper.getMainLooper()).post {
                                    val msg = if (state.mode == "break") "Break started" else "Back at Desk"
                                    Toast.makeText(context, msg, Toast.LENGTH_SHORT).show()
                                }
                            }.onFailure { err ->
                                val latest = PresenceRepository.latestState
                                updateAllWidgets(context, latest)
                                Handler(Looper.getMainLooper()).post {
                                    Toast.makeText(context, err.message ?: "Sync failed", Toast.LENGTH_SHORT).show()
                                }
                            }
                        }
                    } finally {
                        pendingResult.finish()
                    }
                }
            }
            ACTION_WIDGET_REFRESH -> {
                updateAllWidgets(context, PresenceRepository.latestState)
            }
        }
    }

    companion object {
        const val ACTION_WIDGET_TOGGLE = "com.deskpresence.tracker.ACTION_WIDGET_TOGGLE"
        const val ACTION_WIDGET_REFRESH = "com.deskpresence.tracker.ACTION_WIDGET_REFRESH"

        @Volatile
        private var lastWidgetSignature: String? = null

        fun updateAllWidgets(context: Context, state: PresenceState, force: Boolean = false) {
            val sig = "${state.mode}|${state.startedAt}|${state.breakStartedAt}|${state.nextCheckInDue}"
            if (!force && sig == lastWidgetSignature) {
                return
            }
            lastWidgetSignature = sig
            val manager = AppWidgetManager.getInstance(context)
            val ids = manager.getAppWidgetIds(ComponentName(context, BreakWidgetProvider::class.java))
            if (ids.isNotEmpty()) {
                updateWidgets(context, manager, ids, state)
            }
        }

        fun updateWidgets(
            context: Context,
            appWidgetManager: AppWidgetManager,
            appWidgetIds: IntArray,
            state: PresenceState
        ) {
            val nowMs = System.currentTimeMillis()
            val elapsedRealtime = SystemClock.elapsedRealtime()

            for (appWidgetId in appWidgetIds) {
                val views = RemoteViews(context.packageName, R.layout.widget_break_flip)

                val toggleIntent = Intent(context, BreakWidgetProvider::class.java).apply {
                    action = ACTION_WIDGET_TOGGLE
                }
                val togglePending = PendingIntent.getBroadcast(
                    context, 2001, toggleIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                )
                views.setOnClickPendingIntent(R.id.widget_btn_break, togglePending)

                val openAppIntent = Intent(context, MainActivity::class.java).apply {
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
                }
                val openAppPending = PendingIntent.getActivity(
                    context, 2002, openAppIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                )
                views.setOnClickPendingIntent(R.id.widget_timer_box, openAppPending)

                when (state.mode) {
                    "break" -> {
                        views.setInt(R.id.widget_root, "setBackgroundResource", R.drawable.bg_widget_break)
                        views.setInt(R.id.widget_btn_break, "setBackgroundResource", R.drawable.bg_widget_btn_break)
                        views.setTextViewText(R.id.widget_btn_text, "Back")
                        views.setTextColor(R.id.widget_btn_text, 0xFFBC8CFF.toInt())
                        views.setTextViewText(R.id.widget_tag, "ON BREAK")
                        views.setTextColor(R.id.widget_tag, 0xFFBC8CFF.toInt())

                        val breakStartMs = PresenceState.parseTimestampMs(state.breakStartedAt) ?: nowMs
                        val base = elapsedRealtime - maxOf(0L, nowMs - breakStartMs)
                        views.setViewVisibility(R.id.widget_chronometer, View.VISIBLE)
                        views.setViewVisibility(R.id.widget_idle_time, View.GONE)
                        views.setTextColor(R.id.widget_chronometer, 0xFFBC8CFF.toInt())
                        views.setChronometerCountDown(R.id.widget_chronometer, false)
                        views.setChronometer(R.id.widget_chronometer, base, "%s", true)
                    }
                    "working" -> {
                        views.setInt(R.id.widget_root, "setBackgroundResource", R.drawable.bg_widget_dark)
                        views.setInt(R.id.widget_btn_break, "setBackgroundResource", R.drawable.bg_widget_btn_dark)
                        views.setTextViewText(R.id.widget_btn_text, "Break")
                        views.setTextColor(R.id.widget_btn_text, 0xFFFFFFFF.toInt())

                        views.setViewVisibility(R.id.widget_chronometer, View.VISIBLE)
                        views.setViewVisibility(R.id.widget_idle_time, View.GONE)
                        views.setTextColor(R.id.widget_chronometer, 0xFFFFFFFF.toInt())

                        val dueMs = state.nextCheckInDue
                        if (dueMs != null && dueMs > nowMs) {
                            views.setTextViewText(R.id.widget_tag, "MIN : SEC")
                            views.setTextColor(R.id.widget_tag, 0xFF7C7C7C.toInt())
                            val base = elapsedRealtime + (dueMs - nowMs)
                            views.setChronometerCountDown(R.id.widget_chronometer, true)
                            views.setChronometer(R.id.widget_chronometer, base, "%s", true)
                        } else {
                            views.setTextViewText(R.id.widget_tag, "SESSION")
                            views.setTextColor(R.id.widget_tag, 0xFF7C7C7C.toInt())
                            val startMs = PresenceState.parseTimestampMs(state.startedAt) ?: nowMs
                            val base = elapsedRealtime - maxOf(0L, nowMs - startMs)
                            views.setChronometerCountDown(R.id.widget_chronometer, false)
                            views.setChronometer(R.id.widget_chronometer, base, "%s", true)
                        }
                    }
                    else -> {
                        views.setInt(R.id.widget_root, "setBackgroundResource", R.drawable.bg_widget_dark)
                        views.setInt(R.id.widget_btn_break, "setBackgroundResource", R.drawable.bg_widget_btn_dark)
                        views.setTextViewText(R.id.widget_btn_text, "Sync")
                        views.setTextColor(R.id.widget_btn_text, 0xFF8B949E.toInt())
                        views.setTextViewText(R.id.widget_tag, "NO SESSION")
                        views.setTextColor(R.id.widget_tag, 0xFF6E7681.toInt())
                        views.setChronometer(R.id.widget_chronometer, elapsedRealtime, null, false)
                        views.setViewVisibility(R.id.widget_chronometer, View.GONE)
                        views.setViewVisibility(R.id.widget_idle_time, View.VISIBLE)
                        views.setTextViewText(R.id.widget_idle_time, "--:--")
                    }
                }

                appWidgetManager.updateAppWidget(appWidgetId, views)
            }
        }
    }
}
