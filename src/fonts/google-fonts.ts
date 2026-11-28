import type { FontAtlas } from "@/fonts/types";
import { SYSTEM_FONTS } from "@/fonts/system-fonts";
import { isAcdeRuntime } from "@/utils/acde-runtime";

const GOOGLE_FONTS_CSS = "https://fonts.googleapis.com/css2";
const FONT_ATLAS_PATH = "/fonts/font-atlas.json";
const FONT_CHUNK_PATH_PREFIX = "/fonts/font-chunk-";

const fullLoaded = new Set<string>();

let cachedAtlas: FontAtlas | null = null;
let atlasFetchPromise: Promise<FontAtlas | null> | null = null;

function encodeGoogleFontsFamily(family: string): string {
	return family.replace(/ /g, "+");
}

export function getCachedFontAtlas(): FontAtlas | null {
	return cachedAtlas;
}

export function clearFontAtlasCache(): void {
	cachedAtlas = null;
	atlasFetchPromise = null;
	fullLoaded.clear();
}

export function loadFontAtlas(): Promise<FontAtlas | null> {
	if (cachedAtlas) return Promise.resolve(cachedAtlas);
	if (atlasFetchPromise) return atlasFetchPromise;

	atlasFetchPromise = fetch(FONT_ATLAS_PATH)
		.then(async (response) => {
			if (!response.ok) return null;
			const data: FontAtlas = await response.json();
			cachedAtlas = data;
			preloadChunkImages({ atlas: data });
			return data;
		})
		.catch(() => null);

	return atlasFetchPromise;
}

function preloadChunkImages({ atlas }: { atlas: FontAtlas }): void {
	const maxChunk = Math.max(
		...Object.values(atlas.fonts).map((entry) => entry.ch),
	);
	for (let i = 0; i <= maxChunk; i++) {
		// hint browser to preload chunk images without blocking
		const img = new Image();
		img.src = `${FONT_CHUNK_PATH_PREFIX}${i}.avif`;
	}
}

export async function loadFullFont({
	family,
	weights = [400, 700],
}: {
	family: string;
	weights?: number[];
}): Promise<void> {
	if (fullLoaded.has(family)) return;

	const url = `${GOOGLE_FONTS_CSS}?family=${encodeGoogleFontsFamily(family)}:wght@${weights.join(";")}&display=swap`;
	if (isAcdeRuntime()) {
		await loadFontFacesFromCss({ url });
		fullLoaded.add(family);
		return;
	}
	const link = document.createElement("link");
	link.rel = "stylesheet";
	link.href = url;
	document.head.appendChild(link);
	await new Promise<void>((resolve) => {
		link.addEventListener("load", () => resolve(), { once: true });
		link.addEventListener("error", () => resolve(), { once: true });
	});
	await Promise.all(
		weights.map((weight) =>
			document.fonts.load(`${weight} 16px "${family.replace(/"/g, '\\"')}"`),
		),
	);
	fullLoaded.add(family);
}

// Dopame migration: in the acde runtime, canvas 2D text ignores faces that come from a stylesheet's @font-face
// (document.fonts reports them "loaded", yet measureText/fillText keep the fallback), while faces added with the
// FontFace API are used. Text elements are drawn with fillText (text/primitives.ts), so a Google font chosen in
// the editor would preview and export in the fallback font. Read the same Google Fonts CSS and register each
// @font-face through the FontFace API instead. Browsers keep the <link> path above.
async function loadFontFacesFromCss({ url }: { url: string }): Promise<void> {
	let css: string;
	try {
		const response = await fetch(url);
		if (!response.ok) return;
		css = await response.text();
	} catch {
		return;
	}
	const faces: FontFace[] = [];
	for (const block of css.match(/@font-face\s*{[^}]*}/g) ?? []) {
		const property = (name: string) =>
			block.match(new RegExp(`${name}\\s*:\\s*([^;]+);`))?.[1]?.trim();
		const family = property("font-family")?.replace(/^['"]|['"]$/g, "");
		const source = property("src");
		if (!family || !source) continue;
		const descriptors: FontFaceDescriptors = {};
		const weight = property("font-weight");
		const style = property("font-style");
		const unicodeRange = property("unicode-range");
		if (weight) descriptors.weight = weight;
		if (style) descriptors.style = style;
		if (unicodeRange) descriptors.unicodeRange = unicodeRange;
		faces.push(new FontFace(family, source, descriptors));
	}
	await Promise.all(
		faces.map(async (face) => {
			try {
				await face.load();
				document.fonts.add(face);
			} catch {
				// Same as a failed <link>: keep the fallback font.
			}
		}),
	);
}

export async function loadFonts({
	families,
}: {
	families: string[];
}): Promise<void> {
	const googleFonts = families.filter((family) => !SYSTEM_FONTS.has(family));
	await Promise.all(googleFonts.map((family) => loadFullFont({ family })));
}
