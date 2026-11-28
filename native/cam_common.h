/*
 * Cametist Launcher - native core
 * Ortak yardımcılar (common helpers)
 */
#ifndef CAM_COMMON_H
#define CAM_COMMON_H

#include <stddef.h>
#include <stdint.h>
#include <stdio.h>

#define CAM_VERSION "1.0.0"

/* ---- little endian okuyucular ---- */
static inline uint16_t cam_rd16(const unsigned char *p) {
    return (uint16_t)(p[0] | (p[1] << 8));
}
static inline uint32_t cam_rd32(const unsigned char *p) {
    return (uint32_t)p[0] | ((uint32_t)p[1] << 8) | ((uint32_t)p[2] << 16) |
           ((uint32_t)p[3] << 24);
}
static inline uint64_t cam_rd64(const unsigned char *p) {
    return (uint64_t)cam_rd32(p) | ((uint64_t)cam_rd32(p + 4) << 32);
}

/* ---- büyük dinamik buffer ---- */
typedef struct {
    unsigned char *data;
    size_t len;
    size_t cap;
} cam_buf;

int cam_buf_init(cam_buf *b, size_t cap);
int cam_buf_reserve(cam_buf *b, size_t extra);
int cam_buf_append(cam_buf *b, const void *src, size_t n);
void cam_buf_free(cam_buf *b);

/* dosya yardımcıları */
int cam_file_size(const char *path, uint64_t *out);
int cam_mkdir_p(const char *path);
int cam_write_file(const char *path, const void *data, size_t len);
char *cam_strdup(const char *s);

/* hex */
void cam_hex(const unsigned char *in, size_t n, char *out);

#endif
