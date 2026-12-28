import Foundation

/// Shared by the app target (bridge/) and the widget extension target. Compiled only in builds prebuilt with
/// FANTASYDESK_HOME_WIDGETS=1. The model mirrors HomeWidgetSnapshot in mobile/src/lib/homeWidgetSnapshot.ts
/// (the app writes it, the widgets only read it; a widget never holds a login or calls the server).
enum FantasyDeskHomeShared {
  /// Must equal the App Group created in the Apple developer portal.
  static let appGroup = "group.com.fantasygmlab.app"
  static let snapshotKey = "homeWidgetSnapshot"
}

struct HWSnapshot: Codable {
  let v: Int
  let signedIn: Bool
  let updatedAt: Double
  let staleAfterMs: Double
  let matchup: HWMatchup?
  let move: HWMove?
  let alerts: HWAlerts?
}

struct HWMatchup: Codable {
  let state: String
  let at: Double
  let leagueName: String?
  let week: Int?
  let myName: String?
  let myShort: String?
  let myRecord: String?
  let myScore: String?
  let oppName: String?
  let oppShort: String?
  let oppRecord: String?
  let oppScore: String?
  let winPct: Int?
  let marginLine: String?
  let link: String
}

struct HWMove: Codable {
  let state: String
  let at: Double
  let kindLabel: String?
  let leagueName: String?
  let headline: String?
  let reason: String?
  let initials: [String]?
  let deadlineText: String?
  let deadlineAt: Double?
  let link: String
}

struct HWAlertRow: Codable {
  let title: String
  let injury: String?
}

struct HWAlerts: Codable {
  let state: String
  let at: Double
  let leagueName: String?
  let newCount: Int?
  let items: [HWAlertRow]?
  let link: String
}

enum HWStore {
  static func load() -> HWSnapshot? {
    guard
      let defaults = UserDefaults(suiteName: FantasyDeskHomeShared.appGroup),
      let json = defaults.string(forKey: FantasyDeskHomeShared.snapshotKey),
      let data = json.data(using: .utf8),
      let snap = try? JSONDecoder().decode(HWSnapshot.self, from: data),
      snap.v == 1
    else { return nil }
    return snap
  }
}
