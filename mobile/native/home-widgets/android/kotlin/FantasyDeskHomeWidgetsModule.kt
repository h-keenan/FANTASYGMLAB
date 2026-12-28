package __PACKAGE__.homewidgets

import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

/**
 * Thin React Native bridge: stores the widget snapshot JSON in app-private storage and redraws the widgets.
 * Only compiled into builds prebuilt with FANTASYDESK_HOME_WIDGETS=1 (plugins/withHomeWidgetsAndroid.js).
 * Mirrors the iOS module FantasyDeskHomeWidgets: write(json) and clear().
 */
class FantasyDeskHomeWidgetsModule(private val ctx: ReactApplicationContext) : ReactContextBaseJavaModule(ctx) {
  override fun getName(): String = "FantasyDeskHomeWidgets"

  @ReactMethod
  fun write(json: String, promise: Promise) {
    try {
      HomeWidgetStore.write(ctx, json)
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("write_failed", e.message, e)
    }
  }

  /** Sign-out, account switch and account deletion: remove everything, then redraw so widgets show "Sign in". */
  @ReactMethod
  fun clear(promise: Promise) {
    try {
      HomeWidgetStore.clear(ctx)
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("clear_failed", e.message, e)
    }
  }
}
