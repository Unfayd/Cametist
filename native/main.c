/*
 * Cametist native core — komut satırı arayüzü
 *
 *   cametist-core info
 *   cametist-core hash <sha1|sha256> <dosya>
 *   cametist-core hashlist <sha1|sha256>        (stdin: her satır bir yol)
 *   cametist-core verify <kok>                  (stdin: i<TAB>göreli yol<TAB>boyut<TAB>sha1)
 *   cametist-core unzip <zip> <hedef> [--junk] [--exclude=desen]...
 *   cametist-core unzip-list <zip>
 *   cametist-core version
 *
 * Çıktılar satır bazlı JSON'dur; Node tarafı bunları doğrudan ayrıştırır.
 */
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "cam_common.h"
#include "cam_crc32.h"
#include "cam_sha1.h"
#include "cam_sha256.h"
#include "cam_zip.h"

#ifdef _WIN32
#include <direct.h>
#include <fcntl.h>
#include <io.h>
#include <windows.h>
#ifndef _O_BINARY
#define _O_BINARY 0x8000
#endif
#else
#include <sys/utsname.h>
#include <unistd.h>
#endif

enum { ALG_SHA1 = 0, ALG_SHA256 = 1 };

static int g_algo = ALG_SHA1;

static void json_str(FILE *f, const char *s) {
    fputc('"', f);
    for (const unsigned char *p = (const unsigned char *)s; *p; p++) {
        switch (*p) {
            case '"': fputs("\\\"", f); break;
            case '\\': fputs("\\\\", f); break;
            case '\b': fputs("\\b", f); break;
            case '\f': fputs("\\f", f); break;
            case '\n': fputs("\\n", f); break;
            case '\r': fputs("\\r", f); break;
            case '\t': fputs("\\t", f); break;
            default:
                if (*p < 0x20) {
                    fprintf(f, "\\u%04x", *p);
                } else {
                    fputc(*p, f);
                }
        }
    }
    fputc('"', f);
}

static int hash_file(const char *path, char *hex, size_t hexsz, uint64_t *size_out) {
    FILE *f = fopen(path, "rb");
    if (!f) return -1;
    static unsigned char buf[1 << 20];
    cam_sha1 s1;
    cam_sha256 s2;
    unsigned char d1[20], d2[32];
    uint64_t total = 0;

    if (g_algo == ALG_SHA1) cam_sha1_init(&s1);
    else cam_sha256_init(&s2);

    for (;;) {
        size_t n = fread(buf, 1, sizeof(buf), f);
        if (n) {
            total += n;
            if (g_algo == ALG_SHA1) cam_sha1_update(&s1, buf, n);
            else cam_sha256_update(&s2, buf, n);
        }
        if (n < sizeof(buf)) {
            if (ferror(f)) {
                fclose(f);
                return -1;
            }
            break;
        }
    }
    fclose(f);

    if (g_algo == ALG_SHA1) {
        cam_sha1_final(&s1, d1);
        if (hexsz < 41) return -1;
        cam_hex(d1, 20, hex);
    } else {
        cam_sha256_final(&s2, d2);
        if (hexsz < 65) return -1;
        cam_hex(d2, 32, hex);
    }
    if (size_out) *size_out = total;
    return 0;
}

static void strip_eol(char *s) {
    size_t n = strlen(s);
    while (n && (s[n - 1] == '\n' || s[n - 1] == '\r')) s[--n] = 0;
}

