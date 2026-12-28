package __PACKAGE__.homewidgets

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.view.View
import android.widget.RemoteViews
import java.util.Calendar
import java.util.Date
import org.json.JSONObject
import __PACKAGE__.R

/** Draws the widgets from the snapshot JSON the app wrote (mirrors mobile/src/lib/homeWidgetSnapshot.ts). */
object HomeWidgetRenderer {
  enum class Kind(val part: String) { MATCHUP("matchup"), MOVE("move"), ALERTS("alerts") }

  private const val OPEN = "fantasygmlab://widget/open"
  private const val REFRESH = "fantasygmlab://widget/refresh"

  fun render(ctx: Context, kind: Kind, widgetId: Int, raw: String?, medium: Boolean, now: Long): RemoteViews {
    val snap = parse(raw)
    if (snap == null || !snap.optBoolean("signedIn", false)) return message(ctx, kind, widgetId, "signed_out", OPEN, medium)
    val part = snap.optJSONObject(kind.part) ?: return message(ctx, kind, widgetId, "not_ready", OPEN, medium)
    val state = part.optString("state")
    val link = part.optString("link", OPEN)
    val staleMs = snap.optDouble("staleAfterMs", 12 * 3600_000.0)
    return when {
      state == "ok" || state == "no_game" || state == "all_clear" -> when (kind) {
        Kind.MATCHUP -> matchup(ctx, widgetId, part, link, medium, now, staleMs)
        Kind.MOVE -> move(ctx, widgetId, part, link, medium, now)
        Kind.ALERTS -> alerts(ctx, widgetId, part, link, medium, now)
      }
      else -> message(ctx, kind, widgetId, state, link, medium)
    }
  }

  private fun parse(raw: String?): JSONObject? = try {
    if (raw.isNullOrEmpty()) null else JSONObject(raw).takeIf { it.optInt("v", 0) == 1 }
  } catch (e: Exception) {
    null
  }

  // ---- shared bits

