package com.deskpresence.tracker

import android.Manifest
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.LayoutInflater
import android.view.View
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

class MainActivity : AppCompatActivity() {

    private val uiScope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private val mainHandler = Handler(Looper.getMainLooper())

    private lateinit var statusPill: LinearLayout
    private lateinit var statusDot: View
    private lateinit var statusLabel: TextView
    private lateinit var syncBadgeBtn: TextView
    private lateinit var subtextLabel: TextView
    private lateinit var flipMin: FlipCardView
    private lateinit var flipSec: FlipCardView
    private lateinit var btnPrimaryAction: Button
    private lateinit var btnEndSession: Button

    private var currentState: PresenceState = PresenceState()

    private val tickRunnable = object : Runnable {
        override fun run() {
            updateTimerDigits()
            mainHandler.postDelayed(this, 1000L)
        }
    }

    private val idlePollRunnable = object : Runnable {
        override fun run() {
            val cfg = ConfigStore.load(this@MainActivity)
            if (cfg.isConfigured && currentState.mode == "idle" && !PresenceRepository.isSseActiveFor(cfg)) {
                refreshFromRemoteAndConnect()
                mainHandler.postDelayed(this, 15000L)
            }
        }
    }

    private val activitySseListener = object : PresenceRepository.SseListener {
        override fun onState(state: PresenceState) {
            runOnUiThread {
                currentState = state
                BreakWidgetProvider.updateAllWidgets(this@MainActivity, state)
                if (state.mode == "working" || state.mode == "break") {
                    PresenceMonitorService.startOrUpdate(this@MainActivity)
                }
                renderUi()
            }
        }

        override fun onStatus(status: String) {
            runOnUiThread { renderUi() }
        }
    }

    private val stateReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            currentState = PresenceRepository.latestState
            renderUi()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        statusPill = findViewById(R.id.status_pill)
        statusDot = findViewById(R.id.status_dot)
        statusLabel = findViewById(R.id.status_label)
        syncBadgeBtn = findViewById(R.id.btn_sync_badge)
        subtextLabel = findViewById(R.id.timer_subtext)
        flipMin = findViewById(R.id.flip_min)
        flipSec = findViewById(R.id.flip_sec)
        btnPrimaryAction = findViewById(R.id.btn_primary_action)
        btnEndSession = findViewById(R.id.btn_end_session)

        flipMin.setTag("MIN")
        flipSec.setTag("SEC")

        syncBadgeBtn.setOnClickListener { showSyncConfigDialog() }
        statusPill.setOnClickListener { refreshFromRemoteAndConnect() }
        btnPrimaryAction.setOnClickListener { handlePrimaryButtonClick() }
        btnEndSession.setOnClickListener { confirmAndEndSession() }

        requestNotificationPermissionIfNeeded()

