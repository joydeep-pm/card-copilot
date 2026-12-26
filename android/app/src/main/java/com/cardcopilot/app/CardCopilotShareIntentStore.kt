package com.cardcopilot.app

import android.content.ClipData
import android.content.Intent

object CardCopilotShareIntentStore {
  private const val EXTRA_PROCESS_TEXT = "android.intent.extra.PROCESS_TEXT"

  data class DebugSnapshot(
    val pendingText: String?,
    val pendingTextLength: Int,
    val lastCaptureAction: String?,
    val lastCaptureSource: String?
  )

  @Volatile
  private var pendingSharedText: String? = null
  @Volatile
  private var lastCaptureAction: String? = null
  @Volatile
  private var lastCaptureSource: String? = null

  fun captureFromIntent(intent: Intent?) {
    if (intent == null) return
    val action = intent.action ?: return
    if (
      action != Intent.ACTION_SEND
      && action != Intent.ACTION_SEND_MULTIPLE
      && action != Intent.ACTION_PROCESS_TEXT
    ) return

    val (sharedText, source) = extractSharedText(intent, action)
    lastCaptureAction = action
    if (!sharedText.isNullOrEmpty()) {
      pendingSharedText = sharedText
      lastCaptureSource = source
    }
  }

  @Synchronized
  fun consumePendingText(): String? {
    val value = pendingSharedText?.trim()
    pendingSharedText = null
    return value?.takeIf { it.isNotEmpty() }
  }

  @Synchronized
  fun peekPendingText(): String? {
    return pendingSharedText?.trim()?.takeIf { it.isNotEmpty() }
  }

  @Synchronized
  fun debugSnapshot(): DebugSnapshot {
    val pending = peekPendingText()
    return DebugSnapshot(
      pendingText = pending,
      pendingTextLength = pending?.length ?: 0,
      lastCaptureAction = lastCaptureAction,
      lastCaptureSource = lastCaptureSource
    )
  }

  private fun extractSharedText(intent: Intent, action: String): Pair<String?, String?> {
    val candidates = mutableListOf<Pair<String, String>>()

    val directExtraText = intent.getStringExtra(Intent.EXTRA_TEXT)?.trim()
    if (!directExtraText.isNullOrEmpty()) {
      candidates += directExtraText to "extra_text"
    }

    val processText = intent.getCharSequenceExtra(EXTRA_PROCESS_TEXT)?.toString()?.trim()
    if (!processText.isNullOrEmpty()) {
      candidates += processText to "process_text"
    }

    if (action == Intent.ACTION_SEND_MULTIPLE) {
      val extraTextList = intent.getCharSequenceArrayListExtra(Intent.EXTRA_TEXT)
      extraTextList
        ?.mapNotNull { it?.toString()?.trim()?.takeIf(String::isNotEmpty) }
        ?.forEach { candidates += it to "extra_text_multiple" }
    }

    val clipTexts = extractClipDataTexts(intent.clipData)
    clipTexts.forEach { candidates += it to "clip_data" }

    val subjectText = intent.getStringExtra(Intent.EXTRA_SUBJECT)?.trim()
    if (!subjectText.isNullOrEmpty()) {
      candidates += subjectText to "extra_subject"
    }

    if (candidates.isEmpty()) return null to null

    val dedupedTexts = linkedSetOf<String>()
    for ((text, _) in candidates) {
      dedupedTexts += text
    }
    val combined = dedupedTexts.joinToString(separator = "\n").trim().takeIf { it.isNotEmpty() }
    val source = candidates.firstOrNull()?.second
    return combined to source
  }

  private fun extractClipDataTexts(clipData: ClipData?): List<String> {
    if (clipData == null || clipData.itemCount <= 0) return emptyList()
    val values = mutableListOf<String>()
    for (index in 0 until clipData.itemCount) {
      val item = clipData.getItemAt(index) ?: continue
      val text = item.text?.toString()?.trim()
      if (!text.isNullOrEmpty()) {
        values += text
      }
    }
    return values
  }
}
