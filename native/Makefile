CC ?= cc
CFLAGS ?= -O2 -std=c11 -Wall -Wextra -pedantic
LDFLAGS ?=

TARGET := bin/cametist-core
SRC := cam_common.c cam_sha1.c cam_sha256.c cam_crc32.c cam_inflate.c cam_zip.c main.c

ifeq ($(OS),Windows_NT)
TARGET := bin/cametist-core.exe
endif

all: $(TARGET)

$(TARGET): $(SRC) cam_common.h cam_sha1.h cam_sha256.h cam_crc32.h cam_inflate.h cam_zip.h
	@mkdir -p bin
	$(CC) $(CFLAGS) -o $(TARGET) $(SRC) $(LDFLAGS)

clean:
	rm -rf bin

.PHONY: all clean
