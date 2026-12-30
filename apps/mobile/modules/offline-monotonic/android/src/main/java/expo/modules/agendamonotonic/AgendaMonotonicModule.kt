package expo.modules.agendamonotonic

import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import android.content.pm.ApplicationInfo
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
  private val registeredScope = "REGISTERED\n".toByteArray(Charsets.UTF_8)
  private val offlineNamespace = "agenda-offline-v1"

  private fun directoryState(path: String): String {
    return try {
      val stat = Os.lstat(path)
      if (OsConstants.S_ISDIR(stat.st_mode)) "directory" else "unconfirmed"
    } catch (error: ErrnoException) {
      if (error.errno == OsConstants.ENOENT) "absent" else "unconfirmed"
    } catch (_: Exception) {
      "unconfirmed"
    }
  }

  private fun verifiedDirectory(path: String): Boolean {
    if (directoryState(path) != "directory") return false
    val descriptor = try {
      Os.open(path, OsConstants.O_RDONLY or OsConstants.O_NOFOLLOW, 0)
    } catch (_: Exception) {
      return false
    }
    return try {
      OsConstants.S_ISDIR(Os.fstat(descriptor).st_mode)
    } catch (_: Exception) {
      false
    } finally {
      try {
        Os.close(descriptor)
      } catch (_: Exception) {
        // The next no-follow open will fail closed if the directory is unavailable.
      }
    }
  }

  private fun offlineDirectory(create: Boolean = true): File? {
    val context = appContext.reactContext ?: return null
    val root = context.noBackupFilesDir.canonicalFile
    if (!verifiedDirectory(root.path)) return null
    val directory = File(root, offlineNamespace).absoluteFile
    val parent = directory.parentFile ?: return null
    if (parent.canonicalFile != root) return null
    if (directoryState(directory.path) == "absent") {
      if (!create || (!directory.mkdir() && directoryState(directory.path) != "directory"))
        return null
      if (!syncDirectory(root)) return null
    }
    if (
      !verifiedDirectory(directory.path) ||
      directory.canonicalFile != directory ||
      !syncDirectory(root)
    )
      return null
    return directory
  }

  private fun standardBackupExclusion(directory: File): Boolean {
    val context = appContext.reactContext ?: return false
    val root = context.noBackupFilesDir.canonicalFile
    val parent = directory.parentFile ?: return false
    return (
      directory.name == offlineNamespace &&
      parent.canonicalFile == root &&
      (context.applicationInfo.flags and ApplicationInfo.FLAG_ALLOW_BACKUP) == 0
    )
  }

  private fun unconfirmedPurgeReport(handle: String) = mapOf(
    "handle" to handle,
    "scopeVersion" to "unconfirmed",
    "standardBackupExclusion" to "unconfirmed",
    "database" to "unconfirmed",
    "wal" to "unconfirmed",
    "shm" to "unconfirmed",
    "journal" to "unconfirmed",
    "backups" to "unconfirmed",
    "durable" to false
  )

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

  private fun scopePath(directory: File, handle: String): String =
    File(directory, "agenda-offline-scope-$handle.v1").path

  private fun scopeTempPath(directory: File, handle: String): String =
    File(directory, "agenda-offline-scope-$handle.v1.tmp").path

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

  /** Reads a fixed state file through O_NOFOLLOW and verifies type, size and exact bytes. */
  private fun readFixedFile(path: String, expected: ByteArray): String {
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
        stat.st_size != expected.size.toLong()
      )
        return "unconfirmed"
      val bytes = ByteArray(expected.size)
      var offset = 0
      while (offset < bytes.size) {
        val count = Os.read(descriptor, bytes, offset, bytes.size - offset)
        if (count <= 0) return "unconfirmed"
        offset += count
      }
      if (bytes.contentEquals(expected)) "match" else "unconfirmed"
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

  private fun readMarkerFile(path: String): String =
    when (readFixedFile(path, pendingMarker)) {
      "absent" -> "absent"
      "match" -> "pending"
      else -> "unconfirmed"
    }

  private fun scopeIsRegistered(directory: File, handle: String): Boolean =
    readFixedFile(scopePath(directory, handle), registeredScope) == "match" &&
      readFixedFile(scopeTempPath(directory, handle), registeredScope) == "absent"

  private fun scopeDatabaseFilesAbsent(directory: File, handle: String): Boolean {
    val database = File(directory, "agenda-offline-$handle.db")
    return listOf(
      database,
      File(database.path + "-wal"),
      File(database.path + "-shm"),
      File(database.path + "-journal")
    ).all { regularFileState(it.path) == "absent" }
  }

  @Synchronized
  private fun writeFixedFile(
    directory: File,
    target: String,
    temporary: String,
    contents: ByteArray
  ): Boolean {
    var targetState = readFixedFile(target, contents)
    var temporaryState = readFixedFile(temporary, contents)
    if (targetState == "unconfirmed" || temporaryState == "unconfirmed") return false
    if (targetState == "match" && temporaryState == "absent")
      return syncDirectory(directory) && readFixedFile(target, contents) == "match"
    if (temporaryState == "absent") {
      if (!createFixedTemp(temporary, contents)) return false
      temporaryState = readFixedFile(temporary, contents)
    }
    if (temporaryState != "match") return false
    if (targetState == "match") {
      return deleteRegularFileOrConfirmMissing(temporary) &&
        syncDirectory(directory) &&
        readFixedFile(target, contents) == "match" &&
        readFixedFile(temporary, contents) == "absent"
    }
    targetState = readFixedFile(target, contents)
    if (targetState != "absent") return false
    // Android denies hard links from app processes. The source and destination
    // share this app-private directory; rename publishes the fsynced bytes
    // atomically while concurrent publications are serialized.
    try {
      Os.rename(temporary, target)
    } catch (_: Exception) {
      return false
    }
    return syncDirectory(directory) &&
      readFixedFile(target, contents) == "match" &&
      readFixedFile(temporary, contents) == "absent"
  }

  /** A leftover valid temp file is itself a pending intent after a crash. */
  private fun readPurgeMarker(directory: File, handle: String): String {
    if (
      !scopeIsRegistered(directory, handle) ||
      !standardBackupExclusion(directory)
    ) return "unconfirmed"
    val primary = readMarkerFile(markerPath(directory, handle))
    val temporary = readMarkerFile(markerTempPath(directory, handle))
    if (primary == "unconfirmed" || temporary == "unconfirmed") return "unconfirmed"
    if (primary != "pending" && temporary != "pending") return "absent"
    // A marker that survived interruption is fsynced again before it authorizes cleanup.
    return if (syncDirectory(directory)) "pending" else "unconfirmed"
  }

  /** Creates and fsyncs a temp state file without following existing paths. */
  private fun createFixedTemp(path: String, contents: ByteArray): Boolean {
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
      while (offset < contents.size) {
        val count = Os.write(descriptor, contents, offset, contents.size - offset)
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
    return durable && readFixedFile(path, contents) == "match"
  }

  override fun definition() = ModuleDefinition {
    Name("AgendaMonotonicCandidate")
    AsyncFunction("canInitializeOfflineLedger") {
      val context = appContext.reactContext ?: return@AsyncFunction false
      val root = context.noBackupFilesDir.canonicalFile
      val namespace = File(root, offlineNamespace).absoluteFile
      verifiedDirectory(root.path) &&
        standardBackupExclusion(namespace) &&
        directoryState(namespace.path) == "absent"
    }
    AsyncFunction("registerOfflineScope") { handle: String ->
      val directory = offlineDirectory()
      if (
        directory == null ||
        !handlePattern.matches(handle) ||
        !standardBackupExclusion(directory)
      )
        return@AsyncFunction "unconfirmed"
      val registrationState = readFixedFile(scopePath(directory, handle), registeredScope)
      val temporaryState = readFixedFile(scopeTempPath(directory, handle), registeredScope)
      if (registrationState == "unconfirmed" || temporaryState == "unconfirmed")
        return@AsyncFunction "unconfirmed"
      val alreadyRegistered =
        registrationState == "match" && temporaryState == "absent"
      if (!alreadyRegistered && !scopeDatabaseFilesAbsent(directory, handle))
        return@AsyncFunction "unconfirmed"
      if (
        writeFixedFile(
          directory,
          scopePath(directory, handle),
          scopeTempPath(directory, handle),
          registeredScope
        )
      ) "android-no-backup-v1" else "unconfirmed"
    }
    AsyncFunction("databaseDirectory") { handle: String ->
      val directory = offlineDirectory(create = false)
      if (
        directory == null ||
        !handlePattern.matches(handle) ||
        !scopeIsRegistered(directory, handle) ||
        !standardBackupExclusion(directory)
      ) null else directory.path
    }
    AsyncFunction("readPurgeMarker") { handle: String ->
      val directory = offlineDirectory(create = false)
      if (directory == null || !handlePattern.matches(handle)) "unconfirmed"
      else readPurgeMarker(directory, handle)
    }
    AsyncFunction("markPurgeMarker") { handle: String ->
      val directory = offlineDirectory(create = false)
      if (directory == null || !handlePattern.matches(handle))
        return@AsyncFunction "unconfirmed"
      val state = readPurgeMarker(directory, handle)
      if (state != "absent") return@AsyncFunction state
      val temporary = markerTempPath(directory, handle)
      val target = markerPath(directory, handle)
      if (!writeFixedFile(directory, target, temporary, pendingMarker))
        "unconfirmed" else readPurgeMarker(directory, handle)
    }
    AsyncFunction("clearPurgeMarker") { handle: String ->
      val directory = offlineDirectory(create = false)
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
      val directory = offlineDirectory(create = false)
      if (
        directory == null ||
        !handlePattern.matches(handle) ||
        !scopeIsRegistered(directory, handle)
      ) return@AsyncFunction unconfirmedPurgeReport(handle)

      val standardExcluded = standardBackupExclusion(directory)
      if (!standardExcluded) return@AsyncFunction unconfirmedPurgeReport(handle)

      val database = File(directory, "agenda-offline-$handle.db")
      val parent = database.absoluteFile.parentFile
        ?: return@AsyncFunction unconfirmedPurgeReport(handle)
      if (parent.canonicalFile != directory)
        return@AsyncFunction unconfirmedPurgeReport(handle)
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
        "scopeVersion" to "android-no-backup-v1",
        "standardBackupExclusion" to "confirmed",
        "database" to (if (removed[0]) "absent" else "unconfirmed"),
        "wal" to (if (removed[1]) "absent" else "unconfirmed"),
        "shm" to (if (removed[2]) "absent" else "unconfirmed"),
        "journal" to (if (removed[3]) "absent" else "unconfirmed"),
        // No local scan can establish whether an OEM or historical copy exists.
        "backups" to "unconfirmed",
        "durable" to durable
      )
    }
  }
}
