package com.cardcopilot.app

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Telephony

class CardCopilotSmsBroadcastReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context?, intent: Intent?) {
    val safeContext = context?.applicationContext ?: context ?: return
    if (intent?.action != Telephony.Sms.Intents.SMS_RECEIVED_ACTION) return
    CardCopilotSmsCaptureStore.appendFromIntent(safeContext, intent)
  }
}
