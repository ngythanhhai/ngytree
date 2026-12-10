import {
  FileCodeIcon,
  FileCogIcon,
  FileIcon,
  FileJsonIcon,
  FileMusicIcon,
  FileTextIcon,
  FileVideoCameraIcon,
  ImageIcon,
  type LucideIcon,
} from "lucide-react";
import { extension } from "@/shared/lib";
import { mediaKind, type MediaKind } from "../lib/media";

const BY_EXTENSION: Record<string, LucideIcon> = {
  ts: FileCodeIcon, tsx: FileCodeIcon, js: FileCodeIcon, jsx: FileCodeIcon, mjs: FileCodeIcon,
  rs: FileCodeIcon, py: FileCodeIcon, go: FileCodeIcon, java: FileCodeIcon, kt: FileCodeIcon,
  c: FileCodeIcon, h: FileCodeIcon, cpp: FileCodeIcon, cs: FileCodeIcon, rb: FileCodeIcon,
  php: FileCodeIcon, swift: FileCodeIcon, sh: FileCodeIcon, zsh: FileCodeIcon, css: FileCodeIcon,
  html: FileCodeIcon, sql: FileCodeIcon,
  json: FileJsonIcon,
  toml: FileCogIcon, yaml: FileCogIcon, yml: FileCogIcon, ini: FileCogIcon, lock: FileCogIcon,
  md: FileTextIcon, txt: FileTextIcon, csv: FileTextIcon, log: FileTextIcon,
  // An image the viewer does not open.
  icns: ImageIcon,
};

const BY_MEDIA: Record<MediaKind, LucideIcon> = { image: ImageIcon, video: FileVideoCameraIcon, audio: FileMusicIcon };

export function FileTypeIcon({ name, className }: { name: string; className?: string }) {
  const media = mediaKind(name);
  const Icon = BY_EXTENSION[extension(name)] ?? (media ? BY_MEDIA[media] : FileIcon);
  return <Icon className={className} />;
}
