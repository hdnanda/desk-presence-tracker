package com.deskpresence.tracker

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.sse.EventSource
import okhttp3.sse.EventSourceListener
import okhttp3.sse.EventSources
import org.json.JSONObject
import java.net.URLEncoder
import java.time.Instant
import java.util.concurrent.CopyOnWriteArraySet
import java.util.concurrent.TimeUnit

object PresenceRepository {
    interface SseListener {
        fun onState(state: PresenceState)
        fun onStatus(status: String)
    }

    private val jsonMediaType = "application/json; charset=utf-8".toMediaType()

    private val restClient: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(15, TimeUnit.SECONDS)
        .writeTimeout(15, TimeUnit.SECONDS)
        .build()

    private val sseClient: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .build()

    @Volatile
    var latestState: PresenceState = PresenceState()
        private set

    @Volatile
    var syncStatus: String = "Disconnected"
        private set

    private var activeNodeJson: JSONObject? = null
    @Volatile
    private var activeEventSource: EventSource? = null
    @Volatile
    private var activeUrl: String? = null
    private val listeners = CopyOnWriteArraySet<SseListener>()

    fun buildEndpointUrl(config: SyncConfig): String? {
        val base = config.firebaseUrl.trim().trimEnd('/')
        val syncId = config.syncId.trim()
        if (base.isEmpty() || syncId.isEmpty()) return null
        val encodedId = URLEncoder.encode(syncId, "UTF-8").replace("+", "%20")
        val auth = if (config.firebaseSecret.isNotEmpty()) {
            "?auth=${URLEncoder.encode(config.firebaseSecret, "UTF-8")}"
        } else {
            ""
        }
        return "$base/presence/$encodedId.json$auth"
    }

    suspend fun fetchState(config: SyncConfig): Result<PresenceState> = withContext(Dispatchers.IO) {
        val url = buildEndpointUrl(config)
            ?: return@withContext Result.failure(IllegalArgumentException("Firebase URL and Sync ID are required"))
        runCatching {
            val req = Request.Builder()
                .url(url)
                .header("Accept", "application/json")
                .get()
                .build()
            restClient.newCall(req).execute().use { res ->
                val body = res.body?.string().orEmpty()
                if (!res.isSuccessful) {
                    throw IllegalStateException("HTTP ${res.code}: $body")
                }
                val parsedJson = if (body.isBlank() || body.trim() == "null") null else JSONObject(body)
                activeNodeJson = parsedJson
                val parsed = PresenceState.fromJson(parsedJson)
                latestState = parsed
                parsed
            }
        }
    }

    suspend fun toggleBreak(
        context: Context,
        actor: String = "phone-widget"
    ): Result<PresenceState> = withContext(Dispatchers.IO) {
        val config = ConfigStore.load(context)
        if (!config.isConfigured) {
            return@withContext Result.failure(IllegalStateException("Sync not configured"))
        }
        val url = buildEndpointUrl(config)
            ?: return@withContext Result.failure(IllegalStateException("Invalid sync endpoint"))

        // Always confirm fresh state before toggling so widget taps never toggle stale state
        val fresh = fetchState(config).getOrElse { latestState }
        if (fresh.mode != "working" && fresh.mode != "break") {
            return@withContext Result.failure(IllegalStateException("No active desktop session"))
        }

        val nowMs = System.currentTimeMillis()
        val nowIso = Instant.ofEpochMilli(nowMs).toString()
        val patch = JSONObject()

        if (fresh.mode == "working") {
            val remaining = fresh.nextCheckInDue?.let { maxOf(0L, it - nowMs) } ?: fresh.pausedRemainingMs
            patch.put("mode", "break")
            patch.put("breakStartedAt", nowIso)
            patch.put("breakEndedAt", JSONObject.NULL)
            if (remaining != null) {
                patch.put("pausedRemainingMs", remaining)
            }
            patch.put("updatedAt", nowMs)
            patch.put("updatedBy", actor)
        } else {
            patch.put("mode", "working")
            patch.put("breakEndedAt", nowIso)
            patch.put("breakStartedAt", JSONObject.NULL)
            val remaining = fresh.pausedRemainingMs
            if (remaining != null && remaining > 0L) {
                patch.put("nextCheckInDue", nowMs + remaining)
            }
            patch.put("pausedRemainingMs", JSONObject.NULL)
            patch.put("updatedAt", nowMs)
            patch.put("updatedBy", actor)
        }

        runCatching {
            val req = Request.Builder()
                .url(url)
                .header("Accept", "application/json")
                .patch(patch.toString().toRequestBody(jsonMediaType))
                .build()
            restClient.newCall(req).execute().use { res ->
                val body = res.body?.string().orEmpty()
                if (!res.isSuccessful) {
                    throw IllegalStateException("PATCH HTTP ${res.code}: $body")
                }
                val merged = if (body.isNotBlank() && body.trim() != "null") {
                    JSONObject(body)
                } else {
                    applyPatchToLocal(patch)
                }
                activeNodeJson = merged
                val updated = PresenceState.fromJson(merged)
                latestState = updated
                updated
            }
        }
    }

