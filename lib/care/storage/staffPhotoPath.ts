export function staffPhotoPath(value: string | null | undefined, staffId: string) {
  if (!value) return null;
  let path = value;
  if (value.startsWith("https://")) {
    const prefix = "/storage/v1/object/public/staff-photos/";
    try {
      const url = new URL(value);
      if (url.origin !== new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).origin ||
          !url.pathname.startsWith(prefix)) return null;
      path = decodeURIComponent(url.pathname.slice(prefix.length));
    } catch {
      return null;
    }
  }

  const [owner, file, ...rest] = path.split("/");
  if (owner !== staffId || rest.length || !/^profile-[\w-]+\.(jpe?g|png|webp)$/i.test(file ?? "")) {
    return null;
  }
  return path;
}
