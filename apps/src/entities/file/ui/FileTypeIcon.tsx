import {
  FileCodeIcon,
  FileCogIcon,
  FileIcon,
  FileJsonIcon,
  FileTextIcon,
  ImageIcon,
  type LucideIcon,
} from "lucide-react";
import { extension } from "@/shared/lib";

const BY_EXTENSION: Record<string, LucideIcon> = {
  ts: FileCodeIcon, tsx: FileCodeIcon, js: FileCodeIcon, jsx: FileCodeIcon, mjs: FileCodeIcon,
  rs: FileCodeIcon, py: FileCodeIcon, go: FileCodeIcon, java: FileCodeIcon, kt: FileCodeIcon,
  c: FileCodeIcon, h: FileCodeIcon, cpp: FileCodeIcon, cs: FileCodeIcon, rb: FileCodeIcon,
  php: FileCodeIcon, swift: FileCodeIcon, sh: FileCodeIcon, zsh: FileCodeIcon, css: FileCodeIcon,
  html: FileCodeIcon, sql: FileCodeIcon,
  json: FileJsonIcon,
  toml: FileCogIcon, yaml: FileCogIcon, yml: FileCogIcon, ini: FileCogIcon, lock: FileCogIcon,
  md: FileTextIcon, txt: FileTextIcon, csv: FileTextIcon, log: FileTextIcon,
  png: ImageIcon, jpg: ImageIcon, jpeg: ImageIcon, gif: ImageIcon, webp: ImageIcon, svg: ImageIcon, icns: ImageIcon, ico: ImageIcon,
};

export function FileTypeIcon({ name, className }: { name: string; className?: string }) {
  const Icon = BY_EXTENSION[extension(name)] ?? FileIcon;
  return <Icon className={className} />;
}
