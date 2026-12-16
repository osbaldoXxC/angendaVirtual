#define _GNU_SOURCE
#include <errno.h>
#include <limits.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/syscall.h>
#include <time.h>
#include <unistd.h>

static bool is_target_backend(const char *work)
{
    char marker[PATH_MAX];
    int length = snprintf(marker, sizeof(marker), "%s/hold.pid", work);
    if (length <= 0 || (size_t) length >= sizeof(marker))
        return false;

    FILE *file = fopen(marker, "r");
    if (file == NULL)
        return false;

    long target = -1;
    int parsed = fscanf(file, "%ld", &target);
    fclose(file);
    return parsed == 1 && target == (long) getpid();
}

static bool is_wal_file(int fd)
{
    char descriptor[64];
    char filename[PATH_MAX];
    snprintf(descriptor, sizeof(descriptor), "/proc/self/fd/%d", fd);
    ssize_t bytes = readlink(descriptor, filename, sizeof(filename) - 1);
    if (bytes <= 0)
        return false;

    filename[bytes] = '\0';
    return strstr(filename, "/pg_wal/") != NULL;
}

/* Loaded only by the disposable PostgreSQL used in verify-local-wal-flush.sh. */
int fdatasync(int fd)
{
    const char *work = getenv("AGENDA_RPO_WAL_PROBE_DIR");
    if (work == NULL || !is_target_backend(work) || !is_wal_file(fd))
        return (int) syscall(SYS_fdatasync, fd);

    char release[PATH_MAX];
    int length = snprintf(release, sizeof(release), "%s/release", work);
    if (length <= 0 || (size_t) length >= sizeof(release)) {
        errno = ENAMETOOLONG;
        return -1;
    }

    const struct timespec pause = { .tv_nsec = 25000000L };
    for (int attempt = 0; attempt < 800 && access(release, F_OK) != 0; attempt++)
        nanosleep(&pause, NULL);

    length = snprintf(release, sizeof(release), "%s/sync-started", work);
    if (length <= 0 || (size_t) length >= sizeof(release)) {
        errno = ENAMETOOLONG;
        return -1;
    }
    FILE *started = fopen(release, "w");
    if (started == NULL || fclose(started) != 0)
        return -1;

    return (int) syscall(SYS_fdatasync, fd);
}
