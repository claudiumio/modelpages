import { AudioLines, Image as ImageIcon, Text as TextIcon, Video } from "lucide-react";

export type Medium = "text" | "image" | "audio" | "video";

// Lucide (ISC) via lucide-react, official names: text, image, audio-lines, video.
const ICONS = {
  text: TextIcon,
  image: ImageIcon,
  audio: AudioLines,
  video: Video,
};

export default function MediaIcon({ medium, size = 14 }: { medium: Medium; size?: number }) {
  const Icon = ICONS[medium];
  return <Icon size={size} strokeWidth={1.8} aria-hidden="true" focusable="false" />;
}
