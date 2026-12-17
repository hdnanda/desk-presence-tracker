package com.deskpresence.tracker

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PresenceModelsTest {

    @Test
    fun syncConfigValidationAndUrlBuilder() {
        val invalid = SyncConfig(enabled = true, firebaseUrl = "ftp://bad", firebaseSecret = "abc", syncId = "id1")
        assertFalse(invalid.isConfigured)

        val valid = SyncConfig(
            enabled = true,
            firebaseUrl = "https://example-rtdb.firebaseio.com/",
            firebaseSecret = "sec123",
            syncId = "my sync"
        )
        assertTrue(valid.isConfigured)
        assertEquals(
            "https://example-rtdb.firebaseio.com/presence/my%20sync.json?auth=sec123",
            PresenceRepository.buildEndpointUrl(valid)
        )

        val pastedFullUrl = SyncConfig(
            enabled = true,
            firebaseUrl = "https://example-rtdb.firebaseio.com/presence/desk-1.json?auth=mysecret",
            firebaseSecret = "",
            syncId = ""
        ).normalized()
        assertEquals("https://example-rtdb.firebaseio.com", pastedFullUrl.firebaseUrl)
        assertEquals("mysecret", pastedFullUrl.firebaseSecret)
        assertEquals("desk-1", pastedFullUrl.syncId)
    }

    @Test
    fun presenceStateParsesIsoAndNumericTimestamps() {
        val json = JSONObject(
            """
            {
              "mode": "break",
              "sessionId": "sess_1",
              "startedAt": "2026-12-17T06:00:00Z",
              "breakStartedAt": "2026-12-17T06:15:00Z",
              "pausedRemainingMs": 900000,
              "nextCheckInDue": 1797489000000,
              "updatedAt": 1797488500000,
              "updatedBy": "phone-widget"
            }
            """.trimIndent()
        )

        val state = PresenceState.fromJson(json)
        assertEquals("break", state.mode)
        assertEquals("sess_1", state.sessionId)
        assertEquals(900000L, state.pausedRemainingMs)
        assertEquals(1797489000000L, state.nextCheckInDue)
        assertEquals("phone-widget", state.updatedBy)
        assertNull(state.breakEndedAt)
    }
}
