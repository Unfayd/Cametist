/* SHA-256 (FIPS 180-4) */
#ifndef CAM_SHA256_H
#define CAM_SHA256_H

#include <stddef.h>
#include <stdint.h>

typedef struct {
    uint32_t h[8];
    uint64_t total;
    unsigned char buf[64];
    size_t used;
} cam_sha256;

void cam_sha256_init(cam_sha256 *c);
void cam_sha256_update(cam_sha256 *c, const void *data, size_t len);
void cam_sha256_final(cam_sha256 *c, unsigned char out[32]);

#endif