        val cfg = ConfigStore.load(this)
        if (!cfg.isConfigured) {
            showSyncConfigDialog()
        }
    }

    override fun onStart() {
        super.onStart()
        val filter = IntentFilter(PresenceMonitorService.ACTION_STATE_UPDATED)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(stateReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
        } else {
            @Suppress("DEPRECATION")
            registerReceiver(stateReceiver, filter)
        }
        refreshFromRemoteAndConnect()
        mainHandler.post(tickRunnable)
    }

    override fun onStop() {
        mainHandler.removeCallbacks(tickRunnable)
        mainHandler.removeCallbacks(idlePollRunnable)
        PresenceRepository.removeListener(activitySseListener)
        if (currentState.mode == "idle") {
            PresenceRepository.stopSse(clearListeners = false)
        }
        try {
            unregisterReceiver(stateReceiver)
        } catch (_: Exception) {
        }
        super.onStop()
    }

    override fun onDestroy() {
        uiScope.cancel()
        super.onDestroy()
    }

    private fun refreshFromRemoteAndConnect() {
        val cfg = ConfigStore.load(this)
        if (!cfg.isConfigured) {
            currentState = PresenceState(mode = "idle")
            renderUi()
            return
        }

        // Open/reuse single passive SSE stream while foregrounded — zero polling HTTP chatter
        PresenceRepository.startSse(config = cfg, listener = activitySseListener)
    }

    private fun handlePrimaryButtonClick() {
        val cfg = ConfigStore.load(this)
        if (!cfg.isConfigured) {
            showSyncConfigDialog()
            return
        }

        btnPrimaryAction.isEnabled = false
        uiScope.launch {
            val result = PresenceRepository.toggleBreak(this@MainActivity, "mobile-web")
            result.onSuccess { updated ->
                currentState = updated
                BreakWidgetProvider.updateAllWidgets(this@MainActivity, updated)
                PresenceMonitorService.startOrUpdate(this@MainActivity)
                renderUi()
            }.onFailure { err ->
                Toast.makeText(this@MainActivity, err.message ?: "Toggle failed", Toast.LENGTH_SHORT).show()
                renderUi()
            }
        }
    }

    private fun confirmAndEndSession() {
        val mode = currentState.mode
        if (mode != "working" && mode != "break") return

        AlertDialog.Builder(this, R.style.Theme_DeskPresence_Dialog)
            .setTitle("End Session")
            .setMessage("End the active desktop tracking session and save today's log?")
            .setNegativeButton("Cancel", null)
            .setPositiveButton("End Session") { _, _ ->
                btnEndSession.isEnabled = false
                btnPrimaryAction.isEnabled = false
                uiScope.launch {
                    val result = PresenceRepository.endSession(this@MainActivity, "mobile-web")
                    result.onSuccess { idle ->
                        currentState = idle
                        BreakWidgetProvider.updateAllWidgets(this@MainActivity, idle, force = true)
                        startService(
                            Intent(this@MainActivity, PresenceMonitorService::class.java).apply {
                                action = PresenceMonitorService.ACTION_STOP
                            }
                        )
                        renderUi()
                        Toast.makeText(this@MainActivity, "Session ended", Toast.LENGTH_SHORT).show()
                    }.onFailure { err ->
                        Toast.makeText(this@MainActivity, err.message ?: "Failed to end session", Toast.LENGTH_SHORT).show()
                        renderUi()
                    }
                }
            }
            .show()
    }

    private fun renderUi() {
        val cfg = ConfigStore.load(this)
        if (!cfg.isConfigured) {
            syncBadgeBtn.text = "Setup Sync"
            syncBadgeBtn.setTextColor(0xFFF85149.toInt())
        } else {
            val statusText = PresenceRepository.syncStatus
            syncBadgeBtn.text = if (statusText == "Disconnected" && (currentState.mode == "idle")) "Configured" else statusText
            syncBadgeBtn.setTextColor(0xFFC4C4C4.toInt())
        }

        val mode = currentState.mode
        val isBreak = mode == "break"

        flipMin.setBreakMode(isBreak)
        flipSec.setBreakMode(isBreak)

        when (mode) {
            "working" -> {
                statusPill.setBackgroundResource(R.drawable.bg_pill_working)
                statusDot.setBackgroundResource(R.drawable.dot_working)
                statusLabel.text = "Working"
                statusLabel.setTextColor(0xFF3FB950.toInt())

                val dueMs = currentState.nextCheckInDue
                val nowMs = System.currentTimeMillis()
                subtextLabel.text = if (dueMs != null && dueMs > nowMs) "NEXT CHECK-IN IN" else "SESSION ELAPSED"
                subtextLabel.setTextColor(0xFF7D7D7D.toInt())

                btnPrimaryAction.isEnabled = true
                btnPrimaryAction.text = "Take Break"
                btnPrimaryAction.setBackgroundResource(R.drawable.bg_btn_break_outline)
                btnPrimaryAction.setTextColor(0xFFFFFFFF.toInt())
            }
            "break" -> {
                statusPill.setBackgroundResource(R.drawable.bg_pill_break)
                statusDot.setBackgroundResource(R.drawable.dot_break)
                statusLabel.text = "On Break"
                statusLabel.setTextColor(0xFFBC8CFF.toInt())

                subtextLabel.text = "ON BREAK"
                subtextLabel.setTextColor(0xFFBC8CFF.toInt())

                btnPrimaryAction.isEnabled = true
                btnPrimaryAction.text = "Back at Desk"
                btnPrimaryAction.setBackgroundResource(R.drawable.bg_btn_break_filled)
                btnPrimaryAction.setTextColor(0xFF0D1117.toInt())
            }
            else -> {
                statusPill.setBackgroundResource(R.drawable.bg_pill_idle)
                statusDot.setBackgroundResource(R.drawable.dot_idle)
                statusLabel.text = "No Active Session"
                statusLabel.setTextColor(0xFF8B949E.toInt())

                subtextLabel.text = "DESKTOP IDLE"
                subtextLabel.setTextColor(0xFF7D7D7D.toInt())

                btnPrimaryAction.isEnabled = false
                btnPrimaryAction.text = "Waiting for Desktop Session"
                btnPrimaryAction.setBackgroundResource(R.drawable.bg_btn_disabled)
                btnPrimaryAction.setTextColor(0xFF6E7681.toInt())
            }
        }

        btnEndSession.visibility = if (mode == "working" || mode == "break") View.VISIBLE else View.GONE
        btnEndSession.isEnabled = (mode == "working" || mode == "break")

        updateTimerDigits()
    }

    private fun updateTimerDigits() {
        val mode = currentState.mode
        if (mode == "idle") {
            flipMin.setValue("--")
            flipSec.setValue("--")
            return
        }

        val nowMs = System.currentTimeMillis()
        val totalSecs: Long = if (mode == "break") {
            val startMs = PresenceState.parseTimestampMs(currentState.breakStartedAt) ?: nowMs
            maxOf(0L, (nowMs - startMs) / 1000L)
        } else {
            val dueMs = currentState.nextCheckInDue
            if (dueMs != null && dueMs > nowMs) {
                (dueMs - nowMs + 999L) / 1000L
            } else {
                val startMs = PresenceState.parseTimestampMs(currentState.startedAt) ?: nowMs
                maxOf(0L, (nowMs - startMs) / 1000L)
            }
        }

        val mins = totalSecs / 60L
        val secs = totalSecs % 60L
        flipMin.setValue(mins.toString().padStart(2, '0'))
        flipSec.setValue(secs.toString().padStart(2, '0'))
    }

    private fun showSyncConfigDialog() {
        val dialogView = LayoutInflater.from(this).inflate(R.layout.dialog_sync_config, null)
        val cbEnabled = dialogView.findViewById<CheckBox>(R.id.cb_sync_enabled)
        val etUrl = dialogView.findViewById<EditText>(R.id.et_firebase_url)
        val etSecret = dialogView.findViewById<EditText>(R.id.et_firebase_secret)
        val cbShowSecret = dialogView.findViewById<CheckBox>(R.id.cb_show_secret)
        val etSyncId = dialogView.findViewById<EditText>(R.id.et_sync_id)
        val tvTestStatus = dialogView.findViewById<TextView>(R.id.tv_test_status)
        val btnTest = dialogView.findViewById<Button>(R.id.btn_test_connection)
        val tvAppVersion = dialogView.findViewById<TextView>(R.id.tv_app_version)

        val versionName = runCatching {
            @Suppress("DEPRECATION")
            packageManager.getPackageInfo(packageName, 0).versionName
        }.getOrNull() ?: "v27"
        tvAppVersion.text = "Version $versionName"

        val existing = ConfigStore.load(this)
        cbEnabled.isChecked = if (existing.firebaseUrl.isBlank()) true else existing.enabled
        etUrl.setText(existing.firebaseUrl)
        etSecret.setText(existing.firebaseSecret)
        etSyncId.setText(existing.syncId)

        cbShowSecret.setOnCheckedChangeListener { _, isChecked ->
            val sel = etSecret.selectionEnd.coerceAtLeast(0)
            etSecret.inputType = if (isChecked) {
                android.text.InputType.TYPE_CLASS_TEXT or android.text.InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD
            } else {
                android.text.InputType.TYPE_CLASS_TEXT or android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD
            }
            etSecret.setSelection(sel.coerceAtMost(etSecret.text?.length ?: 0))
        }

        btnTest.setOnClickListener {
            val draft = SyncConfig(
                enabled = true,
                firebaseUrl = etUrl.text.toString(),
                firebaseSecret = etSecret.text.toString(),
                syncId = etSyncId.text.toString()
            ).normalized()
            etUrl.setText(draft.firebaseUrl)
            etSecret.setText(draft.firebaseSecret)
            etSyncId.setText(draft.syncId)

            tvTestStatus.setTextColor(0xFF9E9E9E.toInt())
            tvTestStatus.text = "Testing..."
            uiScope.launch {
                val res = PresenceRepository.fetchState(draft)
                res.onSuccess { st ->
                    tvTestStatus.setTextColor(0xFF3FB950.toInt())
                    tvTestStatus.text = "Connected (mode: ${st.mode})"
                }.onFailure { err ->
                    tvTestStatus.setTextColor(0xFFF85149.toInt())
                    val msg = err.message ?: "Failed"
                    tvTestStatus.text = if (msg.contains("401")) {
                        "$msg (check Auth Secret / no extra spaces)"
                    } else {
                        msg
                    }
                }
            }
        }

        AlertDialog.Builder(this, R.style.Theme_DeskPresence_Dialog)
            .setTitle("Firebase Break Sync")
            .setView(dialogView)
            .setNegativeButton("Cancel", null)
            .setPositiveButton("Save") { _, _ ->
                val saved = SyncConfig(
                    enabled = cbEnabled.isChecked,
                    firebaseUrl = etUrl.text.toString(),
                    firebaseSecret = etSecret.text.toString(),
                    syncId = etSyncId.text.toString()
                ).normalized()
                ConfigStore.save(this, saved)
                refreshFromRemoteAndConnect()
            }
            .show()
    }

    private fun requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED
            ) {
                ActivityCompat.requestPermissions(this, arrayOf(Manifest.permission.POST_NOTIFICATIONS), 101)
            }
        }
    }
}
