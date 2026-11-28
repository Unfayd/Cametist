#include "cam_zip.h"

#include <ctype.h>
#include <stdlib.h>
#include <string.h>

#include "cam_common.h"
#include "cam_crc32.h"
#include "cam_inflate.h"

#ifdef _WIN32
#include <io.h>
#else
#include <sys/stat.h>
#include <unistd.h>
#endif

#define ZIP_LOCAL_SIG 0x04034b50u
#define ZIP_CENTRAL_SIG 0x02014b50u
#define ZIP_EOCD_SIG 0x06054b50u
#define ZIP_MAX_SIZE (768ull * 1024ull * 1024ull)

static int read_all(const char *path, unsigned char **out, size_t *outlen) {
    FILE *f = fopen(path, "rb");
    if (!f) return -1;
    if (fseek(f, 0, SEEK_END) != 0) {
        fclose(f);
        return -1;
    }
    long sz = ftell(f);
    if (sz < 0 || (unsigned long long)sz > ZIP_MAX_SIZE) {
        fclose(f);
        return -1;
    }
    rewind(f);
    unsigned char *buf = (unsigned char *)malloc((size_t)sz ? (size_t)sz : 1);
    if (!buf) {
        fclose(f);
        return -1;
    }
    if (sz && fread(buf, 1, (size_t)sz, f) != (size_t)sz) {
        free(buf);
        fclose(f);
        return -1;
    }
    fclose(f);
    *out = buf;
    *outlen = (size_t)sz;
    return 0;
}

static char *dup_slice(const unsigned char *p, size_t n) {
    char *s = (char *)malloc(n + 1);
    if (!s) return NULL;
    memcpy(s, p, n);
    s[n] = 0;
    return s;
}

int cam_zip_open(cam_zip *z, const char *path) {
    memset(z, 0, sizeof(*z));
    if (read_all(path, &z->map, &z->size) != 0) return -1;
    if (z->size < 22) goto fail;

    size_t eocd = (size_t)-1;
    size_t start = z->size > 65557 ? z->size - 65557 : 0;
    for (size_t i = z->size - 22 + 1; i-- > start;) {
        if (cam_rd32(z->map + i) == ZIP_EOCD_SIG) {
            eocd = i;
            break;
        }
    }
    if (eocd == (size_t)-1) goto fail;

    uint16_t total = cam_rd16(z->map + eocd + 10);
    uint32_t cd_size = cam_rd32(z->map + eocd + 12);
    uint32_t cd_off = cam_rd32(z->map + eocd + 16);
    if (cd_off == 0xFFFFFFFFu || total == 0xFFFFu) goto fail; /* zip64 desteklenmiyor */
    if ((size_t)cd_off + cd_size > z->size) goto fail;

    z->entries = (cam_zip_entry *)calloc(total ? total : 1, sizeof(cam_zip_entry));
    if (!z->entries) goto fail;

    size_t pos = cd_off;
    for (uint16_t i = 0; i < total; i++) {
        if (pos + 46 > z->size || cam_rd32(z->map + pos) != ZIP_CENTRAL_SIG) goto fail;
        cam_zip_entry *e = &z->entries[i];
        e->flags = cam_rd16(z->map + pos + 8);
        e->method = cam_rd16(z->map + pos + 10);
        e->mtime = cam_rd16(z->map + pos + 12);
        e->mdate = cam_rd16(z->map + pos + 14);
        e->crc = cam_rd32(z->map + pos + 16);
        e->csize = cam_rd32(z->map + pos + 20);
        e->usize = cam_rd32(z->map + pos + 24);
        uint16_t nlen = cam_rd16(z->map + pos + 28);
        uint16_t elen = cam_rd16(z->map + pos + 30);
        uint16_t clen = cam_rd16(z->map + pos + 32);
        e->ext_attr = cam_rd32(z->map + pos + 38);
        e->local_off = cam_rd32(z->map + pos + 42);
        if (pos + 46 + nlen > z->size) goto fail;
        e->name = dup_slice(z->map + pos + 46, nlen);
        if (!e->name) goto fail;
        z->count++;
        pos += 46 + nlen + elen + clen;
    }
    return 0;

fail:
    cam_zip_close(z);
    return -1;
}

void cam_zip_close(cam_zip *z) {
    if (z->entries) {
        for (size_t i = 0; i < z->count; i++) free(z->entries[i].name);
        free(z->entries);
    }
    free(z->map);
    memset(z, 0, sizeof(*z));
}

static uint64_t entry_offset(const cam_zip *z, const cam_zip_entry *e) {
    if ((size_t)e->local_off + 30 > z->size) return 0;
    const unsigned char *p = z->map + e->local_off;
    if (cam_rd32(p) != ZIP_LOCAL_SIG) return 0;
    uint16_t nlen = cam_rd16(p + 26);
    uint16_t elen = cam_rd16(p + 28);
    return (uint64_t)e->local_off + 30 + nlen + elen;
}

