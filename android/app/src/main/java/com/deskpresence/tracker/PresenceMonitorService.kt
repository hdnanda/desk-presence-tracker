package com.deskpresence.tracker

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import androidx.core.app.NotificationCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

class PresenceMonitorService : Service() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val mainHandler = Handler(Looper.getMainLooper())
    private var reconnectAttempts = 0
    private var isForegroundStarted = false
    private var lastNotifiedSignature: String? = null

    private val sseListener = object : PresenceRepository.SseListener {
        override fun onState(state: PresenceState) {
            reconnectAttempts = 0
            onNewPresenceState(state)
        }

        override fun onStatus(status: String) {
            sendBroadcast(Intent(ACTION_STATE_UPDATED).setPackage(packageName).putExtra("status", status))
            if (status == "Reconnecting") {
                scheduleReconnect()
            }
        }
    }

    private val reconnectRunnable = Runnable {
        connectIfConfigured()
    }

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_TOGGLE_BREAK -> {
                ensureForeground(PresenceRepository.latestState)
                scope.launch {
                    val result = PresenceRepository.toggleBreak(this@PresenceMonitorService, "phone-widget")
                    result.onSuccess { updated ->
                        onNewPresenceState(updated)
                    }
                }
                return START_STICKY
            }
            ACTION_STOP -> {
                stopServiceCleanly()
                return START_NOT_STICKY
            }
        }

        val config = ConfigStore.load(this)
        if (!config.isConfigured) {
            stopServiceCleanly()
            return START_NOT_STICKY
        }

        ensureForeground(PresenceRepository.latestState)
        connectIfConfigured()
        return START_STICKY
    }

    private fun connectIfConfigured() {
        val config = ConfigStore.load(this)
        if (!config.isConfigured) {
            stopServiceCleanly()
            return
        }

        PresenceRepository.startSse(config = config, listener = sseListener)
    }

    private fun scheduleReconnect() {
        mainHandler.removeCallbacks(reconnectRunnable)
        reconnectAttempts++
        val delayMs = minOf(30_000L, 1_000L shl minOf(reconnectAttempts - 1, 4))
        mainHandler.postDelayed(reconnectRunnable, delayMs)
    }

    private fun onNewPresenceState(state: PresenceState) {
        if (state.mode == "idle") {
            lastNotifiedSignature = null
            stopServiceCleanly()
            return
        }

        val sig = "${state.mode}|${state.sessionId}|${state.startedAt}|${state.breakStartedAt}|${state.nextCheckInDue}"
        if (sig == lastNotifiedSignature && isForegroundStarted) {
            return
        }
        lastNotifiedSignature = sig

        BreakWidgetProvider.updateAllWidgets(this, state)
        sendBroadcast(Intent(ACTION_STATE_UPDATED).setPackage(packageName))

        ensureForeground(state)
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.notify(NOTIF_ID, buildNotification(state))
    }

    private fun ensureForeground(state: PresenceState) {
        val notification = buildNotification(state)
        if (!isForegroundStarted) {
            startForeground(NOTIF_ID, notification)
            isForegroundStarted = true
            lastNotifiedSignature = "${state.mode}|${state.sessionId}|${state.startedAt}|${state.breakStartedAt}|${state.nextCheckInDue}"
        }
    }

    private fun stopServiceCleanly() {
        mainHandler.removeCallbacks(reconnectRunnable)
        lastNotifiedSignature = null
        PresenceRepository.removeListener(sseListener)
        PresenceRepository.stopSse(clearListeners = false)
        BreakWidgetProvider.updateAllWidgets(this, PresenceState(mode = "idle"))
        sendBroadcast(Intent(ACTION_STATE_UPDATED).setPackage(packageName))
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE)
        } else {
            @Suppress("DEPRECATION")
            stopForeground(true)
        }
        isForegroundStarted = false
        stopSelf()
    }

    private fun buildNotification(state: PresenceState): Notification {
        val now = System.currentTimeMillis()
        val openAppIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val contentPending = PendingIntent.getActivity(
            this, 10, openAppIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val toggleIntent = Intent(this, PresenceMonitorService::class.java).apply {
            action = ACTION_TOGGLE_BREAK
        }
        val togglePending = PendingIntent.getService(
            this, 11, toggleIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val builder = NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notif_clock)
            .setContentIntent(contentPending)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setShowWhen(true)
            .setUsesChronometer(true)
            .setCategory(NotificationCompat.CATEGORY_STATUS)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)

        when (state.mode) {
            "break" -> {
                val startMs = PresenceState.parseTimestampMs(state.breakStartedAt) ?: now
                builder.setContentTitle("On Break")
                    .setContentText("Elapsed break time · Tap to open Flip Clock")
                    .setChronometerCountDown(false)
                    .setWhen(startMs)
                    .setColor(0xFFBC8CFF.toInt())
                    .addAction(0, "Back at Desk", togglePending)
            }
            "working" -> {
                val dueMs = state.nextCheckInDue
                if (dueMs != null && dueMs > now) {
                    builder.setContentTitle("Working · Next check-in")
                        .setContentText("Counting down to check-in")
                        .setChronometerCountDown(true)
                        .setWhen(dueMs)
                } else {
                    val startMs = PresenceState.parseTimestampMs(state.startedAt) ?: now
                    builder.setContentTitle("Working")
                        .setContentText("Desktop session elapsed")
                        .setChronometerCountDown(false)
                        .setWhen(startMs)
                }
                builder.setColor(0xFF2EA043.toInt())
                    .addAction(0, "Take Break", togglePending)
            }
            else -> {
                builder.setContentTitle("Desk Presence Sync")
                    .setContentText("Connecting to desktop...")
                    .setUsesChronometer(false)
            }
        }

        return builder.build()
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Desk Presence Status",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Live Working / On Break timer synced with desktop"
                setShowBadge(false)
            }
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            nm.createNotificationChannel(channel)
        }
    }

    override fun onDestroy() {
        mainHandler.removeCallbacks(reconnectRunnable)
        PresenceRepository.removeListener(sseListener)
        PresenceRepository.stopSse(clearListeners = false)
        scope.cancel()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    companion object {
        const val CHANNEL_ID = "desk_presence_live_channel"
        const val NOTIF_ID = 4041
        const val ACTION_TOGGLE_BREAK = "com.deskpresence.tracker.SERVICE_TOGGLE_BREAK"
        const val ACTION_STOP = "com.deskpresence.tracker.SERVICE_STOP"
        const val ACTION_STATE_UPDATED = "com.deskpresence.tracker.STATE_UPDATED"

        fun startOrUpdate(context: Context) {
            val config = ConfigStore.load(context)
            if (!config.isConfigured) return
            val intent = Intent(context, PresenceMonitorService::class.java)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
        }
    }
}
