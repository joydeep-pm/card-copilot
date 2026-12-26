package com.cardcopilot.app

import android.content.Context
import android.content.Intent
import android.provider.Telephony
import org.json.JSONArray
import org.json.JSONObject

object CardCopilotSmsCaptureStore {
  private const val PREFS_NAME = "cardcopilot_sms_capture_store"
  private const val KEY_QUEUE = "captured_sms_events"
  private const val MAX_EVENTS = 200

  data class CapturedSmsEvent(
    val id: String,
    val sender: String,
    val body: String,
    val receivedAtMs: Long
  )

  @Synchronized
  fun appendFromIntent(context: Context, intent: Intent?) {
    if (intent == null || intent.action != Telephony.Sms.Intents.SMS_RECEIVED_ACTION) return

    val messages = try {
      Telephony.Sms.Intents.getMessagesFromIntent(intent)
    } catch (_: Throwable) {
      emptyArray()
    }
    if (messages.isEmpty()) return

    val current = loadQueue(context)
    val seenIds = current.mapTo(mutableSetOf()) { it.id }

    for (message in messages) {
      val sender = message.displayOriginatingAddress?.trim().orEmpty()
      val body = message.displayMessageBody?.replace("\\s+".toRegex(), " ")?.trim().orEmpty()
      if (sender.isBlank() || body.isBlank()) continue

      val receivedAtMs = message.timestampMillis.takeIf { it > 0 } ?: System.currentTimeMillis()
      val id = "sms_rx_${receivedAtMs}_${sender.uppercase()}"
      if (seenIds.contains(id)) continue
      seenIds.add(id)
      current.add(
        0,
        CapturedSmsEvent(
          id = id,
          sender = sender,
          body = body,
          receivedAtMs = receivedAtMs
        )
      )
    }

    persistQueue(context, current.take(MAX_EVENTS))
  }

  @Synchronized
  fun consumeCapturedEvents(context: Context, limit: Int = MAX_EVENTS): Pair<List<CapturedSmsEvent>, Int> {
    val current = loadQueue(context)
    if (current.isEmpty()) return emptyList<CapturedSmsEvent>() to 0

    val takeCount = limit.coerceIn(1, MAX_EVENTS)
    val consumed = current.take(takeCount)
    val remaining = current.drop(takeCount)
    persistQueue(context, remaining)
    return consumed to remaining.size
  }

  @Synchronized
  fun backlogCount(context: Context): Int = loadQueue(context).size

  private fun loadQueue(context: Context): MutableList<CapturedSmsEvent> {
    val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    val raw = prefs.getString(KEY_QUEUE, null) ?: return mutableListOf()

    return try {
      val parsed = JSONArray(raw)
      MutableList(parsed.length()) { index ->
        parsed.optJSONObject(index)?.toCapturedEventOrNull()
      }.filterNotNull().toMutableList()
    } catch (_: Throwable) {
      mutableListOf()
    }
  }

  private fun persistQueue(context: Context, events: List<CapturedSmsEvent>) {
    val payload = JSONArray()
    events.forEach { event ->
      payload.put(
        JSONObject().apply {
          put("id", event.id)
          put("sender", event.sender)
          put("body", event.body)
          put("receivedAtMs", event.receivedAtMs)
        }
      )
    }
    context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
      .edit()
      .putString(KEY_QUEUE, payload.toString())
      .apply()
  }

  private fun JSONObject.toCapturedEventOrNull(): CapturedSmsEvent? {
    val id = optString("id", "").trim()
    val sender = optString("sender", "").trim()
    val body = optString("body", "").trim()
    val receivedAtMs = optLong("receivedAtMs", 0L)
    if (id.isBlank() || sender.isBlank() || body.isBlank() || receivedAtMs <= 0L) return null
    return CapturedSmsEvent(id, sender, body, receivedAtMs)
  }
}