/* Basit glob: * ve ? destekler. */
static int glob_match(const char *pat, const char *s) {
    while (*pat) {
        if (*pat == '*') {
            while (*pat == '*') pat++;
            if (!*pat) return 1;
            for (const char *t = s; ; t++) {
                if (glob_match(pat, t)) return 1;
                if (!*t) return 0;
            }
        } else if (*pat == '?') {
            if (!*s) return 0;
            pat++;
            s++;
        } else {
            if (tolower((unsigned char)*pat) != tolower((unsigned char)*s)) return 0;
            pat++;
            s++;
        }
    }
    return *s == 0;
}

static int is_excluded(const char *name, const char *const *excludes, int nexcl) {
    for (int i = 0; i < nexcl; i++) {
        if (glob_match(excludes[i], name)) return 1;
        /* "dizin/" biçimi: altındaki her şeyi kapsa */
        size_t n = strlen(excludes[i]);
        if (n && excludes[i][n - 1] == '/' && strncmp(name, excludes[i], n) == 0) return 1;
    }
    return 0;
}

/* Güvenli göreli yol üret. 0: kullan, -1: atla, -2: hata */
static int sanitize_name(const char *raw, int junk, char *out, size_t outsz) {
    char tmp[4096];
    size_t n = strlen(raw);
    if (n == 0 || n >= sizeof(tmp)) return -2;
    memcpy(tmp, raw, n + 1);

    for (size_t i = 0; i < n; i++) {
        if (tmp[i] == '\\') tmp[i] = '/';
    }
    /* sürücü harfi / mutlak yol reddi */
    if (tmp[0] == '/' || (n > 1 && tmp[1] == ':')) return -2;

    char *parts[256];
    int count = 0;
    char *p = tmp;
    while (*p) {
        while (*p == '/') p++;
        if (!*p) break;
        char *tok = p;
        while (*p && *p != '/') p++;
        if (*p) *p++ = 0;
        if (strcmp(tok, ".") == 0) continue;
        if (strcmp(tok, "..") == 0) return -2;
        if (count >= 255) return -2;
        parts[count++] = tok;
    }
    if (count == 0) return -1;
    if (junk) {
        snprintf(out, outsz, "%s", parts[count - 1]);
    } else {
        out[0] = 0;
        for (int i = 0; i < count; i++) {
            if (i) strncat(out, "/", outsz - strlen(out) - 1);
            strncat(out, parts[i], outsz - strlen(out) - 1);
        }
    }
    return 0;
}

static int ensure_parent(const char *path) {
    char tmp[8192];
    int written = snprintf(tmp, sizeof(tmp), "%s", path);
    if (written < 0 || (size_t)written >= sizeof(tmp)) return -1;
    char *slash = strrchr(tmp, '/');
    if (!slash) return 0;
    *slash = 0;
    if (!tmp[0]) return 0;
    return cam_mkdir_p(tmp);
}

int cam_zip_extract(cam_zip *z, const char *dest, int junk, const char *const *excludes,
                    int nexcl, cam_zip_stats *stats) {
    memset(stats, 0, sizeof(*stats));
    if (cam_mkdir_p(dest) != 0) return -1;

    for (size_t i = 0; i < z->count; i++) {
        cam_zip_entry *e = &z->entries[i];
        size_t nlen = strlen(e->name);
        int is_dir = nlen && e->name[nlen - 1] == '/';
        char rel[4096];
        int sr = sanitize_name(e->name, junk, rel, sizeof(rel));
        if (sr == -1) continue;
        if (sr == -2) {
            stats->errors++;
            continue;
        }
        if (is_dir) continue;
        if (is_excluded(e->name, excludes, nexcl)) {
            stats->skipped++;
            continue;
        }
        if (e->method != 0 && e->method != 8) {
            stats->errors++;
            continue;
        }
        if (e->usize > ZIP_MAX_SIZE) {
            stats->errors++;
            continue;
        }
        uint64_t off = entry_offset(z, e);
        if (!off || off + e->csize > z->size) {
            stats->errors++;
            continue;
        }

        char full[8192];
        int full_len = snprintf(full, sizeof(full), "%s/%s", dest, rel);
        if (full_len < 0 || (size_t)full_len >= sizeof(full)) {
            stats->errors++;
            continue;
        }
        if (ensure_parent(full) != 0) {
            stats->errors++;
            continue;
        }

        const unsigned char *src = z->map + off;
        cam_buf out;
        const unsigned char *data;
        size_t data_len;

        if (e->method == 0) {
            data = src;
            data_len = e->csize;
        } else {
            int r = cam_inflate_raw(src, e->csize, &out, e->usize ? e->usize : 4096);
            if (r != 0) {
                stats->errors++;
                continue;
            }
            data = out.data;
            data_len = out.len;
        }

        int bad = 0;
        if (data_len != e->usize) bad = 1;
        if (!bad && cam_crc32(0, data, data_len) != e->crc) bad = 1;
        if (!bad) {
            if (cam_write_file(full, data, data_len) != 0) bad = 1;
        }
#ifndef _WIN32
        if (!bad && (e->ext_attr >> 16) & 0111) {
            chmod(full, 0755);
        }
#endif
        if (e->method == 8) cam_buf_free(&out);

        if (bad) {
            stats->errors++;
        } else {
            stats->files++;
            stats->bytes += data_len;
        }
    }
    return 0;
}
