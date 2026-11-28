/* SHA-1 (FIPS 180-4) - küçük ve bağımsız uygulama */
#ifndef CAM_SHA1_H
#define CAM_SHA1_H

#include <stddef.h>
#include <stdint.h>

typedef struct {
    uint32_t h[5];
    uint64_t total;
    unsigned char buf[64];
    size_t used;
} cam_sha1;

void cam_sha1_init(cam_sha1 *c);
void cam_sha1_update(cam_sha1 *c, const void *data, size_t len);
void cam_sha1_final(cam_sha1 *c, unsigned char out[20]);

/* sha1 -> 40 karakter hex (out en az 41 bayt) */
void cam_sha1_hex(const void *data, size_t len, char out[41]);

#endif
