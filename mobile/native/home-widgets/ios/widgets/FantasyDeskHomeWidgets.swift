import SwiftUI
import WidgetKit

// Three home screen widgets: My matchup, Next move, Alerts. They read the snapshot the app wrote into the App Group
// and never fetch. Every widget shows when it was last updated; none says "live" (a snapshot is not a scoreboard).

// MARK: - Look (solid backgrounds, one blue accent; contrast checked at 4.5:1 for text)

private struct HWPalette {
  let card: Color
  let primary: Color
  let secondary: Color
  let accent: Color
  let positive: Color
  let amber: Color
  let red: Color
  let track: Color

  static let dark = HWPalette(
    card: Color(red: 0.11, green: 0.11, blue: 0.118),
    primary: .white,
    secondary: Color(red: 0.70, green: 0.70, blue: 0.73),
    accent: Color(red: 0.04, green: 0.52, blue: 1.0),
    positive: Color(red: 0.19, green: 0.82, blue: 0.35),
    amber: Color(red: 1.0, green: 0.62, blue: 0.04),
    red: Color(red: 1.0, green: 0.42, blue: 0.38),
    track: Color(white: 0.30))
  static let light = HWPalette(
    card: .white,
    primary: Color(red: 0.07, green: 0.07, blue: 0.08),
    secondary: Color(red: 0.36, green: 0.36, blue: 0.40),
    accent: Color(red: 0.0, green: 0.38, blue: 0.82),
    positive: Color(red: 0.07, green: 0.47, blue: 0.20),
    amber: Color(red: 0.70, green: 0.40, blue: 0.0),
    red: Color(red: 0.78, green: 0.16, blue: 0.16),
    track: Color(white: 0.85))
}

// MARK: - Timeline

struct HWEntry: TimelineEntry {
  let date: Date
  let snapshot: HWSnapshot?
}

struct HWProvider: TimelineProvider {
  func placeholder(in context: Context) -> HWEntry { HWEntry(date: Date(), snapshot: nil) }

  func getSnapshot(in context: Context, completion: @escaping (HWEntry) -> Void) {
    completion(HWEntry(date: Date(), snapshot: HWStore.load()))
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<HWEntry>) -> Void) {
    let now = Date()
    let snap = HWStore.load()
    var dates = [now]
    if let s = snap {
      // Extra entries so "may be behind" appears, and a passed deadline disappears, even if the app never runs.
      let limit = s.staleAfterMs / 1000
      let parts: [Double] = [s.matchup?.at, s.move?.at, s.alerts?.at].compactMap { $0 }
      for at in parts { dates.append(Date(timeIntervalSince1970: at / 1000 + limit + 1)) }
      if let d = s.move?.deadlineAt { dates.append(Date(timeIntervalSince1970: d / 1000 + 1)) }
    }
    let future = Set(dates.filter { $0 > now }).sorted().prefix(3)
    let entries = [HWEntry(date: now, snapshot: snap)] + future.map { HWEntry(date: $0, snapshot: snap) }
    // The system decides the real reload times (a daily budget); the app also asks for a reload whenever it writes.
    completion(Timeline(entries: entries, policy: .after(now.addingTimeInterval(30 * 60))))
  }
}

// MARK: - Shared helpers

private func isStale(_ at: Double, _ snap: HWSnapshot, _ now: Date) -> Bool {
  now.timeIntervalSince1970 * 1000 - at > snap.staleAfterMs
}

private func updatedText(_ at: Double, now: Date, short: Bool = false, prefix: String = "Updated") -> String {
  let date = Date(timeIntervalSince1970: at / 1000)
  let cal = Calendar.current
  let time = DateFormatter()
  time.timeStyle = .short
  time.dateStyle = .none
  if cal.isDate(date, inSameDayAs: now) { return "\(prefix) \(time.string(from: date))" }
  if cal.isDate(date, inSameDayAs: cal.date(byAdding: .day, value: -1, to: now) ?? now) {
    return short ? "\(prefix) yesterday" : "\(prefix) yesterday \(time.string(from: date))"
  }
  let day = DateFormatter()
  day.dateFormat = "MMM d"
  return "\(prefix) \(day.string(from: date))"
}

private extension View {
  /// Solid card background (iOS 17 container background, or a plain background on iOS 16).
  @ViewBuilder func hwCard(_ color: Color) -> some View {
    if #available(iOS 17.0, *) {
      self.containerBackground(color, for: .widget)
    } else {
      self.padding(12).background(color)
    }
  }
}

private func linkURL(_ s: String?) -> URL {
  URL(string: s ?? "") ?? URL(string: "fantasygmlab://widget/open")!
}