  private fun tap(ctx: Context, widgetId: Int, slot: Int, url: String): PendingIntent {
    val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url)).setPackage(ctx.packageName)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    // Honest refresh: the widget cannot fetch on its own, so the refresh button opens (or wakes) the app, which
    // writes a fresh snapshot and redraws every widget.
    return PendingIntent.getActivity(
      ctx, widgetId * 10 + slot, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )
  }

  private fun wire(ctx: Context, v: RemoteViews, widgetId: Int, link: String, label: String, medium: Boolean) {
    v.setOnClickPendingIntent(R.id.fd_root, tap(ctx, widgetId, 0, link))
    v.setContentDescription(R.id.fd_root, label)
    if (medium) v.setOnClickPendingIntent(R.id.fd_refresh, tap(ctx, widgetId, 1, REFRESH))
  }

  private fun updated(ctx: Context, at: Long, now: Long, short: Boolean = false, prefix: String = "Updated"): String {
    val d = Date(at)
    val cal = Calendar.getInstance().apply { timeInMillis = now }
    val then = Calendar.getInstance().apply { timeInMillis = at }
    fun sameDay(a: Calendar, b: Calendar) = a.get(Calendar.YEAR) == b.get(Calendar.YEAR) && a.get(Calendar.DAY_OF_YEAR) == b.get(Calendar.DAY_OF_YEAR)
    val time = android.text.format.DateFormat.getTimeFormat(ctx).format(d)
    if (sameDay(cal, then)) return "$prefix $time"
    val yesterday = Calendar.getInstance().apply { timeInMillis = now; add(Calendar.DAY_OF_YEAR, -1) }
    if (sameDay(yesterday, then)) return if (short) "$prefix yesterday" else "$prefix yesterday $time"
    return "$prefix " + android.text.format.DateFormat.format("MMM d", d)
  }

  private fun s(o: JSONObject, k: String): String = o.optString(k, "")

  private fun color(ctx: Context, id: Int): Int = ctx.getColor(id)

  // ---- states shown as a short message

  private fun message(ctx: Context, kind: Kind, widgetId: Int, state: String, link: String, medium: Boolean): RemoteViews {
    val noun = when (kind) { Kind.MATCHUP -> "matchup"; Kind.MOVE -> "next move"; Kind.ALERTS -> "alerts" }
    val title: String
    var detail: String? = null
    var button = "Open app"
    when (state) {
      "signed_out" -> { title = "Sign in to see your $noun"; if (medium) detail = "Open the app to sign in." }
      "no_leagues" -> {
        title = "No league yet"; button = "Add a league"
        if (medium) detail = "Add a league and your $noun ${if (kind == Kind.ALERTS) "show" else "shows"} here."
      }
      "coming_soon" -> {
        title = when (kind) { Kind.MATCHUP -> "Matchup is coming soon"; Kind.MOVE -> "Next move is coming soon"; Kind.ALERTS -> "Alerts are coming soon" }
        detail = if (medium) "This widget will switch on soon. Nothing to do." else "Coming soon."
      }
      else -> title = "Open FantasyDesk to load your $noun"
    }
    val v = RemoteViews(ctx.packageName, R.layout.fd_widget_message)
    v.setTextViewText(R.id.fd_msg_title, title)
    if (detail != null) { v.setTextViewText(R.id.fd_msg_detail, detail); v.setViewVisibility(R.id.fd_msg_detail, View.VISIBLE) }
    else v.setViewVisibility(R.id.fd_msg_detail, View.GONE)
    v.setTextViewText(R.id.fd_msg_button, button)
    val target = if (state == "no_leagues") "fantasygmlab://widget/add-league" else OPEN
    v.setOnClickPendingIntent(R.id.fd_root, tap(ctx, widgetId, 0, if (state == "signed_out") OPEN else if (state == "no_leagues") target else link))
    v.setContentDescription(R.id.fd_root, listOfNotNull("FantasyDesk", title, detail, "$button button").joinToString(". "))
    return v
  }

  // ---- My matchup

  private fun matchup(ctx: Context, id: Int, p: JSONObject, link: String, medium: Boolean, now: Long, staleMs: Double): RemoteViews {
    val at = p.optLong("at", 0)
    if (p.optString("state") == "no_game") {
      val v = RemoteViews(ctx.packageName, if (medium) R.layout.fd_widget_move_medium else R.layout.fd_widget_move_small)
      // "No game right now": reuse the move layout's text slots so the layout stays simple.
      v.setTextViewText(R.id.fd_head, s(p, "leagueName"))
      v.setViewVisibility(R.id.fd_league, View.GONE)
      v.setViewVisibility(R.id.fd_initials, View.GONE)
      v.setTextViewText(R.id.fd_headline, "No game right now")
      v.setTextViewText(R.id.fd_reason, "Your matchup shows here when games start.")
      v.setViewVisibility(R.id.fd_deadline, View.GONE)
      v.setTextViewText(R.id.fd_updated, updated(ctx, at, now, short = !medium))
      wire(ctx, v, id, link, "${s(p, "leagueName")}. No game right now. ${updated(ctx, at, now)}", medium)
      return v
    }
    val old = now - at > staleMs
    val v = RemoteViews(ctx.packageName, if (medium) R.layout.fd_widget_matchup_medium else R.layout.fd_widget_matchup_small)
    val myName = if (medium) listOf(s(p, "myName"), s(p, "myRecord")).filter { it.isNotEmpty() }.joinToString(" ") else s(p, "myShort")
    val oppName = if (medium) listOf(s(p, "oppName"), s(p, "oppRecord")).filter { it.isNotEmpty() }.joinToString(" ") else s(p, "oppShort")
    v.setTextViewText(R.id.fd_league, s(p, "leagueName"))
    if (medium && p.has("week")) v.setTextViewText(R.id.fd_week, "Wk ${p.optInt("week")}")
    v.setTextViewText(R.id.fd_my_score, s(p, "myScore"))
    v.setTextViewText(R.id.fd_opp_score, s(p, "oppScore"))
    v.setTextViewText(R.id.fd_my_name, myName)
    v.setTextViewText(R.id.fd_opp_name, oppName)
    var label = "${s(p, "leagueName")}. ${s(p, "myName")} ${s(p, "myScore")}, ${s(p, "oppName")} ${s(p, "oppScore")}. ${s(p, "marginLine")}."
    if (old) {
      // Old data: scores dimmed, never hidden, and the widget says so.
      val dim = color(ctx, R.color.fd_dim)
      for (t in intArrayOf(R.id.fd_my_score, R.id.fd_opp_score, R.id.fd_my_name, R.id.fd_opp_name)) v.setTextColor(t, dim)
      v.setViewVisibility(R.id.fd_bar, View.GONE)
      v.setTextViewText(R.id.fd_win, "Old")
      v.setTextColor(R.id.fd_win, color(ctx, R.color.fd_accent))
      v.setTextViewText(R.id.fd_margin, if (medium) "Scores may be behind. Open the app to refresh." else "May be behind")
      v.setTextViewText(R.id.fd_updated, updated(ctx, at, now, short = !medium))
      label += " Scores may be behind."
    } else {
      if (p.has("winPct")) {
        val w = p.optInt("winPct")
        v.setProgressBar(R.id.fd_bar, 100, w, false)
        v.setTextViewText(R.id.fd_win, "$w% to win")
        label += " $w percent chance to win."
      } else {
        v.setViewVisibility(R.id.fd_bar, View.GONE)
        v.setViewVisibility(R.id.fd_win, View.GONE)
      }
      v.setTextViewText(R.id.fd_margin, if (medium || !p.has("winPct")) s(p, "marginLine") else "")
      v.setTextViewText(R.id.fd_updated, updated(ctx, at, now))
    }
    wire(ctx, v, id, link, "$label ${updated(ctx, at, now)}", medium)
    return v
  }

  // ---- Next move

  private fun move(ctx: Context, id: Int, p: JSONObject, link: String, medium: Boolean, now: Long): RemoteViews {
    val at = p.optLong("at", 0)
    val v = RemoteViews(ctx.packageName, if (medium) R.layout.fd_widget_move_medium else R.layout.fd_widget_move_small)
    if (p.optString("state") == "all_clear") {
      v.setTextViewText(R.id.fd_head, "Next move")
      v.setViewVisibility(R.id.fd_league, View.GONE)
      v.setViewVisibility(R.id.fd_initials, View.GONE)
      v.setTextViewText(R.id.fd_headline, "Nothing needs you right now")
      v.setTextViewText(R.id.fd_reason, "We check your leagues every few hours.")
      v.setViewVisibility(R.id.fd_deadline, View.GONE)
      v.setTextViewText(R.id.fd_updated, updated(ctx, at, now, prefix = if (medium) "Updated" else "Checked"))
      wire(ctx, v, id, link, "Next move. Nothing needs you right now. ${updated(ctx, at, now)}", medium)
      return v
    }
    val kindLabel = s(p, "kindLabel")
    v.setTextViewText(R.id.fd_head, if (kindLabel.isEmpty()) "Next move" else "Next move · $kindLabel")
    if (medium) v.setTextViewText(R.id.fd_league, s(p, "leagueName")) else v.setViewVisibility(R.id.fd_league, View.GONE)
    val initials = p.optJSONArray("initials")
    if (initials != null && initials.length() > 0) {
      v.setTextViewText(R.id.fd_initial_a, initials.optString(0))
      if (initials.length() > 1) v.setTextViewText(R.id.fd_initial_b, initials.optString(1)) else v.setViewVisibility(R.id.fd_initial_b, View.GONE)
    } else {
      v.setViewVisibility(R.id.fd_initials, View.GONE)
    }
    v.setTextViewText(R.id.fd_headline, s(p, "headline"))
    if (medium) {
      if (p.has("reason")) v.setTextViewText(R.id.fd_reason, s(p, "reason")) else v.setViewVisibility(R.id.fd_reason, View.GONE)
    }
    // The deadline disappears once it has passed (a snapshot can sit on the home screen for hours).
    val deadlineAt = p.optLong("deadlineAt", Long.MAX_VALUE)
    var deadline: String? = null
    if (p.has("deadlineText") && deadlineAt > now) deadline = (if (medium) "Do it by " else "By ") + s(p, "deadlineText")
    if (deadline != null) v.setTextViewText(R.id.fd_deadline, deadline) else v.setViewVisibility(R.id.fd_deadline, View.GONE)
    v.setTextViewText(R.id.fd_updated, updated(ctx, at, now, short = !medium))
    val label = listOfNotNull("Next move", kindLabel.ifEmpty { null }, s(p, "leagueName").ifEmpty { null }, s(p, "headline"), s(p, "reason").ifEmpty { null }, deadline, updated(ctx, at, now))
    wire(ctx, v, id, link, label.joinToString(". "), medium)
    return v
  }

  // ---- Alerts

  private fun alerts(ctx: Context, id: Int, p: JSONObject, link: String, medium: Boolean, now: Long): RemoteViews {
    val at = p.optLong("at", 0)
    val v = RemoteViews(ctx.packageName, if (medium) R.layout.fd_widget_alerts_medium else R.layout.fd_widget_alerts_small)
    val count = p.optInt("newCount", 0)
    val league = s(p, "leagueName")
    v.setTextViewText(R.id.fd_head, if (medium) "Alerts · $league" else if (count > 0) "Alerts · $count new" else "Alerts")
    if (medium) { if (count > 0) v.setTextViewText(R.id.fd_count, "$count new") else v.setViewVisibility(R.id.fd_count, View.GONE) }
    val items = p.optJSONArray("items")
    val rows = intArrayOf(R.id.fd_row1, R.id.fd_row2, R.id.fd_row3)
    val dots = intArrayOf(R.id.fd_dot1, R.id.fd_dot2, R.id.fd_dot3)
    val titles = intArrayOf(R.id.fd_title1, R.id.fd_title2, R.id.fd_title3)
    val shown = minOf(items?.length() ?: 0, if (medium) 3 else 2)
    val spoken = ArrayList<String>()
    for (i in 0 until 3) {
      if (i >= shown) { v.setViewVisibility(rows[i], View.GONE); continue }
      val row = items!!.getJSONObject(i)
      val injury = row.optString("injury", "")
      v.setTextViewText(titles[i], row.optString("title"))
      v.setTextColor(dots[i], color(ctx, when (injury) { "out" -> R.color.fd_red; "questionable" -> R.color.fd_amber; else -> R.color.fd_accent }))
      spoken.add((if (injury == "out") "Out. " else if (injury == "questionable") "Questionable. " else "") + row.optString("title"))
    }
    if (shown == 0) {
      v.setViewVisibility(R.id.fd_empty, View.VISIBLE)
      v.setTextViewText(R.id.fd_empty, "No new alerts")
      spoken.add("No new alerts")
    }
    v.setTextViewText(R.id.fd_updated, updated(ctx, at, now, short = !medium))
    wire(ctx, v, id, link, (listOf("Alerts", league, if (count > 0) "$count new" else "") + spoken + updated(ctx, at, now)).filter { it.isNotEmpty() }.joinToString(". "), medium)
    return v
  }
}
