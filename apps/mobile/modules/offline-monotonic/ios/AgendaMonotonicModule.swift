import ExpoModulesCore
import Foundation
import Darwin

/** A fresh token on module construction deliberately invalidates old anchors. */
public final class AgendaMonotonicModule: Module {
  private let processToken = UUID().uuidString.lowercased()

  public func definition() -> ModuleDefinition {
    Name("AgendaMonotonicCandidate")
    AsyncFunction("sample") { () -> [String: Any]? in
      var timebase = mach_timebase_info_data_t()
      guard mach_timebase_info(&timebase) == KERN_SUCCESS, timebase.denom != 0 else { return nil }
      let ticks = mach_continuous_time()
      let elapsed = floor(Double(ticks) * Double(timebase.numer) / Double(timebase.denom) / 1_000_000.0)
      guard elapsed.isFinite, elapsed >= 0, elapsed <= Double(9_007_199_254_740_991) else { return nil }
      return ["source": "ios.machContinuousTime.processOnly", "processToken": self.processToken, "bootCount": NSNull(), "elapsedMs": elapsed]
    }
  }
}
