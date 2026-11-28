#!/bin/sh
# Dopame migration: the acde runtime cannot decode AVIF, so the font picker's preview sprites
# (public/fonts/font-chunk-N.avif, used as CSS masks) stay blank there. This writes a WebP copy of each chunk next to
# it (font-chunk-N.webp), which the picker uses in the acde runtime (fonts/sprite-url.ts). A mask only reads the
# alpha channel: the AVIF keeps alpha as its second stream, so the WebP is white with that alpha, lossless.
# Rerun after the upstream sprites change. Needs an ffmpeg with libaom/libdav1d and libwebp:
#   FFMPEG=/path/to/ffmpeg scripts/convert-font-sprites.sh
set -eu
ffmpeg=${FFMPEG:-ffmpeg}
dir=$(cd "$(dirname "$0")/.." && pwd)/public/fonts
for avif in "$dir"/font-chunk-*.avif; do
	webp=${avif%.avif}.webp
	"$ffmpeg" -hide_banner -loglevel error -y -i "$avif" \
		-filter_complex "[0:v:0]format=rgb24,lutrgb=r=255:g=255:b=255[c];[0:v:1]format=gray[a];[c][a]alphamerge,format=rgba" \
		-frames:v 1 -c:v libwebp -lossless 1 -compression_level 6 "$webp"
	echo "$(basename "$webp")"
done