static int cmd_info(void) {
    const char *osname = "unknown";
    const char *arch = "unknown";
    long cores = 1;
    unsigned long long mem_mb = 0;
    char cpu[256] = "unknown";

#ifdef _WIN32
    osname = "windows";
    SYSTEM_INFO si;
    GetSystemInfo(&si);
    cores = (long)si.dwNumberOfProcessors;
    MEMORYSTATUSEX ms;
    ms.dwLength = sizeof(ms);
    if (GlobalMemoryStatusEx(&ms)) mem_mb = ms.ullTotalPhys / (1024ull * 1024ull);
    snprintf(cpu, sizeof(cpu), "%s", getenv("PROCESSOR_IDENTIFIER") ? getenv("PROCESSOR_IDENTIFIER") : "unknown");
#if defined(_M_X64) || defined(__x86_64__)
    arch = "x86_64";
#elif defined(_M_ARM64)
    arch = "arm64";
#else
    arch = "x86";
#endif
#else
    struct utsname un;
    if (uname(&un) == 0) {
        osname = un.sysname;
        arch = un.machine;
    }
    cores = sysconf(_SC_NPROCESSORS_ONLN);
    long pages = sysconf(_SC_PHYS_PAGES);
    long psize = sysconf(_SC_PAGE_SIZE);
    if (pages > 0 && psize > 0) mem_mb = (unsigned long long)pages * (unsigned long long)psize / (1024ull * 1024ull);
    FILE *f = fopen("/proc/cpuinfo", "r");
    if (f) {
        char line[512];
        while (fgets(line, sizeof(line), f)) {
            if (strncmp(line, "model name", 10) == 0) {
                char *colon = strchr(line, ':');
                if (colon) {
                    char *v = colon + 1;
                    while (*v == ' ' || *v == '\t') v++;
                    strip_eol(v);
                    snprintf(cpu, sizeof(cpu), "%s", v);
                }
                break;
            }
        }
        fclose(f);
    }
#endif
    printf("{\"version\":\"%s\",\"os\":\"%s\",\"arch\":\"%s\",\"cores\":%ld,"
           "\"memoryMB\":%llu,\"cpu\":",
           CAM_VERSION, osname, arch, cores, mem_mb);
    json_str(stdout, cpu);
    printf("}\n");
    return 0;
}

static int cmd_hash(int argc, char **argv) {
    if (argc < 4) {
        fprintf(stderr, "kullanım: hash <sha1|sha256> <dosya>\n");
        return 1;
    }
    g_algo = strcmp(argv[2], "sha256") == 0 ? ALG_SHA256 : ALG_SHA1;
    char hex[65];
    uint64_t size = 0;
    if (hash_file(argv[3], hex, sizeof(hex), &size) != 0) {
        fprintf(stderr, "okunamadı: %s\n", argv[3]);
        return 1;
    }
    printf("{\"size\":%llu,\"hash\":\"%s\"}\n", (unsigned long long)size, hex);
    return 0;
}

static int cmd_hashlist(int argc, char **argv) {
    (void)argc;
    (void)argv;
    char line[16384];
    long index = 0;
    while (fgets(line, sizeof(line), stdin)) {
        strip_eol(line);
        if (!line[0]) continue;
        char hex[65];
        uint64_t size = 0;
        if (hash_file(line, hex, sizeof(hex), &size) != 0) {
            printf("{\"i\":%ld,\"e\":\"open\"}\n", index);
        } else {
            printf("{\"i\":%ld,\"s\":%llu,\"h\":\"%s\"}\n", index, (unsigned long long)size, hex);
        }
        index++;
    }
    return 0;
}

static int cmd_verify(int argc, char **argv) {
    if (argc < 3) {
        fprintf(stderr, "kullanım: verify <kok>\n");
        return 1;
    }
    const char *root = argv[2];
    size_t rootlen = strlen(root);
    char line[16384];

    while (fgets(line, sizeof(line), stdin)) {
        strip_eol(line);
        if (!line[0]) continue;

        char *tab1 = strchr(line, '\t');
        if (!tab1) continue;
        *tab1 = 0;
        char *tab2 = strchr(tab1 + 1, '\t');
        if (!tab2) continue;
        *tab2 = 0;
        char *tab3 = strchr(tab2 + 1, '\t');
        if (!tab3) continue;
        *tab3 = 0;

        long index = atol(line);
        const char *rel = tab1 + 1;
        unsigned long long expected_size = strtoull(tab2 + 1, NULL, 10);
        const char *expected_hash = tab3 + 1;

        char full[8192];
        size_t rl = strlen(rel);
        size_t len = rootlen;
        if (len + rl + 2 >= sizeof(full)) {
            printf("{\"i\":%ld,\"r\":4}\n", index);
            continue;
        }
        memcpy(full, root, len);
        if (len && root[len - 1] != '/' && root[len - 1] != '\\') full[len++] = '/';
        memcpy(full + len, rel, rl + 1);

        uint64_t size = 0;
        if (cam_file_size(full, &size) != 0) {
            printf("{\"i\":%ld,\"r\":1}\n", index);
            continue;
        }
        if (expected_size && size != expected_size) {
            printf("{\"i\":%ld,\"r\":2,\"s\":%llu}\n", index, (unsigned long long)size);
            continue;
        }
        char hex[65];
        if (hash_file(full, hex, sizeof(hex), &size) != 0) {
            printf("{\"i\":%ld,\"r\":4}\n", index);
            continue;
        }
        if (strcmp(hex, expected_hash) != 0) {
            printf("{\"i\":%ld,\"r\":3,\"s\":%llu,\"h\":\"%s\"}\n", index,
                   (unsigned long long)size, hex);
            continue;
        }
        printf("{\"i\":%ld,\"r\":0,\"s\":%llu,\"h\":\"%s\"}\n", index,
               (unsigned long long)size, hex);
    }
    return 0;
}

