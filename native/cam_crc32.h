/* CRC-32 (IEEE 802.3, zip) */
#ifndef CAM_CRC32_H
#define CAM_CRC32_H

#include <stddef.h>
#include <stdint.h>

uint32_t cam_crc32(uint32_t crc, const void *data, size_t len);

#endif
