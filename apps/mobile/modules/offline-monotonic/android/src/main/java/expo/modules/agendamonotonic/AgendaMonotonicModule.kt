package expo.modules.agendamonotonic

import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.UUID

/** Process-local continuity only; never exports wall-clock time. */
class AgendaMonotonicModule : Module() {
  private val processToken = UUID.randomUUID().toString()

  override fun definition() = ModuleDefinition {
    Name("AgendaMonotonicCandidate")
    AsyncFunction("sample") {
      val context = appContext.reactContext ?: return@AsyncFunction null
      if (Build.VERSION.SDK_INT < 24) return@AsyncFunction null
      try {
        val before = Settings.Global.getInt(context.contentResolver, Settings.Global.BOOT_COUNT)
        val elapsed = SystemClock.elapsedRealtime()
        val after = Settings.Global.getInt(context.contentResolver, Settings.Global.BOOT_COUNT)
        if (before < 0 || before != after || elapsed < 0) null else mapOf(
          "source" to "android.elapsedRealtime.bootCount",
          "processToken" to processToken,
          "bootCount" to before,
          "elapsedMs" to elapsed.toDouble()
        )
      } catch (_: Exception) { null }
    }
  }
}