static int cmd_unzip(int argc, char **argv) {
    if (argc < 4) {
        fprintf(stderr, "kullanım: unzip <zip> <hedef> [--junk] [--exclude=desen]\n");
        return 1;
    }
    const char *zip_path = argv[2];
    const char *dest = argv[3];
    int junk = 0;
    const char *excludes[64];
    int nexcl = 0;
    for (int i = 4; i < argc; i++) {
        if (strcmp(argv[i], "--junk") == 0) {
            junk = 1;
        } else if (strncmp(argv[i], "--exclude=", 10) == 0 && nexcl < 64) {
            excludes[nexcl++] = argv[i] + 10;
        }
    }

    cam_zip z;
    if (cam_zip_open(&z, zip_path) != 0) {
        printf("{\"ok\":0,\"error\":\"zip açılamadı\"}\n");
        return 1;
    }
    cam_zip_stats st;
    int r = cam_zip_extract(&z, dest, junk, excludes, nexcl, &st);
    cam_zip_close(&z);
    if (r != 0) {
        printf("{\"ok\":0,\"error\":\"hedef dizin oluşturulamadı\"}\n");
        return 1;
    }
    printf("{\"ok\":1,\"files\":%zu,\"bytes\":%llu,\"errors\":%zu,\"skipped\":%zu}\n",
           st.files, (unsigned long long)st.bytes, st.errors, st.skipped);
    return st.errors ? 2 : 0;
}

static int cmd_unzip_list(int argc, char **argv) {
    if (argc < 3) {
        fprintf(stderr, "kullanım: unzip-list <zip>\n");
        return 1;
    }
    cam_zip z;
    if (cam_zip_open(&z, argv[2]) != 0) {
        printf("{\"ok\":0,\"error\":\"zip açılamadı\"}\n");
        return 1;
    }
    printf("{\"ok\":1,\"entries\":[");
    for (size_t i = 0; i < z.count; i++) {
        cam_zip_entry *e = &z.entries[i];
        if (i) fputc(',', stdout);
        printf("{\"n\":");
        json_str(stdout, e->name);
        printf(",\"s\":%u,\"c\":%u,\"m\":%u}", e->usize, e->csize, e->method);
    }
    printf("]}\n");
    cam_zip_close(&z);
    return 0;
}

int main(int argc, char **argv) {
#ifdef _WIN32
    _setmode(_fileno(stdout), _O_BINARY);
#endif
    if (argc < 2) {
        fprintf(stderr, "Cametist native core %s\n", CAM_VERSION);
        return 1;
    }
    const char *cmd = argv[1];
    if (strcmp(cmd, "info") == 0) return cmd_info();
    if (strcmp(cmd, "hash") == 0) return cmd_hash(argc, argv);
    if (strcmp(cmd, "hashlist") == 0) {
        if (argc > 2) g_algo = strcmp(argv[2], "sha256") == 0 ? ALG_SHA256 : ALG_SHA1;
        return cmd_hashlist(argc, argv);
    }
    if (strcmp(cmd, "verify") == 0) {
        if (argc > 3) g_algo = strcmp(argv[3], "sha256") == 0 ? ALG_SHA256 : ALG_SHA1;
        return cmd_verify(argc, argv);
    }
    if (strcmp(cmd, "unzip") == 0) return cmd_unzip(argc, argv);
    if (strcmp(cmd, "unzip-list") == 0) return cmd_unzip_list(argc, argv);
    if (strcmp(cmd, "version") == 0 || strcmp(cmd, "--version") == 0) {
        printf("%s\n", CAM_VERSION);
        return 0;
    }
    fprintf(stderr, "bilinmeyen komut: %s\n", cmd);
    return 1;
}