/// A short filled pill that looks like a button; the whole widget is the tap target.
private struct HWPill: View {
  let text: String
  let p: HWPalette
  var body: some View {
    Text(text)
      .font(.caption.weight(.bold))
      .foregroundColor(.white)
      .padding(.horizontal, 12).padding(.vertical, 5)
      .background(Capsule().fill(p.accent))
      .lineLimit(1)
  }
}

/// Two overlapping initials circles for the players in a move.
private struct HWInitials: View {
  let initials: [String]
  let p: HWPalette
  var body: some View {
    HStack(spacing: -8) {
      ForEach(Array(initials.prefix(2).enumerated()), id: \.offset) { i, t in
        Text(t)
          .font(.system(size: 11, weight: .bold))
          .foregroundColor(p.primary)
          .frame(width: 28, height: 28)
          .background(Circle().fill(p.card))
          .overlay(Circle().stroke(i == 0 ? p.accent : p.secondary, lineWidth: 2))
      }
    }
    .accessibilityHidden(true)
  }
}

/// A message state (signed out, no league, coming soon, not ready) with an optional button pill.
private struct HWMessage: View {
  let title: String
  let detail: String?
  let button: String?
  let p: HWPalette
  let compact: Bool
  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      HStack(spacing: 6) {
        RoundedRectangle(cornerRadius: 4).fill(p.accent).frame(width: 12, height: 12)
        Text("FantasyDesk").font(.caption.weight(.semibold)).foregroundColor(p.secondary)
      }
      Text(title).font(compact ? .footnote.weight(.bold) : .subheadline.weight(.bold))
        .foregroundColor(p.primary).lineLimit(compact ? 3 : 2).minimumScaleFactor(0.85)
      if let d = detail, !compact || d.count < 24 {
        Text(d).font(.caption).foregroundColor(p.secondary).lineLimit(2)
      }
      Spacer(minLength: 0)
      if let b = button { HWPill(text: b, p: p) }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel([title, detail, button.map { "\($0) button" }].compactMap { $0 }.joined(separator: ". "))
  }
}

private enum HWKind { case matchup, move, alerts }

/// The state text shared by the three widgets, per the boards.
@ViewBuilder
private func hwStateView(kind: HWKind, state: String, p: HWPalette, compact: Bool) -> some View {
  switch (state, kind) {
  case ("signed_out", .matchup): HWMessage(title: "Sign in to see your matchup", detail: compact ? nil : "Open the app to sign in.", button: "Open app", p: p, compact: compact)
  case ("signed_out", .move): HWMessage(title: "Sign in to see your next move", detail: compact ? nil : "Open the app to sign in.", button: "Open app", p: p, compact: compact)
  case ("signed_out", .alerts): HWMessage(title: "Sign in to see your alerts", detail: compact ? nil : "Open the app to sign in.", button: "Open app", p: p, compact: compact)
  case ("no_leagues", .matchup): HWMessage(title: "No league yet", detail: compact ? nil : "Add a league and your matchup shows here.", button: "Add a league", p: p, compact: compact)
  case ("no_leagues", .move): HWMessage(title: "No league yet", detail: compact ? nil : "Add a league and your next move shows here.", button: "Add a league", p: p, compact: compact)
  case ("no_leagues", .alerts): HWMessage(title: "No league yet", detail: compact ? nil : "Add a league and your alerts show here.", button: "Add a league", p: p, compact: compact)
  case ("coming_soon", .matchup): HWMessage(title: "Matchup is coming soon", detail: compact ? "Coming soon." : "This widget will switch on soon. Nothing to do.", button: "Open app", p: p, compact: compact)
  case ("coming_soon", .move): HWMessage(title: "Next move is coming soon", detail: compact ? "Coming soon." : "This widget will switch on soon. Nothing to do.", button: "Open app", p: p, compact: compact)
  case ("coming_soon", .alerts): HWMessage(title: "Alerts are coming soon", detail: compact ? "Coming soon." : "This widget will switch on soon. Nothing to do.", button: "Open app", p: p, compact: compact)
  case (_, .matchup): HWMessage(title: "Open FantasyDesk to load your matchup", detail: nil, button: "Open app", p: p, compact: compact)
  case (_, .move): HWMessage(title: "Open FantasyDesk to load your next move", detail: nil, button: "Open app", p: p, compact: compact)
  case (_, .alerts): HWMessage(title: "Open FantasyDesk to load your alerts", detail: nil, button: "Open app", p: p, compact: compact)
  }
}

private let openURL = "fantasygmlab://widget/open"