    suspend fun endSession(
        context: Context,
        actor: String = "mobile-web"
    ): Result<PresenceState> = withContext(Dispatchers.IO) {
        val config = ConfigStore.load(context)
        if (!config.isConfigured) {
            return@withContext Result.failure(IllegalStateException("Sync not configured"))
        }
        val url = buildEndpointUrl(config)
            ?: return@withContext Result.failure(IllegalStateException("Invalid sync endpoint"))

        val nowMs = System.currentTimeMillis()
        val nowIso = Instant.ofEpochMilli(nowMs).toString()
        val patch = JSONObject().apply {
            put("mode", "idle")
            put("sessionId", JSONObject.NULL)
            put("startedAt", JSONObject.NULL)
            put("breakStartedAt", JSONObject.NULL)
            put("breakEndedAt", nowIso)
            put("pausedRemainingMs", JSONObject.NULL)
            put("nextCheckInDue", JSONObject.NULL)
            put("updatedAt", nowMs)
            put("updatedBy", actor)
        }

        runCatching {
            val req = Request.Builder()
                .url(url)
                .header("Accept", "application/json")
                .patch(patch.toString().toRequestBody(jsonMediaType))
                .build()
            restClient.newCall(req).execute().use { res ->
                val body = res.body?.string().orEmpty()
                if (!res.isSuccessful) {
                    throw IllegalStateException("PATCH HTTP ${res.code}: $body")
                }
                val idleState = PresenceState(mode = "idle", updatedAt = nowMs, updatedBy = actor)
                activeNodeJson = JSONObject().put("mode", "idle").put("updatedAt", nowMs).put("updatedBy", actor)
                latestState = idleState
                idleState
            }
        }
    }

    fun isSseActiveFor(config: SyncConfig): Boolean {
        val url = buildEndpointUrl(config) ?: return false
        return activeEventSource != null && activeUrl == url && (syncStatus == "Synced" || syncStatus == "Connecting")
    }

    fun addListener(listener: SseListener) {
        listeners.add(listener)
    }

    fun removeListener(listener: SseListener) {
        listeners.remove(listener)
    }

