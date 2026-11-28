#include "cam_sha1.h"

#include <string.h>

#define ROL(x, n) (((x) << (n)) | ((x) >> (32 - (n))))

static void sha1_block(cam_sha1 *c, const unsigned char *p) {
    uint32_t w[80];
    for (int i = 0; i < 16; i++) {
        w[i] = ((uint32_t)p[i * 4] << 24) | ((uint32_t)p[i * 4 + 1] << 16) |
               ((uint32_t)p[i * 4 + 2] << 8) | (uint32_t)p[i * 4 + 3];
    }
    for (int i = 16; i < 80; i++) {
        w[i] = ROL(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
    }

    uint32_t a = c->h[0], b = c->h[1], c2 = c->h[2], d = c->h[3], e = c->h[4];
    for (int i = 0; i < 80; i++) {
        uint32_t f, k;
        if (i < 20) {
            f = (b & c2) | ((~b) & d);
            k = 0x5A827999u;
        } else if (i < 40) {
            f = b ^ c2 ^ d;
            k = 0x6ED9EBA1u;
        } else if (i < 60) {
            f = (b & c2) | (b & d) | (c2 & d);
            k = 0x8F1BBCDCu;
        } else {
            f = b ^ c2 ^ d;
            k = 0xCA62C1D6u;
        }
        uint32_t tmp = ROL(a, 5) + f + e + k + w[i];
        e = d;
        d = c2;
        c2 = ROL(b, 30);
        b = a;
        a = tmp;
    }
    c->h[0] += a;
    c->h[1] += b;
    c->h[2] += c2;
    c->h[3] += d;
    c->h[4] += e;
}

void cam_sha1_init(cam_sha1 *c) {
    c->h[0] = 0x67452301u;
    c->h[1] = 0xEFCDAB89u;
    c->h[2] = 0x98BADCFEu;
    c->h[3] = 0x10325476u;
    c->h[4] = 0xC3D2E1F0u;
    c->total = 0;
    c->used = 0;
}

void cam_sha1_update(cam_sha1 *c, const void *data, size_t len) {
    const unsigned char *p = (const unsigned char *)data;
    c->total += len;
    if (c->used) {
        size_t need = 64 - c->used;
        size_t take = len < need ? len : need;
        memcpy(c->buf + c->used, p, take);
        c->used += take;
        p += take;
        len -= take;
        if (c->used == 64) {
            sha1_block(c, c->buf);
            c->used = 0;
        }
    }
    while (len >= 64) {
        sha1_block(c, p);
        p += 64;
        len -= 64;
    }
    if (len) {
        memcpy(c->buf, p, len);
        c->used = len;
    }
}

void cam_sha1_final(cam_sha1 *c, unsigned char out[20]) {
    uint64_t bits = c->total * 8;
    unsigned char pad = 0x80;
    cam_sha1_update(c, &pad, 1);
    unsigned char zero = 0;
    while (c->used != 56) cam_sha1_update(c, &zero, 1);
    unsigned char lenbuf[8];
    for (int i = 0; i < 8; i++) lenbuf[i] = (unsigned char)(bits >> (56 - i * 8));
    cam_sha1_update(c, lenbuf, 8);
    for (int i = 0; i < 5; i++) {
        out[i * 4] = (unsigned char)(c->h[i] >> 24);
        out[i * 4 + 1] = (unsigned char)(c->h[i] >> 16);
        out[i * 4 + 2] = (unsigned char)(c->h[i] >> 8);
        out[i * 4 + 3] = (unsigned char)(c->h[i]);
    }
}

void cam_sha1_hex(const void *data, size_t len, char out[41]) {
    cam_sha1 c;
    unsigned char d[20];
    static const char hex[] = "0123456789abcdef";
    cam_sha1_init(&c);
    cam_sha1_update(&c, data, len);
    cam_sha1_final(&c, d);
    for (int i = 0; i < 20; i++) {
        out[i * 2] = hex[d[i] >> 4];
        out[i * 2 + 1] = hex[d[i] & 15];
    }
    out[40] = 0;
}
