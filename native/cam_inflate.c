#include "cam_inflate.h"

#include <string.h>

typedef struct {
    const unsigned char *in;
    size_t inlen;
    size_t pos;
    uint32_t bitbuf;
    int bitcnt;
} br;

typedef struct {
    short count[16];
    short symbol[288];
} huff;

static int br_bits(br *s, int need) {
    uint32_t val;
    while (s->bitcnt < need) {
        if (s->pos >= s->inlen) return -1;
        s->bitbuf |= (uint32_t)s->in[s->pos++] << s->bitcnt;
        s->bitcnt += 8;
    }
    val = s->bitbuf & ((1u << need) - 1u);
    s->bitbuf >>= need;
    s->bitcnt -= need;
    return (int)val;
}

static void br_align(br *s) {
    int drop = s->bitcnt & 7;
    s->bitbuf >>= drop;
    s->bitcnt -= drop;
}

/* Kanonik Huffman ağacı kur. Dönüş: 0 tam, >0 eksik, <0 geçersiz. */
static int huff_build(huff *h, const unsigned char *lengths, int n) {
    int offs[16];
    int left = 1;
    memset(h->count, 0, sizeof(h->count));
    for (int i = 0; i < n; i++) h->count[lengths[i]]++;
    if (h->count[0] == n) return 0; /* hiç kod yok */
    for (int len = 1; len <= 15; len++) {
        left <<= 1;
        left -= h->count[len];
        if (left < 0) return -1;
    }
    offs[1] = 0;
    for (int len = 1; len < 15; len++) offs[len + 1] = offs[len] + h->count[len];
    for (int sym = 0; sym < n; sym++) {
        if (lengths[sym]) h->symbol[offs[lengths[sym]]++] = (short)sym;
    }
    return left;
}

static int huff_decode(br *s, const huff *h) {
    int code = 0, first = 0, index = 0;
    for (int len = 1; len <= 15; len++) {
        int b = br_bits(s, 1);
        if (b < 0) return -1;
        code |= b;
        int count = h->count[len];
        if (code - count < first) return h->symbol[index + (code - first)];
        index += count;
        first += count;
        first <<= 1;
        code <<= 1;
    }
    return -1;
}

static const short len_base[29] = {3,  4,  5,  6,  7,  8,  9,  10, 11,  13,
                                   15, 17, 19, 23, 27, 31, 35, 43, 51,  59,
                                   67, 83, 99, 115, 131, 163, 195, 227, 258};
static const short len_extra[29] = {0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2,
                                    2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0};
static const short dist_base[30] = {1,    2,    3,    4,    5,    7,     9,     13,
                                    17,   25,   33,   49,   65,   97,    129,   193,
                                    257,  385,  513,  769,  1025, 1537,  2049,  3073,
                                    4097, 6145, 8193, 12289, 16385, 24577};
static const short dist_extra[30] = {0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6,
                                     6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13};

static int fixed_trees(huff *lit, huff *dist) {
    unsigned char lengths[288];
    int i;
    for (i = 0; i < 144; i++) lengths[i] = 8;
    for (; i < 256; i++) lengths[i] = 9;
    for (; i < 280; i++) lengths[i] = 7;
    for (; i < 288; i++) lengths[i] = 8;
    if (huff_build(lit, lengths, 288) < 0) return -1;
    for (i = 0; i < 30; i++) lengths[i] = 5;
    if (huff_build(dist, lengths, 30) < 0) return -1;
    return 0;
}

static int inflate_codes(br *s, cam_buf *out, const huff *lit, const huff *dist) {
    for (;;) {
        int sym = huff_decode(s, lit);
        if (sym < 0) return -1;
        if (sym < 256) {
            unsigned char ch = (unsigned char)sym;
            if (cam_buf_append(out, &ch, 1) != 0) return -2;
        } else if (sym == 256) {
            return 0;
        } else {
            sym -= 257;
            if (sym >= 29) return -1;
            int extra = br_bits(s, len_extra[sym]);
            if (extra < 0) return -1;
            size_t length = (size_t)(len_base[sym] + extra);

            int dsym = huff_decode(s, dist);
            if (dsym < 0 || dsym >= 30) return -1;
            int dextra = br_bits(s, dist_extra[dsym]);
            if (dextra < 0) return -1;
            size_t distance = (size_t)(dist_base[dsym] + dextra);
            if (distance == 0 || distance > out->len) return -1;
            if (cam_buf_reserve(out, length) != 0) return -2;
            unsigned char *dst = out->data + out->len;
            const unsigned char *src = out->data + out->len - distance;
            for (size_t i = 0; i < length; i++) dst[i] = src[i % distance];
            out->len += length;
        }
    }
}

