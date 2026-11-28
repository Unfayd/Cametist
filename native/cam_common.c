#include "cam_common.h"

#include <errno.h>
#include <stdlib.h>
#include <string.h>

#ifdef _WIN32
#include <direct.h>
#include <sys/stat.h>
#define CAM_MKDIR(p) _mkdir(p)
#else
#include <sys/stat.h>
#include <sys/types.h>
#define CAM_MKDIR(p) mkdir(p, 0755)
#endif

int cam_buf_init(cam_buf *b, size_t cap) {
    if (cap < 64) cap = 64;
    b->data = (unsigned char *)malloc(cap);
    if (!b->data) return -1;
    b->len = 0;
    b->cap = cap;
    return 0;
}

int cam_buf_reserve(cam_buf *b, size_t extra) {
    if (b->len + extra <= b->cap) return 0;
    size_t cap = b->cap ? b->cap : 64;
    while (cap < b->len + extra) {
        if (cap > (size_t)-1 / 2) return -1;
        cap *= 2;
    }
    unsigned char *p = (unsigned char *)realloc(b->data, cap);
    if (!p) return -1;
    b->data = p;
    b->cap = cap;
    return 0;
}

int cam_buf_append(cam_buf *b, const void *src, size_t n) {
    if (cam_buf_reserve(b, n) != 0) return -1;
    memcpy(b->data + b->len, src, n);
    b->len += n;
    return 0;
}

void cam_buf_free(cam_buf *b) {
    free(b->data);
    b->data = NULL;
    b->len = b->cap = 0;
}

int cam_file_size(const char *path, uint64_t *out) {
#ifdef _WIN32
    struct _stat64 st;
    if (_stat64(path, &st) != 0) return -1;
#else
    struct stat st;
    if (stat(path, &st) != 0) return -1;
#endif
    if (out) *out = (uint64_t)st.st_size;
    return 0;
}

int cam_mkdir_p(const char *path) {
    if (!path || !*path) return -1;
    char tmp[4096];
    size_t n = strlen(path);
    if (n >= sizeof(tmp)) return -1;
    memcpy(tmp, path, n + 1);

    /* sondaki ayırıcıları at */
    while (n > 1 && (tmp[n - 1] == '/' || tmp[n - 1] == '\\')) tmp[--n] = 0;

    for (size_t i = 1; i < n; i++) {
        if (tmp[i] == '/' || tmp[i] == '\\') {
            char sep = tmp[i];
            tmp[i] = 0;
            if (CAM_MKDIR(tmp) != 0 && errno != EEXIST) {
                tmp[i] = sep;
                return -1;
            }
            tmp[i] = sep;
        }
    }
    if (CAM_MKDIR(tmp) != 0 && errno != EEXIST) return -1;
    return 0;
}

int cam_write_file(const char *path, const void *data, size_t len) {
    FILE *f = fopen(path, "wb");
    if (!f) return -1;
    if (len && fwrite(data, 1, len, f) != len) {
        fclose(f);
        return -1;
    }
    if (fclose(f) != 0) return -1;
    return 0;
}

char *cam_strdup(const char *s) {
    size_t n = strlen(s) + 1;
    char *p = (char *)malloc(n);
    if (p) memcpy(p, s, n);
    return p;
}

void cam_hex(const unsigned char *in, size_t n, char *out) {
    static const char digits[] = "0123456789abcdef";
    for (size_t i = 0; i < n; i++) {
        out[i * 2] = digits[in[i] >> 4];
        out[i * 2 + 1] = digits[in[i] & 0x0F];
    }
    out[n * 2] = 0;
}