    fun startSse(config: SyncConfig, listener: SseListener? = null) {
        if (listener != null) {
            listeners.add(listener)
        }
        val url = buildEndpointUrl(config) ?: return

        // Reuse existing healthy SSE stream instead of tearing down and re-fetching put snapshot
        if (activeEventSource != null && activeUrl == url && (syncStatus == "Synced" || syncStatus == "Connecting")) {
            listener?.onStatus(syncStatus)
            listener?.onState(latestState)
            return
        }

        stopSse(clearListeners = false)
        activeUrl = url
        syncStatus = "Connecting"
        listeners.forEach { it.onStatus("Connecting") }

        val req = Request.Builder()
            .url(url)
            .header("Accept", "text/event-stream")
            .build()

        lateinit var createdSource: EventSource
        createdSource = EventSources.createFactory(sseClient).newEventSource(
            req,
            object : EventSourceListener() {
                override fun onOpen(eventSource: EventSource, response: Response) {
                    if (eventSource !== activeEventSource) return
                    if (syncStatus != "Synced") {
                        syncStatus = "Synced"
                        listeners.forEach { it.onStatus("Synced") }
                    }
                }

                override fun onEvent(eventSource: EventSource, id: String?, type: String?, data: String) {
                    if (eventSource !== activeEventSource) return
                    if (type == "keep-alive" || data.isBlank() || data.trim() == "null") {
                        if (syncStatus != "Synced") {
                            syncStatus = "Synced"
                            listeners.forEach { it.onStatus("Synced") }
                        }
                        return
                    }
                    try {
                        val wrapper = JSONObject(data)
                        val path = wrapper.optString("path", "/")
                        val payloadData = wrapper.opt("data")
                        when (type) {
                            "put" -> applyPut(path, payloadData)
                            "patch" -> applyPatch(path, payloadData as? JSONObject)
                        }
                        val nextState = PresenceState.fromJson(activeNodeJson)
                        val changed = hasMeaningfulChange(latestState, nextState)
                        latestState = nextState
                        val statusChanged = syncStatus != "Synced"
                        syncStatus = "Synced"
                        if (statusChanged) {
                            listeners.forEach { it.onStatus("Synced") }
                        }
                        if (changed || type == "put") {
                            listeners.forEach { it.onState(nextState) }
                        }
                    } catch (_: Exception) {
                    }
                }

                override fun onFailure(eventSource: EventSource, t: Throwable?, response: Response?) {
                    // Crucial guard: ignore callbacks from superseded/cancelled EventSources
                    if (eventSource !== activeEventSource) return
                    activeEventSource = null
                    activeUrl = null
                    syncStatus = "Reconnecting"
                    listeners.forEach { it.onStatus("Reconnecting") }
                }

                override fun onClosed(eventSource: EventSource) {
                    if (eventSource !== activeEventSource) return
                    activeEventSource = null
                    activeUrl = null
                    syncStatus = "Disconnected"
                    listeners.forEach { it.onStatus("Disconnected") }
                }
            }
        )
        activeEventSource = createdSource
    }

    fun stopSse(clearListeners: Boolean = true) {
        val prev = activeEventSource
        activeEventSource = null
        activeUrl = null
        prev?.cancel()
        syncStatus = "Disconnected"
        if (clearListeners) {
            listeners.clear()
        }
    }

    private fun hasMeaningfulChange(prev: PresenceState, next: PresenceState): Boolean {
        return prev.mode != next.mode ||
            prev.sessionId != next.sessionId ||
            prev.startedAt != next.startedAt ||
            prev.breakStartedAt != next.breakStartedAt ||
            prev.nextCheckInDue != next.nextCheckInDue
    }

    @Synchronized
    private fun applyPut(path: String, data: Any?) {
        val clean = path.trim('/')
        if (clean.isEmpty()) {
            activeNodeJson = data as? JSONObject
            return
        }
        val root = activeNodeJson ?: JSONObject().also { activeNodeJson = it }
        if (data == null || data == JSONObject.NULL) {
            root.remove(clean)
        } else {
            root.put(clean, data)
        }
    }

    @Synchronized
    private fun applyPatch(path: String, patchData: JSONObject?) {
        if (patchData == null) return
        var target = activeNodeJson ?: JSONObject().also { activeNodeJson = it }
        val clean = path.trim('/')
        if (clean.isNotEmpty()) {
            val child = target.optJSONObject(clean) ?: JSONObject().also { target.put(clean, it) }
            target = child
        }
        val keys = patchData.keys()
        while (keys.hasNext()) {
            val k = keys.next()
            val v = patchData.opt(k)
            if (v == null || v == JSONObject.NULL) {
                target.remove(k)
            } else {
                target.put(k, v)
            }
        }
    }

    @Synchronized
    private fun applyPatchToLocal(patchData: JSONObject): JSONObject {
        val root = activeNodeJson ?: JSONObject()
        applyPatch("/", patchData)
        return root
    }
}