static int inflate_block(br *s, cam_buf *out, int final, huff *lit, huff *dist) {
    int type = br_bits(s, 2);
    if (type < 0) return -1;

    if (type == 0) {
        br_align(s);
        int len = br_bits(s, 16);
        int nlen = br_bits(s, 16);
        if (len < 0 || nlen < 0) return -1;
        if ((len ^ 0xFFFF) != nlen) return -1;
        for (int i = 0; i < len; i++) {
            int b = br_bits(s, 8);
            if (b < 0) return -1;
            unsigned char ch = (unsigned char)b;
            if (cam_buf_append(out, &ch, 1) != 0) return -2;
        }
    } else if (type == 1) {
        if (fixed_trees(lit, dist) != 0) return -1;
        int r = inflate_codes(s, out, lit, dist);
        if (r != 0) return r;
    } else if (type == 2) {
        static const unsigned char order[19] = {16, 17, 18, 0, 8,  7, 9,  6, 10, 5,
                                                11, 4,  12, 3, 13, 2, 14, 1, 15};
        unsigned char lengths[320];
        int hlit = br_bits(s, 5);
        int hdist = br_bits(s, 5);
        int hclen = br_bits(s, 4);
        if (hlit < 0 || hdist < 0 || hclen < 0) return -1;
        hlit += 257;
        hdist += 1;
        hclen += 4;
        if (hlit > 286 || hdist > 30) return -1;
        memset(lengths, 0, sizeof(lengths));
        for (int i = 0; i < hclen; i++) {
            int v = br_bits(s, 3);
            if (v < 0) return -1;
            lengths[order[i]] = (unsigned char)v;
        }
        huff code_len;
        if (huff_build(&code_len, lengths, 19) < 0) return -1;

        int n = 0;
        while (n < hlit + hdist) {
            int sym = huff_decode(s, &code_len);
            if (sym < 0) return -1;
            if (sym < 16) {
                lengths[n++] = (unsigned char)sym;
            } else {
                int repeat, value = 0;
                if (sym == 16) {
                    if (n == 0) return -1;
                    value = lengths[n - 1];
                    repeat = br_bits(s, 2);
                    if (repeat < 0) return -1;
                    repeat += 3;
                } else if (sym == 17) {
                    repeat = br_bits(s, 3);
                    if (repeat < 0) return -1;
                    repeat += 3;
                } else {
                    repeat = br_bits(s, 7);
                    if (repeat < 0) return -1;
                    repeat += 11;
                }
                if (n + repeat > hlit + hdist) return -1;
                while (repeat--) lengths[n++] = (unsigned char)value;
            }
        }
        if (lengths[256] == 0) return -1;
        if (huff_build(lit, lengths, hlit) < 0) return -1;
        if (huff_build(dist, lengths + hlit, hdist) < 0) return -1;
        int r = inflate_codes(s, out, lit, dist);
        if (r != 0) return r;
    } else {
        return -1;
    }
    (void)final;
    return 0;
}

static uint32_t adler32(const unsigned char *p, size_t n) {
    uint32_t a = 1, b = 0;
    for (size_t i = 0; i < n; i++) {
        a = (a + p[i]) % 65521u;
        b = (b + a) % 65521u;
    }
    return (b << 16) | a;
}

static int inflate_stream(const unsigned char *in, size_t inlen, cam_buf *out, size_t hint,
                          int zlib_wrapped) {
    br s;
    huff lit, dist;
    int final = 0;

    if (zlib_wrapped) {
        if (inlen < 6) return -1;
        unsigned cmf = in[0], flg = in[1];
        if ((cmf & 0x0F) != 8) return -1;             /* yöntem: deflate */
        if (cmf >> 4 > 7) return -1;                   /* pencere <= 32K */
        if (((cmf << 8) | flg) % 31 != 0) return -1;   /* başlık sağlaması */
        if (flg & 0x20) return -1;                     /* önceden tanımlı sözlük yok */
        in += 2;
        inlen -= 2;
    }

    if (cam_buf_init(out, hint ? hint : 4096) != 0) return -2;

    memset(&s, 0, sizeof(s));
    s.in = in;
    s.inlen = inlen;

    while (!final) {
        final = br_bits(&s, 1);
        if (final < 0) {
            cam_buf_free(out);
            return -1;
        }
        int r = inflate_block(&s, out, final, &lit, &dist);
        if (r != 0) {
            cam_buf_free(out);
            return r;
        }
    }

    if (zlib_wrapped) {
        /* bit okuyucuyu bayt sınırına getir, ardından 4 baytlık adler32 */
        int drop = s.bitcnt & 7;
        s.bitbuf >>= drop;
        s.bitcnt -= drop;
        uint32_t a = 0;
        for (int i = 0; i < 4; i++) {
            int b = br_bits(&s, 8);
            if (b < 0) {
                cam_buf_free(out);
                return -1;
            }
            a = (a << 8) | (uint32_t)b;
        }
        if (a != adler32(out->data, out->len)) {
            cam_buf_free(out);
            return -3;
        }
    }
    return 0;
}

int cam_inflate_zlib(const unsigned char *in, size_t inlen, cam_buf *out, size_t hint) {
    return inflate_stream(in, inlen, out, hint, 1);
}

int cam_inflate_raw(const unsigned char *in, size_t inlen, cam_buf *out, size_t hint) {
    return inflate_stream(in, inlen, out, hint, 0);
}
