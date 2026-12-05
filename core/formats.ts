// The named sizes a composition takes (new_composition / set_format `format`).

/** Common composition sizes by name: landscape 16:9 at 720p to 4K, vertical 9:16 for short video, square, 4:5 and 4:3. */
export const FORMATS: Record<string, { width: number; height: number; label: string }> = {
  '720p': { width: 1280, height: 720, label: '16:9 HD 1280×720' },
  '1080p': { width: 1920, height: 1080, label: '16:9 Full HD 1920×1080' },
  '2k': { width: 2560, height: 1440, label: '16:9 2K 2560×1440' },
  '4k': { width: 3840, height: 2160, label: '16:9 4K UHD 3840×2160' },
  vertical: { width: 1080, height: 1920, label: '9:16 vertical 1080×1920 (short video)' },
  'vertical-2k': { width: 1440, height: 2560, label: '9:16 vertical 2K 1440×2560' },
  'vertical-4k': { width: 2160, height: 3840, label: '9:16 vertical 4K 2160×3840' },
  square: { width: 1080, height: 1080, label: '1:1 square 1080×1080' },
  portrait: { width: 1080, height: 1350, label: '4:5 portrait 1080×1350 (feed post)' },
  '4:3': { width: 1440, height: 1080, label: '4:3 1440×1080' },
};
