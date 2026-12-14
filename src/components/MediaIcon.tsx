import { FilmSlate, Image as ImageIcon, TextAa, Waveform } from "@phosphor-icons/react";

export type Medium = "text" | "image" | "audio" | "video";

// Phosphor (MIT) via @phosphor-icons/react: TextAa, Image, Waveform, FilmSlate.
const ICONS = {
  text: TextAa,
  image: ImageIcon,
  audio: Waveform,
  video: FilmSlate,
};

export default function MediaIcon({ medium, size = 14 }: { medium: Medium; size?: number }) {
  const Icon = ICONS[medium];
  return <Icon size={size} weight="bold" aria-hidden="true" />;
}
