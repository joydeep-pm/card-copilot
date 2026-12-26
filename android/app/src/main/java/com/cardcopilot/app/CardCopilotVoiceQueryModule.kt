package com.cardcopilot.app

import android.Manifest
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.ActivityEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.modules.core.PermissionAwareActivity
import com.facebook.react.modules.core.PermissionListener
import java.util.Locale

class CardCopilotVoiceQueryModule(
  private val reactContext: ReactApplicationContext
) : ReactContextBaseJavaModule(reactContext) {

  companion object {
    private const val VOICE_CAPTURE_REQUEST_CODE = 54102
    private const val VOICE_PERMISSION_REQUEST_CODE = 54103
  }

  private var pendingPromise: Promise? = null
  private var pendingPermissionPromise: Promise? = null

  private val permissionListener = PermissionListener { requestCode, _, grantResults ->
    if (requestCode != VOICE_PERMISSION_REQUEST_CODE) return@PermissionListener false
    val promise = pendingPermissionPromise ?: return@PermissionListener true
    pendingPermissionPromise = null

    val granted = grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED
    promise.resolve(
      Arguments.createMap().apply {
        putString("status", if (granted) "granted" else "denied")
        putBoolean("permissionGranted", granted)
        putBoolean("granted", granted)
        putString("provider", "native_android")
        putString(
          "detail",
          if (granted) "Record audio permission granted." else "Record audio permission denied."
        )
      }
    )
    true
  }

  private val activityEventListener: ActivityEventListener = object : BaseActivityEventListener() {
    override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
      if (requestCode != VOICE_CAPTURE_REQUEST_CODE) return
      val promise = pendingPromise ?: return
      pendingPromise = null

      try {
        if (resultCode != Activity.RESULT_OK) {
          promise.resolve(
            Arguments.createMap().apply {
              putBoolean("cancelled", true)
              putString("reason", "user_cancelled")
            }
          )
          return
        }

        @Suppress("DEPRECATION")
        val results = data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)

        val transcript = results?.firstOrNull()?.trim().orEmpty()
        if (transcript.isBlank()) {
          promise.resolve(
            Arguments.createMap().apply {
              putBoolean("cancelled", true)
              putString("reason", "empty_transcript")
            }
          )
          return
        }

        promise.resolve(
          Arguments.createMap().apply {
            putString("transcript", transcript)
            putString("provider", "android_recognizer_intent")
          }
        )
      } catch (error: Throwable) {
        promise.reject("E_VOICE_RESULT", error.message, error)
      }
    }
  }

  init {
    reactContext.addActivityEventListener(activityEventListener)
  }

  override fun getName(): String = "CardCopilotVoiceQuery"

  @ReactMethod
  fun startVoiceCapture(params: ReadableMap?, promise: Promise) {
    launchVoiceCapture(params, promise)
  }

  @ReactMethod
  fun captureVoiceQuery(params: ReadableMap?, promise: Promise) {
    launchVoiceCapture(params, promise)
  }

  @ReactMethod
  fun captureQuery(params: ReadableMap?, promise: Promise) {
    launchVoiceCapture(params, promise)
  }

  @ReactMethod
  fun getRuntimeInfo(promise: Promise) {
    try {
      val map = Arguments.createMap()
      val permissionGranted = hasRecordAudioPermission()
      val recognizerAvailable = SpeechRecognizer.isRecognitionAvailable(reactContext)
      val recognizerIntentAvailable = isRecognizerIntentAvailable()
      map.putBoolean("available", permissionGranted && recognizerAvailable)
      map.putBoolean("permissionGranted", permissionGranted)
      map.putBoolean("recognizerAvailable", recognizerAvailable)
      map.putBoolean("recognizerIntentAvailable", recognizerIntentAvailable)
      map.putBoolean("supportsRecognizerAvailabilityCheck", true)
      map.putString("provider", "native_android")
      map.putString(
        "detail",
        when {
          !permissionGranted -> "Record audio permission not granted."
          !recognizerAvailable -> "Speech recognition is unavailable on this device."
          !recognizerIntentAvailable -> "No speech recognition capture activity is available on this device."
          else -> "Android speech recognizer runtime is available."
        }
      )
      promise.resolve(map)
    } catch (error: Throwable) {
      promise.reject("E_VOICE_RUNTIME_INFO", error.message, error)
    }
  }

  @ReactMethod
  fun requestRecordAudioPermission(promise: Promise) {
    requestPermission(promise)
  }

  @ReactMethod
  fun requestPermission(promise: Promise) {
    if (hasRecordAudioPermission()) {
      promise.resolve(
        Arguments.createMap().apply {
          putString("status", "granted")
          putBoolean("permissionGranted", true)
          putBoolean("granted", true)
          putString("provider", "native_android")
          putString("detail", "Record audio permission already granted.")
        }
      )
      return
    }

    if (pendingPermissionPromise != null) {
      promise.reject("E_VOICE_PERMISSION_BUSY", "Voice permission request already in progress")
      return
    }

    val activity = reactContext.currentActivity
    if (activity == null) {
      promise.reject("E_VOICE_ACTIVITY", "No foreground activity available")
      return
    }

    val permissionAwareActivity = activity as? PermissionAwareActivity
    if (permissionAwareActivity == null) {
      promise.reject("E_VOICE_PERMISSION_ACTIVITY", "Current activity does not support permission requests")
      return
    }

    pendingPermissionPromise = promise
    try {
      permissionAwareActivity.requestPermissions(
        arrayOf(Manifest.permission.RECORD_AUDIO),
        VOICE_PERMISSION_REQUEST_CODE,
        permissionListener
      )
    } catch (error: Throwable) {
      pendingPermissionPromise = null
      promise.reject("E_VOICE_PERMISSION_REQUEST", error.message, error)
    }
  }

  private fun launchVoiceCapture(params: ReadableMap?, promise: Promise) {
    if (pendingPromise != null) {
      promise.reject("E_VOICE_BUSY", "Voice capture already in progress")
      return
    }

    val activity = reactContext.currentActivity
    if (activity == null) {
      promise.reject("E_VOICE_ACTIVITY", "No foreground activity available")
      return
    }

    if (!hasRecordAudioPermission()) {
      promise.reject("E_VOICE_PERMISSION", "Record audio permission not granted")
      return
    }

    val language = params?.takeIf { it.hasKey("language") && !it.isNull("language") }?.getString("language")
      ?: Locale.getDefault().toLanguageTag()
    val prompt = params?.takeIf { it.hasKey("prompt") && !it.isNull("prompt") }?.getString("prompt")
      ?: "Speak your merchant query"

    val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
      putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
      putExtra(RecognizerIntent.EXTRA_LANGUAGE, language)
      putExtra(RecognizerIntent.EXTRA_PROMPT, prompt)
      putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
      putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, false)
    }

    pendingPromise = promise

    try {
      activity.startActivityForResult(intent, VOICE_CAPTURE_REQUEST_CODE)
    } catch (error: ActivityNotFoundException) {
      pendingPromise = null
      promise.reject("E_VOICE_UNAVAILABLE", "No speech recognition activity available", error)
    } catch (error: Throwable) {
      pendingPromise = null
      promise.reject("E_VOICE_START", error.message, error)
    }
  }

  private fun hasRecordAudioPermission(): Boolean {
    return ContextCompat.checkSelfPermission(
      reactContext,
      Manifest.permission.RECORD_AUDIO
    ) == PackageManager.PERMISSION_GRANTED
  }

  private fun isRecognizerIntentAvailable(): Boolean {
    return try {
      val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
      intent.resolveActivity(reactContext.packageManager) != null
    } catch (_: Throwable) {
      false
    }
  }
}
