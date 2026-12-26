package com.cardcopilot.app

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

class CardCopilotNativeBridgesPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> {
    return listOf(
      CardCopilotShareIntentModule(reactContext),
      CardCopilotSmsSourceModule(reactContext),
      CardCopilotLocationSourceModule(reactContext),
      CardCopilotVoiceQueryModule(reactContext),
    )
  }

  override fun createViewManagers(
    reactContext: ReactApplicationContext
  ): List<ViewManager<*, *>> = emptyList()
}