private func plainState(_ snap: HWSnapshot?, part: String?) -> String? {
  guard let s = snap, s.signedIn else { return "signed_out" }
  if let p = part, p != "ok" && p != "no_game" && p != "all_clear" { return p }
  return nil
}

// MARK: - My matchup

struct HWMatchupView: View {
  let entry: HWEntry
  @Environment(\.widgetFamily) var family
  @Environment(\.colorScheme) var scheme

  var body: some View {
    let p = scheme == .dark ? HWPalette.dark : HWPalette.light
    let compact = family == .systemSmall
    let snap = entry.snapshot
    let m = snap?.matchup
    Group {
      if let state = plainState(snap, part: m?.state) {
        hwStateView(kind: .matchup, state: state, p: p, compact: compact)
      } else if let m = m, let s = snap {
        if m.state == "no_game" { noGame(m, p, compact) } else { scores(m, s, p, compact) }
      } else {
        hwStateView(kind: .matchup, state: "not_ready", p: p, compact: compact)
      }
    }
    .privacySensitive()
    .dynamicTypeSize(...(compact ? DynamicTypeSize.xLarge : DynamicTypeSize.xxLarge))
    .widgetURL(linkURL(plainState(snap, part: m?.state) == "signed_out" ? openURL : m?.link))
    .hwCard(p.card)
  }

  private func header(_ m: HWMatchup, _ p: HWPalette, _ compact: Bool) -> some View {
    HStack {
      Text(m.leagueName ?? "").font(.caption.weight(.semibold)).foregroundColor(p.secondary).lineLimit(1)
      Spacer(minLength: 4)
      if !compact, let w = m.week { Text("Wk \(w)").font(.caption.weight(.bold)).foregroundColor(p.accent) }
    }
  }

  private func noGame(_ m: HWMatchup, _ p: HWPalette, _ compact: Bool) -> some View {
    VStack(alignment: .leading, spacing: 4) {
      header(m, p, compact)
      Text("No game right now").font(compact ? .footnote.weight(.bold) : .subheadline.weight(.bold)).foregroundColor(p.primary)
      if !compact { Text("Your matchup shows here when games start.").font(.caption).foregroundColor(p.secondary).lineLimit(2) }
      Spacer(minLength: 0)
      Text(updatedText(m.at, now: entry.date, short: compact)).font(.caption2).foregroundColor(p.secondary)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel("\(m.leagueName ?? "Your league"). No game right now. \(updatedText(m.at, now: entry.date))")
  }

  private func scores(_ m: HWMatchup, _ snap: HWSnapshot, _ p: HWPalette, _ compact: Bool) -> some View {
    let old = isStale(m.at, snap, entry.date)
    let myName = compact ? (m.myShort ?? m.myName ?? "") : [m.myName, m.myRecord].compactMap { $0 }.joined(separator: " ")
    let oppName = compact ? (m.oppShort ?? m.oppName ?? "") : [m.oppName, m.oppRecord].compactMap { $0 }.joined(separator: " ")
    return VStack(alignment: .leading, spacing: 4) {
      header(m, p, compact)
      HStack(alignment: .firstTextBaseline) {
        Text(m.myScore ?? "").font(compact ? .title2.weight(.bold) : .largeTitle.weight(.bold))
        Spacer(minLength: 4)
        Text(m.oppScore ?? "").font(compact ? .title2.weight(.bold) : .largeTitle.weight(.bold))
      }
      .foregroundColor(p.primary).lineLimit(1).minimumScaleFactor(0.6)
      HStack {
        Text(myName).lineLimit(1)
        Spacer(minLength: 4)
        Text(oppName).lineLimit(1)
      }
      .font(.caption).foregroundColor(p.secondary)
      if old {
        HStack(spacing: 4) {
          Text("Old").font(.caption2.weight(.bold)).foregroundColor(p.accent)
          Text(compact ? "May be behind" : "Scores may be behind. Open the app to refresh.")
            .font(.caption2).foregroundColor(p.secondary).lineLimit(1).minimumScaleFactor(0.8)
        }
      } else if let w = m.winPct {
        GeometryReader { g in
          ZStack(alignment: .leading) {
            Capsule().fill(p.track)
            Capsule().fill(p.positive).frame(width: g.size.width * CGFloat(w) / 100)
          }
        }
        .frame(height: 5)
        HStack {
          Text("\(w)% to win").font(.caption.weight(.bold)).foregroundColor(p.positive)
          if !compact {
            Spacer(minLength: 4)
            Text(m.marginLine ?? "").font(.caption).foregroundColor(p.secondary)
          }
        }
      } else if let line = m.marginLine {
        Text(line).font(.caption.weight(.semibold)).foregroundColor(p.secondary)
      }
      Spacer(minLength: 0)
      Text(updatedText(m.at, now: entry.date, short: compact && old)).font(.caption2).foregroundColor(p.secondary)
    }
    .opacity(old ? 0.55 : 1)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(matchupLabel(m, old))
  }

  private func matchupLabel(_ m: HWMatchup, _ old: Bool) -> String {
    var parts = ["\(m.leagueName ?? "Your league")", "Week \(m.week.map(String.init) ?? "")".trimmingCharacters(in: .whitespaces)]
    parts.append("\(m.myName ?? "You") \(m.myScore ?? ""), \(m.oppName ?? "Opponent") \(m.oppScore ?? "")")
    if let line = m.marginLine { parts.append(line) }
    if !old, let w = m.winPct { parts.append("\(w) percent chance to win") }
    if old { parts.append("Scores may be behind") }
    parts.append(updatedText(m.at, now: entry.date))
    return parts.joined(separator: ". ")
  }
}

// MARK: - Next move

struct HWMoveView: View {
  let entry: HWEntry
  @Environment(\.widgetFamily) var family
  @Environment(\.colorScheme) var scheme

