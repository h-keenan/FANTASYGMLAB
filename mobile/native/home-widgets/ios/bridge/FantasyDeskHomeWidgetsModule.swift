import Foundation
import React
import WidgetKit

/// Thin RN bridge: stores the widget snapshot JSON in the shared App Group and asks WidgetKit to reload.
/// Only compiled into builds prebuilt with FANTASYDESK_HOME_WIDGETS=1.
@objc(FantasyDeskHomeWidgets)
class FantasyDeskHomeWidgets: NSObject {
  @objc static func requiresMainQueueSetup() -> Bool { false }

  @objc(write:resolver:rejecter:)
  func write(_ json: String, resolver resolve: RCTPromiseResolveBlock, rejecter reject: RCTPromiseRejectBlock) {
    guard let defaults = UserDefaults(suiteName: FantasyDeskHomeShared.appGroup) else {
      reject("no_app_group", "App Group unavailable", nil)
      return
    }
    defaults.set(json, forKey: FantasyDeskHomeShared.snapshotKey)
    WidgetCenter.shared.reloadAllTimelines()
    resolve(true)
  }

  /// Sign-out, account switch and account deletion: remove everything, then reload so widgets show "Sign in".
  @objc(clear:rejecter:)
  func clear(_ resolve: RCTPromiseResolveBlock, rejecter reject: RCTPromiseRejectBlock) {
    UserDefaults(suiteName: FantasyDeskHomeShared.appGroup)?.removeObject(forKey: FantasyDeskHomeShared.snapshotKey)
    WidgetCenter.shared.reloadAllTimelines()
    resolve(true)
  }
}
