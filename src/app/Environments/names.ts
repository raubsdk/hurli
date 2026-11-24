/**
 * Environment file names, mirroring `classify` and `is_editable_name` in src-tauri/src/environments.rs (Rust owns
 * the rules for runs; this copy decides what the tree lists and how files open). Keep the two in step.
 */
export type EnvironmentFileKind = "variables" | "secrets";

const forbidden = /[\u0000-\u001f\u007f/\\:*?"<>|]/;
const validName = (name: string) => name.length > 0 && !name.startsWith(".") && !forbidden.test(name);

/** "variables" or "secrets" for an environment file (shared or per-environment), otherwise null. */
export function environmentFileKind(name: string): EnvironmentFileKind | null {
  if (name === ".env") return "variables";
  if (name === ".env.secrets" || name === "secrets.env") return "secrets";
  const secret = name.startsWith(".env.secrets.") ? name.slice(".env.secrets.".length) : name.endsWith(".secrets.env") ? name.slice(0, -".secrets.env".length) : null;
  if (secret !== null) return validName(secret) ? "secrets" : null;
  const variables = name.startsWith(".env.") ? name.slice(".env.".length) : name.endsWith(".env") ? name.slice(0, -".env".length) : null;
  return variables !== null && validName(variables) ? "variables" : null;
}

/** Files Hurli lists, opens, creates and renames: Hurl files and environment files. */
export function isEditableName(name: string): boolean {
  if (!name || name.trim() !== name || forbidden.test(name)) return false;
  return (!name.startsWith(".") && name.toLowerCase().endsWith(".hurl")) || environmentFileKind(name) !== null;
}