  var body: some View {
    let p = scheme == .dark ? HWPalette.dark : HWPalette.light
    let compact = family == .systemSmall
    let snap = entry.snapshot
    let mv = snap?.move
    Group {
      if let state = plainState(snap, part: mv?.state) {
        hwStateView(kind: .move, state: state, p: p, compact: compact)
      } else if let mv = mv {
        if mv.state == "all_clear" { clear(mv, p, compact) } else { move(mv, p, compact) }
      } else {
        hwStateView(kind: .move, state: "not_ready", p: p, compact: compact)
      }
    }
    .privacySensitive()
    .dynamicTypeSize(...(compact ? DynamicTypeSize.xLarge : DynamicTypeSize.xxLarge))
    .widgetURL(linkURL(plainState(snap, part: mv?.state) == "signed_out" ? openURL : mv?.link))
    .hwCard(p.card)
  }

  private func clear(_ mv: HWMove, _ p: HWPalette, _ compact: Bool) -> some View {
    VStack(alignment: .leading, spacing: 4) {
      Text("Next move").font(.caption.weight(.semibold)).foregroundColor(p.secondary)
      Text("Nothing needs you right now").font(compact ? .footnote.weight(.bold) : .subheadline.weight(.bold)).foregroundColor(p.primary).lineLimit(3)
      if !compact { Text("We check your leagues every few hours.").font(.caption).foregroundColor(p.secondary) }
      Spacer(minLength: 0)
      Text(updatedText(mv.at, now: entry.date, prefix: compact ? "Checked" : "Updated")).font(.caption2).foregroundColor(p.secondary)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel("Next move. Nothing needs you right now. \(updatedText(mv.at, now: entry.date))")
  }

  private func move(_ mv: HWMove, _ p: HWPalette, _ compact: Bool) -> some View {
    let deadlineOpen = (mv.deadlineAt ?? .infinity) > entry.date.timeIntervalSince1970 * 1000
    let deadline: String? = deadlineOpen ? mv.deadlineText.map { (compact ? "By " : "Do it by ") + $0 } : nil
    let head = "Next move" + (mv.kindLabel.map { " \u{00B7} \($0)" } ?? "")
    return VStack(alignment: .leading, spacing: 4) {
      HStack {
        Text(head).font(.caption.weight(.semibold)).foregroundColor(p.secondary).lineLimit(1)
        if !compact {
          Spacer(minLength: 4)
          Text(mv.leagueName ?? "").font(.caption.weight(.semibold)).foregroundColor(p.secondary).lineLimit(1)
        }
      }
      if compact {
        if let i = mv.initials, !i.isEmpty { HWInitials(initials: i, p: p) }
        Text(mv.headline ?? "").font(.footnote.weight(.bold)).foregroundColor(p.primary).lineLimit(3)
      } else {
        HStack(spacing: 8) {
          if let i = mv.initials, !i.isEmpty { HWInitials(initials: i, p: p) }
          Text(mv.headline ?? "").font(.subheadline.weight(.bold)).foregroundColor(p.primary).lineLimit(2)
        }
        if let r = mv.reason { Text(r).font(.caption).foregroundColor(p.secondary).lineLimit(2) }
      }
      if let d = deadline { Text(d).font(.caption.weight(.bold)).foregroundColor(p.accent) }
      Spacer(minLength: 0)
      Text(updatedText(mv.at, now: entry.date, short: compact)).font(.caption2).foregroundColor(p.secondary)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(
      ["Next move", mv.kindLabel, mv.leagueName, mv.headline, mv.reason, deadline, updatedText(mv.at, now: entry.date)]
        .compactMap { $0 }.joined(separator: ". "))
  }
}

// MARK: - Alerts

struct HWAlertsView: View {
  let entry: HWEntry
  @Environment(\.widgetFamily) var family
  @Environment(\.colorScheme) var scheme

  var body: some View {
    let p = scheme == .dark ? HWPalette.dark : HWPalette.light
    let compact = family == .systemSmall
    let snap = entry.snapshot
    let a = snap?.alerts
    Group {
      if let state = plainState(snap, part: a?.state) {
        hwStateView(kind: .alerts, state: state, p: p, compact: compact)
      } else if let a = a {
        content(a, p, compact)
      } else {
        hwStateView(kind: .alerts, state: "not_ready", p: p, compact: compact)
      }
    }
    .privacySensitive()
    .dynamicTypeSize(...(compact ? DynamicTypeSize.xLarge : DynamicTypeSize.xxLarge))
    .widgetURL(linkURL(plainState(snap, part: a?.state) == "signed_out" ? openURL : a?.link))
    .hwCard(p.card)
  }

  private func dot(_ injury: String?, _ p: HWPalette) -> Color {
    switch injury {
    case "out": return p.red
    case "questionable": return p.amber
    default: return p.accent
    }
  }

  private func content(_ a: HWAlerts, _ p: HWPalette, _ compact: Bool) -> some View {
    let items = Array((a.items ?? []).prefix(compact ? 2 : 3))
    let count = a.newCount ?? 0
    let head = compact ? "Alerts" + (count > 0 ? " \u{00B7} \(count) new" : "") : "Alerts \u{00B7} \(a.leagueName ?? "")"
    return VStack(alignment: .leading, spacing: compact ? 5 : 4) {
      HStack {
        Text(head).font(.caption.weight(.semibold)).foregroundColor(p.secondary).lineLimit(1)
        if !compact, count > 0 {
          Spacer(minLength: 4)
          Text("\(count) new").font(.caption.weight(.bold)).foregroundColor(p.accent)
        }
      }
      if items.isEmpty {
        Text("No new alerts").font(.footnote.weight(.bold)).foregroundColor(p.primary)
        if !compact { Text("You are all caught up.").font(.caption).foregroundColor(p.secondary) }
      } else {
        ForEach(Array(items.enumerated()), id: \.offset) { i, row in
          if !compact, i > 0 { Divider() }
          HStack(alignment: .top, spacing: 6) {
            Circle().fill(dot(row.injury, p)).frame(width: 7, height: 7).padding(.top, 5)
            Text(row.title).font(compact ? .footnote : .footnote.weight(.medium))
              .foregroundColor(p.primary).lineLimit(compact ? 2 : 1)
          }
        }
      }
      Spacer(minLength: 0)
      Text(updatedText(a.at, now: entry.date, short: compact)).font(.caption2).foregroundColor(p.secondary)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(alertsLabel(a, items))
  }

  private func alertsLabel(_ a: HWAlerts, _ items: [HWAlertRow]) -> String {
    var parts = ["Alerts", a.leagueName ?? ""]
    if let c = a.newCount, c > 0 { parts.append("\(c) new") }
    if items.isEmpty { parts.append("No new alerts") }
    for row in items {
      let tag = row.injury == "out" ? "Out. " : (row.injury == "questionable" ? "Questionable. " : "")
      parts.append(tag + row.title)
    }
    parts.append(updatedText(a.at, now: entry.date))
    return parts.filter { !$0.isEmpty }.joined(separator: ". ")
  }
}

// MARK: - Widgets

struct FantasyDeskMatchupWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "FantasyDeskMatchup", provider: HWProvider()) { entry in HWMatchupView(entry: entry) }
      .configurationDisplayName("My matchup")
      .description("Your score, your opponent's score and the time it was last updated.")
      .supportedFamilies([.systemSmall, .systemMedium])
  }
}

struct FantasyDeskNextMoveWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "FantasyDeskNextMove", provider: HWProvider()) { entry in HWMoveView(entry: entry) }
      .configurationDisplayName("Next move")
      .description("The next thing to do in your leagues, and by when.")
      .supportedFamilies([.systemSmall, .systemMedium])
  }
}

struct FantasyDeskHomeAlertsWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "FantasyDeskHomeAlerts", provider: HWProvider()) { entry in HWAlertsView(entry: entry) }
      .configurationDisplayName("League alerts")
      .description("The newest alerts for your league.")
      .supportedFamilies([.systemSmall, .systemMedium])
  }
}
