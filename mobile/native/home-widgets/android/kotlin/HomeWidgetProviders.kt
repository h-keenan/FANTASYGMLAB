package __PACKAGE__.homewidgets

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.os.Bundle

/**
 * The three home screen widgets. Each is a plain AppWidgetProvider (no extra library): it reads the stored snapshot
 * and draws RemoteViews. It never signs in and never calls the server. Android lets a widget update itself no more
 * than every 30 minutes (updatePeriodMillis), so the app also redraws whenever it writes a new snapshot.
 */
abstract class BaseHomeWidgetProvider(private val kind: HomeWidgetRenderer.Kind) : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    for (id in ids) draw(context, manager, id)
  }

  override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, newOptions: Bundle) {
    draw(context, manager, id)
  }

  private fun draw(context: Context, manager: AppWidgetManager, id: Int) {
    val width = manager.getAppWidgetOptions(id).getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0)
    // About 4 cells wide (312dp) or more gets the medium layout; 2 to 3 cells wide gets the small one.
    val medium = width >= 220
    val views = HomeWidgetRenderer.render(context, kind, id, HomeWidgetStore.read(context), medium, System.currentTimeMillis())
    manager.updateAppWidget(id, views)
  }
}

class MatchupWidgetProvider : BaseHomeWidgetProvider(HomeWidgetRenderer.Kind.MATCHUP)
class NextMoveWidgetProvider : BaseHomeWidgetProvider(HomeWidgetRenderer.Kind.MOVE)
class AlertsWidgetProvider : BaseHomeWidgetProvider(HomeWidgetRenderer.Kind.ALERTS)
