export const shortcutLabel = (platform: string) =>
  /mac|iphone|ipad|ipod/i.test(platform) ? "⌘ K" : "Ctrl K";
