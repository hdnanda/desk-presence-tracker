package com.deskpresence.tracker

import android.content.Context
import org.json.JSONObject
import java.time.Instant

data class SyncConfig(
    val enabled: Boolean,
    val firebaseUrl: String,
    val firebaseSecret: String,
    val syncId: String
) {
    val isConfigured: Boolean
        get() = enabled &&
            (firebaseUrl.startsWith("https://", ignoreCase = true) ||
                firebaseUrl.startsWith("http://", ignoreCase = true)) &&
            syncId.isNotBlank()

    fun normalized(): SyncConfig {
        var url = firebaseUrl.trim()
        var secret = firebaseSecret.trim()
        var id = syncId.trim()

        // Allow pasting full Firebase REST endpoint like https://...app/presence/<id>.json?auth=<secret>
        val queryIdx = url.indexOf('?')
        if (queryIdx != -1) {
            val query = url.substring(queryIdx + 1)
            url = url.substring(0, queryIdx)
            query.split('&').forEach { pair ->
                val eqIdx = pair.indexOf('=')
                if (eqIdx > 0 && pair.substring(0, eqIdx) == "auth" && secret.isEmpty()) {
                    secret = java.net.URLDecoder.decode(pair.substring(eqIdx + 1), "UTF-8").trim()
                }
            }
        }

        val presenceIdx = url.indexOf("/presence/", ignoreCase = true)
        if (presenceIdx != -1) {
            val tail = url.substring(presenceIdx + "/presence/".length).removeSuffix(".json").trim('/')
            url = url.substring(0, presenceIdx)
            if (id.isEmpty() && tail.isNotEmpty()) {
                id = java.net.URLDecoder.decode(tail, "UTF-8").trim()
            }
        }

        return SyncConfig(
            enabled = enabled,
            firebaseUrl = url.trim().trimEnd('/'),
            firebaseSecret = secret,
            syncId = id
        )
    }
}

data class PresenceState(
    val mode: String = "idle", // "idle" | "working" | "break"
    val sessionId: String? = null,
    val startedAt: String? = null,
    val breakStartedAt: String? = null,
    val breakEndedAt: String? = null,
    val pausedRemainingMs: Long? = null,
    val nextCheckInDue: Long? = null,
    val updatedAt: Long = 0L,
    val updatedBy: String = ""
) {
    companion object {
        fun parseTimestampMs(raw: Any?): Long? {
            return when (raw) {
                is Number -> raw.toLong()
                is String -> {
                    val trimmed = raw.trim()
                    if (trimmed.isEmpty()) null
                    else trimmed.toLongOrNull() ?: runCatching { Instant.parse(trimmed).toEpochMilli() }.getOrNull()
                }
                else -> null
            }
        }

        fun fromJson(obj: JSONObject?): PresenceState {
            if (obj == null) return PresenceState()
            val modeVal = obj.optString("mode", "idle").ifBlank { "idle" }
            val pausedVal = if (obj.has("pausedRemainingMs") && !obj.isNull("pausedRemainingMs")) {
                parseTimestampMs(obj.opt("pausedRemainingMs"))
            } else null
            val dueVal = if (obj.has("nextCheckInDue") && !obj.isNull("nextCheckInDue")) {
                parseTimestampMs(obj.opt("nextCheckInDue"))
            } else null
            val updatedVal = parseTimestampMs(obj.opt("updatedAt")) ?: 0L

            return PresenceState(
                mode = modeVal,
                sessionId = if (obj.isNull("sessionId")) null else obj.optString("sessionId", "").ifBlank { null },
                startedAt = if (obj.isNull("startedAt")) null else obj.optString("startedAt", "").ifBlank { null },
                breakStartedAt = if (obj.isNull("breakStartedAt")) null else obj.optString("breakStartedAt", "").ifBlank { null },
                breakEndedAt = if (obj.isNull("breakEndedAt")) null else obj.optString("breakEndedAt", "").ifBlank { null },
                pausedRemainingMs = pausedVal,
                nextCheckInDue = dueVal,
                updatedAt = updatedVal,
                updatedBy = if (obj.isNull("updatedBy")) "" else obj.optString("updatedBy", "")
            )
        }
    }
}

object ConfigStore {
    private const val PREFS = "desk_presence_sync_prefs"
    private const val KEY_ENABLED = "syncEnabled"
    private const val KEY_URL = "firebaseUrl"
    private const val KEY_SECRET = "firebaseSecret"
    private const val KEY_SYNC_ID = "syncId"

    fun load(context: Context): SyncConfig {
        val sp = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        return SyncConfig(
            enabled = sp.getBoolean(KEY_ENABLED, false),
            firebaseUrl = (sp.getString(KEY_URL, "") ?: "").trim().trimEnd('/'),
            firebaseSecret = (sp.getString(KEY_SECRET, "") ?: "").trim(),
            syncId = (sp.getString(KEY_SYNC_ID, "") ?: "").trim()
        )
    }

    fun save(context: Context, config: SyncConfig) {
        val sp = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        sp.edit()
            .putBoolean(KEY_ENABLED, config.enabled)
            .putString(KEY_URL, config.firebaseUrl.trim().trimEnd('/'))
            .putString(KEY_SECRET, config.firebaseSecret.trim())
            .putString(KEY_SYNC_ID, config.syncId.trim())
            .apply()
    }
}
