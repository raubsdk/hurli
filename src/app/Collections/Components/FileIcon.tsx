import { FileCode2, KeyRound, SlidersHorizontal } from "lucide-react";
import { environmentFileKind } from "../../Environments/names";

/** A file's icon by kind: Hurl request, environment variables, or secrets. */
export function FileIcon({ name, size }: { name: string; size: number }) {
  const kind = environmentFileKind(name);
  const Icon = kind === "secrets" ? KeyRound : kind === "variables" ? SlidersHorizontal : FileCode2;
  return <Icon size={size} aria-hidden="true" className="shrink-0" />;
}
