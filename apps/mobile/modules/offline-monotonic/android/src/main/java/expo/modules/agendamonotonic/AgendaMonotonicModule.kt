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
  private val pendingMarker = "PENDING\n".toByteArray(Charsets.UTF_8)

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
        OsConstants.O_RDONLY or OsConstants.O_NOFOLLOW,
        0
      )
      try {
        val stat = Os.fstat(descriptor)
        if (!OsConstants.S_ISDIR(stat.st_mode)) return false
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
      Os.remove(path)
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

  private fun markerPath(directory: File, handle: String): String =
    File(directory, "agenda-offline-purge-$handle.v1").path

  private fun markerTempPath(directory: File, handle: String): String =
    File(directory, "agenda-offline-purge-$handle.v1.tmp").path

  /** Returns absent/regular/unconfirmed using lstat so dangling links are visible. */
  private fun regularFileState(path: String): String {
    return try {
      val stat = Os.lstat(path)
      if ((stat.st_mode and OsConstants.S_IFMT) == OsConstants.S_IFREG)
        "regular"
      else
        "unconfirmed"
    } catch (error: ErrnoException) {
      if (error.errno == OsConstants.ENOENT) "absent" else "unconfirmed"
    } catch (_: Exception) {
      "unconfirmed"
    }
  }

  /** Reads a fixed marker through O_NOFOLLOW and verifies type, size and exact bytes. */
  private fun readMarkerFile(path: String): String {
    val state = regularFileState(path)
    if (state == "absent") return "absent"
    if (state != "regular") return "unconfirmed"
    val descriptor = try {
      Os.open(path, OsConstants.O_RDONLY or OsConstants.O_NOFOLLOW, 0)
    } catch (_: Exception) {
      return "unconfirmed"
    }
    return try {
      val stat = Os.fstat(descriptor)
      if (
        (stat.st_mode and OsConstants.S_IFMT) != OsConstants.S_IFREG ||
        stat.st_size != pendingMarker.size.toLong()
      )
        return "unconfirmed"
      val bytes = ByteArray(pendingMarker.size)
      var offset = 0
      while (offset < bytes.size) {
        val count = Os.read(descriptor, bytes, offset, bytes.size - offset)
        if (count <= 0) return "unconfirmed"
        offset += count
      }
      if (bytes.contentEquals(pendingMarker)) "pending" else "unconfirmed"
    } catch (_: Exception) {
      "unconfirmed"
    } finally {
      try {
        Os.close(descriptor)
      } catch (_: Exception) {
        // A close error is conservatively handled by future marker readback.
      }
    }
  }

  /** A leftover valid temp file is itself a pending intent after a crash. */
  private fun readPurgeMarker(directory: File, handle: String): String {
    val primary = readMarkerFile(markerPath(directory, handle))
    val temporary = readMarkerFile(markerTempPath(directory, handle))
    if (primary == "unconfirmed" || temporary == "unconfirmed") return "unconfirmed"
    if (primary != "pending" && temporary != "pending") return "absent"
    // A marker that survived interruption is fsynced again before it authorizes cleanup.
    return if (syncDirectory(directory)) "pending" else "unconfirmed"
  }

  /** Creates and fsyncs a temp marker without following existing paths. */
  private fun createPendingTemp(path: String): Boolean {
    if (regularFileState(path) != "absent") return false
    val descriptor = try {
      Os.open(
        path,
        OsConstants.O_WRONLY or OsConstants.O_CREAT or OsConstants.O_EXCL or OsConstants.O_NOFOLLOW,
        0x180 // 0600: app-private marker, no group or world access.
      )
    } catch (_: Exception) {
      return false
    }
    var durable = false
    try {
      var offset = 0
      while (offset < pendingMarker.size) {
        val count = Os.write(descriptor, pendingMarker, offset, pendingMarker.size - offset)
        if (count <= 0) return false
        offset += count
      }
      Os.fsync(descriptor)
      durable = true
    } catch (_: Exception) {
      return false
    } finally {
      try {
        Os.close(descriptor)
      } catch (_: Exception) {
        durable = false
      }
    }
    return durable && readMarkerFile(path) == "pending"
  }

  override fun definition() = ModuleDefinition {
    Name("AgendaMonotonicCandidate")
    AsyncFunction("databaseDirectory") {
      offlineDirectory()?.path
    }
    AsyncFunction("readPurgeMarker") { handle: String ->
      val directory = offlineDirectory()
      if (directory == null || !handlePattern.matches(handle)) "unconfirmed"
      else readPurgeMarker(directory, handle)
    }
    AsyncFunction("markPurgeMarker") { handle: String ->
      val directory = offlineDirectory()
      if (directory == null || !handlePattern.matches(handle))
        return@AsyncFunction "unconfirmed"
      val state = readPurgeMarker(directory, handle)
      if (state != "absent") return@AsyncFunction state
      val temporary = markerTempPath(directory, handle)
      val target = markerPath(directory, handle)
      if (!createPendingTemp(temporary) || readMarkerFile(target) != "absent")
        return@AsyncFunction "unconfirmed"
      try {
        // link is exclusive: it cannot overwrite a marker created by another operation.
        Os.link(temporary, target)
      } catch (_: Exception) {
        return@AsyncFunction readPurgeMarker(directory, handle)
      }
      val tempRemoved = deleteRegularFileOrConfirmMissing(temporary)
      if (!tempRemoved || !syncDirectory(directory)) return@AsyncFunction "unconfirmed"
      readPurgeMarker(directory, handle)
    }
    AsyncFunction("clearPurgeMarker") { handle: String ->
      val directory = offlineDirectory()
      if (directory == null || !handlePattern.matches(handle))
        return@AsyncFunction "unconfirmed"
      val state = readPurgeMarker(directory, handle)
      if (state == "unconfirmed") return@AsyncFunction "unconfirmed"
      val primaryRemoved = deleteRegularFileOrConfirmMissing(markerPath(directory, handle))
      val tempRemoved = deleteRegularFileOrConfirmMissing(markerTempPath(directory, handle))
      if (!primaryRemoved || !tempRemoved || !syncDirectory(directory))
        return@AsyncFunction "unconfirmed"
      if (readPurgeMarker(directory, handle) == "absent") "absent" else "unconfirmed"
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
