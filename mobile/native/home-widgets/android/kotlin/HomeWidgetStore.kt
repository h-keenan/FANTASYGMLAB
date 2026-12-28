package __PACKAGE__.homewidgets

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context

/** App-private storage for the one snapshot JSON string (never backed up, never readable by other apps). */
object HomeWidgetStore {
  private const val PREFS = "fantasydesk_home_widgets"
  private const val KEY = "snapshot"

  fun read(ctx: Context): String? = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, null)

  fun write(ctx: Context, json: String) {
    ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY, json).apply()
    redrawAll(ctx)
  }

  fun clear(ctx: Context) {
    ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove(KEY).apply()
    redrawAll(ctx)
  }

  /** Redraw every placed widget from the stored snapshot. */
  fun redrawAll(ctx: Context) {
    val mgr = AppWidgetManager.getInstance(ctx)
    for (cls in listOf(MatchupWidgetProvider::class.java, NextMoveWidgetProvider::class.java, AlertsWidgetProvider::class.java)) {
      val ids = mgr.getAppWidgetIds(ComponentName(ctx, cls))
      if (ids.isNotEmpty()) {
        val intent = android.content.Intent(ctx, cls).apply {
          action = AppWidgetManager.ACTION_APPWIDGET_UPDATE
          putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids)
        }
        ctx.sendBroadcast(intent)
      }
    }
  }
}
