package com.cardcopilot.app

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationManager
import androidx.core.content.ContextCompat
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.modules.core.PermissionAwareActivity
import com.facebook.react.modules.core.PermissionListener

class CardCopilotLocationSourceModule(
  private val reactContext: ReactApplicationContext
) : ReactContextBaseJavaModule(reactContext) {

  companion object {
    private const val LOCATION_PERMISSION_REQUEST_CODE = 54130
  }

  private var pendingPermissionPromise: Promise? = null

  private val permissionListener = PermissionListener { requestCode, _, grantResults ->
    if (requestCode != LOCATION_PERMISSION_REQUEST_CODE) return@PermissionListener false
    val promise = pendingPermissionPromise ?: return@PermissionListener true
    pendingPermissionPromise = null

    val granted = grantResults.any { it == PackageManager.PERMISSION_GRANTED }
    promise.resolve(
      Arguments.createMap().apply {
        putString("status", if (granted) "granted" else "denied")
        putBoolean("permissionGranted", granted)
        putBoolean("granted", granted)
        putString("provider", "native_android")
        putString(
          "detail",
          if (granted) "Location permission granted." else "Location permission denied."
        )
      }
    )
    true
  }

  override fun getName(): String = "CardCopilotLocationSource"

  @ReactMethod
  fun getCurrentLocation(params: ReadableMap?, promise: Promise) {
    resolveLocation(params, promise)
  }

  @ReactMethod
  fun getCurrentCoords(params: ReadableMap?, promise: Promise) {
    resolveLocation(params, promise)
  }

  @ReactMethod
  fun getLastKnownLocation(promise: Promise) {
    resolveLocation(null, promise)
  }

  @ReactMethod
  fun getRuntimeInfo(promise: Promise) {
    try {
      val locationManager = reactContext.getSystemService(Context.LOCATION_SERVICE) as? LocationManager
      val permissionGranted = hasLocationPermission()
      val hasManager = locationManager != null
      val gpsProviderEnabled = if (locationManager != null) isProviderEnabled(locationManager, LocationManager.GPS_PROVIDER) else null
      val networkProviderEnabled = if (locationManager != null) isProviderEnabled(locationManager, LocationManager.NETWORK_PROVIDER) else null
      val passiveProviderEnabled = if (locationManager != null) isProviderEnabled(locationManager, LocationManager.PASSIVE_PROVIDER) else null
      val lastKnown = if (locationManager != null && permissionGranted) pickBestLastKnownLocation(locationManager) else null
      promise.resolve(
        Arguments.createMap().apply {
          putBoolean("available", permissionGranted && hasManager)
          putBoolean("permissionGranted", permissionGranted)
          putBoolean("hasLastKnownLocation", lastKnown != null)
          putBoolean("locationManagerAvailable", hasManager)
          if (gpsProviderEnabled != null) putBoolean("gpsProviderEnabled", gpsProviderEnabled)
          if (networkProviderEnabled != null) putBoolean("networkProviderEnabled", networkProviderEnabled)
          if (passiveProviderEnabled != null) putBoolean("passiveProviderEnabled", passiveProviderEnabled)
          putBoolean("supportsProviderStatusCheck", hasManager)
          putString("provider", "native_android")
          putString(
            "detail",
            when {
              !permissionGranted -> "Location permission not granted."
              !hasManager -> "LocationManager unavailable."
              lastKnown == null -> "Location bridge available but no last-known location yet."
              else -> "Native location bridge is available."
            }
          )
        }
      )
    } catch (error: Throwable) {
      promise.reject("E_LOCATION_RUNTIME_INFO", error.message, error)
    }
  }

  @ReactMethod
  fun requestLocationPermission(promise: Promise) {
    requestPermission(promise)
  }

  @ReactMethod
  fun requestPermission(promise: Promise) {
    if (hasLocationPermission()) {
      promise.resolve(
        Arguments.createMap().apply {
          putString("status", "granted")
          putBoolean("permissionGranted", true)
          putBoolean("granted", true)
          putString("provider", "native_android")
          putString("detail", "Location permission already granted.")
        }
      )
      return
    }

    if (pendingPermissionPromise != null) {
      promise.reject("E_LOCATION_PERMISSION_BUSY", "Location permission request already in progress")
      return
    }

    val activity = reactContext.currentActivity
    if (activity == null) {
      promise.reject("E_LOCATION_ACTIVITY", "No foreground activity available")
      return
    }

    val permissionAwareActivity = activity as? PermissionAwareActivity
    if (permissionAwareActivity == null) {
      promise.reject("E_LOCATION_PERMISSION_ACTIVITY", "Current activity does not support permission requests")
      return
    }

    pendingPermissionPromise = promise
    try {
      permissionAwareActivity.requestPermissions(
        arrayOf(
          Manifest.permission.ACCESS_FINE_LOCATION,
          Manifest.permission.ACCESS_COARSE_LOCATION
        ),
        LOCATION_PERMISSION_REQUEST_CODE,
        permissionListener
      )
    } catch (error: Throwable) {
      pendingPermissionPromise = null
      promise.reject("E_LOCATION_PERMISSION_REQUEST", error.message, error)
    }
  }

  private fun resolveLocation(params: ReadableMap?, promise: Promise) {
    try {
      if (!hasLocationPermission()) {
        promise.reject("E_LOCATION_PERMISSION", "Location permission not granted")
        return
      }

      val locationManager = reactContext.getSystemService(Context.LOCATION_SERVICE) as? LocationManager
      if (locationManager == null) {
        promise.reject("E_LOCATION_UNAVAILABLE", "LocationManager unavailable")
        return
      }

      val location = pickBestLastKnownLocation(locationManager)
      if (location == null) {
        promise.resolve(null)
        return
      }

      promise.resolve(Arguments.createMap().apply {
        putDouble("latitude", location.latitude)
        putDouble("longitude", location.longitude)
        putDouble("timestampMs", location.time.toDouble())
        putString("provider", location.provider)
        if (location.hasAccuracy()) {
          putDouble("accuracyMeters", location.accuracy.toDouble())
        }
        if (params != null && params.hasKey("accuracy") && !params.isNull("accuracy")) {
          putString("requestedAccuracy", params.getString("accuracy"))
        }
      })
    } catch (error: Throwable) {
      promise.reject("E_LOCATION_SOURCE", error.message, error)
    }
  }

  private fun hasLocationPermission(): Boolean {
    val coarse = ContextCompat.checkSelfPermission(
      reactContext,
      Manifest.permission.ACCESS_COARSE_LOCATION
    ) == PackageManager.PERMISSION_GRANTED
    val fine = ContextCompat.checkSelfPermission(
      reactContext,
      Manifest.permission.ACCESS_FINE_LOCATION
    ) == PackageManager.PERMISSION_GRANTED
    return coarse || fine
  }

  private fun pickBestLastKnownLocation(locationManager: LocationManager): Location? {
    val providers = listOf(
      LocationManager.GPS_PROVIDER,
      LocationManager.NETWORK_PROVIDER,
      LocationManager.PASSIVE_PROVIDER
    )

    var best: Location? = null
    for (provider in providers) {
      try {
        val candidate = locationManager.getLastKnownLocation(provider) ?: continue
        best = when {
          best == null -> candidate
          candidate.time > (best?.time ?: 0L) -> candidate
          else -> best
        }
      } catch (_: SecurityException) {
        // Permission race; outer guard already checks permissions.
      } catch (_: IllegalArgumentException) {
        // Provider unavailable on device.
      }
    }
    return best
  }

  private fun isProviderEnabled(locationManager: LocationManager, provider: String): Boolean {
    return try {
      locationManager.isProviderEnabled(provider)
    } catch (_: Throwable) {
      false
    }
  }
}
