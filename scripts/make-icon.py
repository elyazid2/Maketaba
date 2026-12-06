"""Generate app-icon.png (1024x1024) using only the Python standard library."""
import math
import struct
import zlib

W = H = 1024
CREAM = (246, 240, 227, 255)
ORANGE = (214, 126, 46, 255)


def coverage(dist, radius):
    return max(0.0, min(1.0, radius - dist + 0.5))


def pixel(x, y):
    r, g, b, a = CREAM
    # Orange crescent: a disc with a second, offset cream disc carved out.
    outer = coverage(math.hypot(x - 470, y - 520), 305)
    inner = coverage(math.hypot(x - 610, y - 420), 285)
    alpha = outer * (1.0 - inner)
    if alpha > 0:
        r = round(r * (1 - alpha) + ORANGE[0] * alpha)
        g = round(g * (1 - alpha) + ORANGE[1] * alpha)
        b = round(b * (1 - alpha) + ORANGE[2] * alpha)
    return bytes((r, g, b, 255))


def chunk(tag, data):
    return (struct.pack(">I", len(data)) + tag + data
            + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF))


rows = bytearray()
for y in range(H):
    rows.append(0)  # filter type: none
    for x in range(W):
        rows.extend(pixel(x, y))

png = (b"\x89PNG\r\n\x1a\n"
       + chunk(b"IHDR", struct.pack(">IIBBBBB", W, H, 8, 6, 0, 0, 0))
       + chunk(b"IDAT", zlib.compress(bytes(rows), 9))
       + chunk(b"IEND", b""))
with open("app-icon.png", "wb") as f:
    f.write(png)
print("wrote app-icon.png", len(png), "bytes")
