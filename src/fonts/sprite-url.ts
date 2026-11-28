import { isAcdeRuntime } from "@/utils/acde-runtime";

// Dopame migration: the font picker previews are sprites used as CSS masks. Upstream ships them as AVIF, which the
// acde runtime cannot decode (the previews stay blank); scripts/convert-font-sprites.sh makes a WebP copy of each
// chunk, used there. Browsers keep the AVIF files.
export function getFontChunkUrl({ chunk }: { chunk: number }): string {
	return `/fonts/font-chunk-${chunk}.${isAcdeRuntime() ? "webp" : "avif"}`;
}
