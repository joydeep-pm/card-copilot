package com.cardcopilot.app

import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.Arguments

class CardCopilotShareIntentModule(
  reactContext: ReactApplicationContext
) : ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "CardCopilotShareIntent"

  @ReactMethod
  fun consumePendingShareText(promise: Promise) {
    promise.resolve(CardCopilotShareIntentStore.consumePendingText())
  }

  @ReactMethod
  fun consumePendingSharedText(promise: Promise) {
    consumePendingShareText(promise)
  }

  @ReactMethod
  fun getInitialSharedText(promise: Promise) {
    promise.resolve(CardCopilotShareIntentStore.peekPendingText())
  }

  @ReactMethod
  fun getRuntimeInfo(promise: Promise) {
    try {
      val snapshot = CardCopilotShareIntentStore.debugSnapshot()
      promise.resolve(
        Arguments.createMap().apply {
          putBoolean("available", true)
          putString("provider", "native_android")
          putBoolean("hasPendingText", !snapshot.pendingText.isNullOrBlank())
          putInt("pendingTextLength", snapshot.pendingTextLength)
          putString("lastCaptureAction", snapshot.lastCaptureAction)
          putString("lastCaptureSource", snapshot.lastCaptureSource)
          putBoolean("supportsSendMultiple", true)
          putBoolean("supportsProcessText", true)
          putBoolean("supportsClipData", true)
          putBoolean("supportsSubjectFallback", true)
          putString(
            "detail",
            if (snapshot.pendingText.isNullOrBlank()) {
              "Native share-intent bridge is available."
            } else {
              "Native share-intent bridge has pending shared text."
            }
          )
        }
      )
    } catch (error: Throwable) {
      promise.reject("E_SHARE_RUNTIME_INFO", error.message, error)
    }
  }
}
