const WINDOWS = /^[A-Za-z]:/;

export function fromFileUrl(uri: string): string {
  const stripped = uri.startsWith("file://") ? uri.slice("file://".length) : uri;
  let path = stripped;
  try {
    path = decodeURIComponent(stripped);
  } catch {
    path = stripped;
  }
  if (/^\/[A-Za-z]:/.test(path)) path = path.slice(1);
  return WINDOWS.test(path) ? path.replace(/\//g, "\\") : path;
}

export function folderOf(paths: string[]): string {
  if (paths.length === 0) return "";
  if (paths.length === 1) return paths[0];
  const windows = paths.some((path) => path.includes("\\"));
  const separator = windows ? "\\" : "/";
  const parts = paths.map((path) => path.split(/[\\/]/));
  const last = parts.reduce((shortest, current) =>
    current.length < shortest.length ? current : shortest,
  );
  let shared = 0;
  while (
    shared < last.length - 1 &&
    parts.every((part) => part[shared] === last[shared])
  ) {
    shared += 1;
  }
  return last.slice(0, shared).join(separator);
}
