import { DocumentTextIcon, FilmIcon, PhotoIcon, SpeakerWaveIcon } from "@heroicons/react/24/solid";

export type Medium = "text" | "image" | "audio" | "video";

// Heroicons (MIT) 24/solid: DocumentText, Photo, SpeakerWave, Film.
const ICONS = {
  text: DocumentTextIcon,
  image: PhotoIcon,
  audio: SpeakerWaveIcon,
  video: FilmIcon,
};

export default function MediaIcon({ medium, size = 14 }: { medium: Medium; size?: number }) {
  const Icon = ICONS[medium];
  return <Icon width={size} height={size} aria-hidden="true" />;
}
