package expo.modules.agendamonotonic

import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import android.system.ErrnoException
import android.system.Os
import android.system.OsConstants
import java.io.File
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.UUID

/** Process-local continuity only; never exports wall-clock time. */
class AgendaMonotonicModule : Module() {
  private val processToken = UUID.randomUUID().toString()
  private val handlePattern = Regex("^[a-f0-9]{32}$")

  private fun offlineDirectory(): File? {
    val context = appContext.reactContext ?: return null
    val directory = context.noBackupFilesDir.canonicalFile
    if (!directory.isDirectory) return null
    return directory
  }

  /** fsync after exact-path deletion so a successful result includes directory metadata. */
  private fun syncDirectory(directory: File): Boolean {
    return try {
      val descriptor = Os.open(
        directory.path,
        OsConstants.O_RDONLY or OsConstants.O_DIRECTORY,
        0
      )
      try {
        Os.fsync(descriptor)
      } finally {
        Os.close(descriptor)
      }
      true
    } catch (_: Exception) {
      false
    }
  }

  /** Removes only regular files; lstat observes broken symlinks without following them. */
  private fun deleteRegularFileOrConfirmMissing(path: String): Boolean {
    try {
      val before = Os.lstat(path)
      if ((before.st_mode and OsConstants.S_IFMT) != OsConstants.S_IFREG)
        return false
      Os.unlink(path)
    } catch (error: ErrnoException) {
      if (error.errno != OsConstants.ENOENT) return false
    } catch (_: Exception) {
      return false
    }
    return try {
      Os.lstat(path)
      false
    } catch (error: ErrnoException) {
      error.errno == OsConstants.ENOENT
    } catch (_: Exception) {
      false
    }
  }

  override fun definition() = ModuleDefinition {
    Name("AgendaMonotonicCandidate")
    AsyncFunction("databaseDirectory") {
      offlineDirectory()?.path
    }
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
    AsyncFunction("removeAndConfirm") { handle: String ->
      val directory = offlineDirectory()
        ?: return@AsyncFunction mapOf("error" to "unavailable")
      if (!handlePattern.matches(handle))
        return@AsyncFunction mapOf("error" to "invalid-handle")

      val database = File(directory, "agenda-offline-$handle.db")
      if (database.absoluteFile.parentFile.canonicalFile != directory)
        return@AsyncFunction mapOf("error" to "invalid-path")
      val targets = listOf(
        "database" to database,
        "wal" to File(database.path + "-wal"),
        "shm" to File(database.path + "-shm"),
        "journal" to File(database.path + "-journal")
      )
      val removed = targets.map { (_, file) ->
        deleteRegularFileOrConfirmMissing(file.path)
      }.toBooleanArray()
      val durable = removed.all { it } && syncDirectory(directory)
      mapOf(
        "handle" to handle,
        "database" to (if (removed[0]) "absent" else "unconfirmed"),
        "wal" to (if (removed[1]) "absent" else "unconfirmed"),
        "shm" to (if (removed[2]) "absent" else "unconfirmed"),
        "journal" to (if (removed[3]) "absent" else "unconfirmed"),
        // noBackupFilesDir excludes Android Auto Backup, but does not prove historical/OEM transfer copies absent.
        "backups" to "unconfirmed",
        "durable" to durable
      )
    }
  }
}
