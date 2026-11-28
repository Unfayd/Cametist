/*
 * Bağımsız DEFLATE açıcı (RFC 1950 / 1951).
 * Harici zlib bağımlılığı yoktur; paketlenmiş launcher için idealdir.
 */
#ifndef CAM_INFLATE_H
#define CAM_INFLATE_H

#include "cam_common.h"

int cam_inflate_zlib(const unsigned char *in, size_t inlen, cam_buf *out, size_t hint);
int cam_inflate_raw(const unsigned char *in, size_t inlen, cam_buf *out, size_t hint);

#endif
