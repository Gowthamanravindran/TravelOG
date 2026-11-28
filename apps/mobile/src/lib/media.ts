import Constants from 'expo-constants';
import { PixelRatio } from 'react-native';

/**
 * Images from our public Cloudflare R2 bucket. Each photo is uploaded with ready-made WebP
 * copies at these widths, made once by `pnpm media:destinations` (Plan 99), so nothing is
 * resized on request. A slot's width is rounded up to the next step.
 */
export const WIDTH_STEPS = [320, 480, 720, 1080, 1440] as const;

export function stepWidth(px: number): number {
  return WIDTH_STEPS.find((w) => w >= px) ?? WIDTH_STEPS[WIDTH_STEPS.length - 1]!;
}

/**
 * Where a photo's copy at `width` is kept: "destinations/goa.jpg" at 720 is
 * "destinations/goa/720.webp". Only the last extension goes. The upload script uses the same
 * rule (`scripts/media/destinations.mjs`).
 */
export function sizedKey(key: string, width: number): string {
  return `${key.replace(/^\/+/, '').replace(/\.[^./]+$/, '')}/${width}.webp`;
}

/** The link to `key`'s copy for a slot `width` pixels wide, or null with no bucket configured. */
export function mediaUrlFrom(
  base: string | null | undefined,
  key: string,
  { width }: { width: number },
): string | null {
  if (!base) return null;
  return `${base.replace(/\/+$/, '')}/${sizedKey(key, stepWidth(width))}`;
}

/** The bucket's public base URL from the app config (public value); null until it's set. */
export function mediaBase(): string | null {
  const extra = Constants.expoConfig?.extra as { mediaUrl?: string | null } | undefined;
  return extra?.mediaUrl ?? null;
}

/** The link to `key`'s copy for a slot `points` wide on this phone. */
export function mediaUrl(key: string, points: number): string | null {
  return mediaUrlFrom(mediaBase(), key, { width: Math.ceil(points * PixelRatio.get()) });
}
