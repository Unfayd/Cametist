/* Minimal zip okuyucu + açıcı (deflate & stored) */
#ifndef CAM_ZIP_H
#define CAM_ZIP_H

#include <stddef.h>
#include <stdint.h>

typedef struct {
    char *name;
    uint16_t method;
    uint16_t flags;
    uint32_t crc;
    uint32_t csize;
    uint32_t usize;
    uint32_t local_off;
    uint32_t ext_attr;
    uint16_t mtime;
    uint16_t mdate;
} cam_zip_entry;

typedef struct {
    unsigned char *map;
    size_t size;
    cam_zip_entry *entries;
    size_t count;
} cam_zip;

int cam_zip_open(cam_zip *z, const char *path);
void cam_zip_close(cam_zip *z);

typedef struct {
    size_t files;
    uint64_t bytes;
    size_t errors;
    size_t skipped;
} cam_zip_stats;

int cam_zip_extract(cam_zip *z, const char *dest, int junk, const char *const *excludes,
                    int nexcl, cam_zip_stats *stats);

#endif
