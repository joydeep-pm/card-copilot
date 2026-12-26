package com.cardcopilot.app

import android.Manifest
import android.content.pm.PackageManager
import android.provider.Telephony
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.modules.core.PermissionAwareActivity
import com.facebook.react.modules.core.PermissionListener

class CardCopilotSmsSourceModule(
  private val reactContext: ReactApplicationContext
) : ReactContextBaseJavaModule(reactContext) {

  companion object {
    private const val SMS_PERMISSION_REQUEST_CODE = 54120
  }

  private var pendingPermissionPromise: Promise? = null

  private val permissionListener = PermissionListener { requestCode, _, grantResults ->
    if (requestCode != SMS_PERMISSION_REQUEST_CODE) return@PermissionListener false
    val promise = pendingPermissionPromise ?: return@PermissionListener true
    pendingPermissionPromise = null

    val granted = grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED
    promise.resolve(
      Arguments.createMap().apply {
        putString("status", if (granted) "granted" else "denied")
        putBoolean("permissionGranted", granted)
        putBoolean("granted", granted)
        putString("provider", "native_android")
        putString("detail", if (granted) "READ_SMS permission granted." else "READ_SMS permission denied.")
      }
    )
    true
  }

  override fun getName(): String = "CardCopilotSmsSource"

  @ReactMethod
  fun getRecentEvents(params: ReadableMap?, promise: Promise) {
    loadRecentEvents(params, promise)
  }

  @ReactMethod
  fun loadRecentEvents(params: ReadableMap?, promise: Promise) {
    try {
      if (!hasReadSmsPermission()) {
        promise.resolve(Arguments.createMap().apply {
          putArray("events", Arguments.createArray())
          putBoolean("permissionDenied", true)
        })
        return
      }

      val limit = extractLimit(params)
      val events = Arguments.createArray()
      val projection = arrayOf(
        Telephony.Sms._ID,
        Telephony.Sms.ADDRESS,
        Telephony.Sms.BODY,
        Telephony.Sms.DATE
      )

      reactContext.contentResolver.query(
        Telephony.Sms.Inbox.CONTENT_URI,
        projection,
        null,
        null,
        "${Telephony.Sms.DATE} DESC LIMIT $limit"
      )?.use { cursor ->
        val idIndex = cursor.getColumnIndex(Telephony.Sms._ID)
        val addressIndex = cursor.getColumnIndex(Telephony.Sms.ADDRESS)
        val bodyIndex = cursor.getColumnIndex(Telephony.Sms.BODY)
        val dateIndex = cursor.getColumnIndex(Telephony.Sms.DATE)

        while (cursor.moveToNext()) {
          val event = Arguments.createMap()
          if (idIndex >= 0) event.putString("id", cursor.getString(idIndex))
          if (addressIndex >= 0) event.putString("sender", cursor.getString(addressIndex))
          if (bodyIndex >= 0) event.putString("body", cursor.getString(bodyIndex))
          if (dateIndex >= 0) event.putDouble("receivedAtMs", cursor.getLong(dateIndex).toDouble())
          events.pushMap(event)
        }
      }

      promise.resolve(Arguments.createMap().apply {
        putArray("events", events)
      })
    } catch (error: Throwable) {
      promise.reject("E_SMS_SOURCE", error.message, error)
    }
  }

  @ReactMethod
  fun consumeCapturedEvents(params: ReadableMap?, promise: Promise) {
    try {
      val limit = extractLimit(params)
      val (capturedEvents, backlogRemaining) = CardCopilotSmsCaptureStore.consumeCapturedEvents(reactContext, limit)
      val events = Arguments.createArray()
      capturedEvents.forEach { captured ->
        events.pushMap(
          Arguments.createMap().apply {
            putString("id", captured.id)
            putString("sender", captured.sender)
            putString("body", captured.body)
            putDouble("receivedAtMs", captured.receivedAtMs.toDouble())
          }
        )
      }
      promise.resolve(
        Arguments.createMap().apply {
          putArray("events", events)
          putDouble("backlogRemaining", backlogRemaining.toDouble())
        }
      )
    } catch (error: Throwable) {
      promise.reject("E_SMS_CAPTURE_CONSUME", error.message, error)
    }
  }

  @ReactMethod
  fun getRuntimeInfo(promise: Promise) {
    try {
      val permissionGranted = hasReadSmsPermission()
      val receivePermissionGranted = hasReceiveSmsPermission()
      val backlogCount = CardCopilotSmsCaptureStore.backlogCount(reactContext)
      promise.resolve(
        Arguments.createMap().apply {
          putBoolean("available", permissionGranted)
          putString("provider", "native_android")
          putBoolean("permissionGranted", permissionGranted)
          putBoolean("receivePermissionGranted", receivePermissionGranted)
          putBoolean("nativeBridgeDetected", true)
          putBoolean("receiverCaptureSupported", true)
          putBoolean("receiverRegistered", true)
          putDouble("capturedBacklogCount", backlogCount.toDouble())
          putString(
            "detail",
            if (permissionGranted) "Android native SMS source bridge is available." else "READ_SMS permission not granted."
          )
        }
      )
    } catch (error: Throwable) {
      promise.reject("E_SMS_RUNTIME_INFO", error.message, error)
    }
  }

  @ReactMethod
  fun requestReadSmsPermission(promise: Promise) {
    requestPermission(promise)
  }

  @ReactMethod
  fun requestPermission(promise: Promise) {
    if (hasReadSmsPermission()) {
      promise.resolve(
        Arguments.createMap().apply {
          putString("status", "granted")
          putBoolean("permissionGranted", true)
          putBoolean("granted", true)
          putString("provider", "native_android")
          putString("detail", "READ_SMS permission already granted.")
        }
      )
      return
    }

    if (pendingPermissionPromise != null) {
      promise.reject("E_SMS_PERMISSION_BUSY", "SMS permission request already in progress")
      return
    }

    val activity = reactContext.currentActivity
    if (activity == null) {
      promise.reject("E_SMS_ACTIVITY", "No foreground activity available")
      return
    }
    val permissionAwareActivity = activity as? PermissionAwareActivity
    if (permissionAwareActivity == null) {
      promise.reject("E_SMS_PERMISSION_ACTIVITY", "Current activity does not support permission requests")
      return
    }

    pendingPermissionPromise = promise
    try {
      permissionAwareActivity.requestPermissions(
        arrayOf(Manifest.permission.READ_SMS),
        SMS_PERMISSION_REQUEST_CODE,
        permissionListener
      )
    } catch (error: Throwable) {
      pendingPermissionPromise = null
      promise.reject("E_SMS_PERMISSION_REQUEST", error.message, error)
    }
  }

  private fun hasReadSmsPermission(): Boolean {
    return ContextCompat.checkSelfPermission(
      reactContext,
      Manifest.permission.READ_SMS
    ) == PackageManager.PERMISSION_GRANTED
  }

  private fun hasReceiveSmsPermission(): Boolean {
    return ContextCompat.checkSelfPermission(
      reactContext,
      Manifest.permission.RECEIVE_SMS
    ) == PackageManager.PERMISSION_GRANTED
  }

  private fun extractLimit(params: ReadableMap?): Int {
    if (params == null || !params.hasKey("limit") || params.isNull("limit")) return 100
    val raw = when {
      params.getType("limit").name == "Number" -> params.getDouble("limit").toInt()
      else -> 100
    }
    return raw.coerceIn(1, 500)
  }
}
