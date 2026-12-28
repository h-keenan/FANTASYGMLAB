import SwiftUI
import WidgetKit

// FD_HOME_WIDGETS / FD_LIVE_ACTIVITIES are set as Swift compilation conditions on the extension target by
// plugins/withLiveActivities.js, one per switch that was on at prebuild time.
@main
struct FantasyDeskWidgetBundle: WidgetBundle {
  var body: some Widget {
    #if FD_HOME_WIDGETS
    FantasyDeskMatchupWidget()
    FantasyDeskNextMoveWidget()
    FantasyDeskHomeAlertsWidget()
    #else
    FantasyDeskAlertsWidget()
    #endif
    #if FD_LIVE_ACTIVITIES
    if #available(iOS 16.2, *) {
      FantasyDeskLiveActivityWidget()
    }
    #endif
  }
}
