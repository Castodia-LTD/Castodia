"use client";

import Image from "next/image";
import { useEffect, useState, type ReactNode } from "react";

import { staffPhotoPath } from "@/lib/care/storage/staffPhotoPath";
import { createClient } from "@/lib/supabase/client";

type Props = {
  staffId: string;
  storedPhoto?: string | null;
  alt: string;
  sizes: string;
  fallback: ReactNode;
};

export function StaffPhoto({ staffId, storedPhoto, alt, sizes, fallback }: Props) {
  const path = staffPhotoPath(storedPhoto, staffId);
  if (!path) return fallback;
  return <SignedPhoto key={path} path={path} alt={alt} sizes={sizes} fallback={fallback} />;
}

function SignedPhoto({ path, alt, sizes, fallback }: Pick<Props, "alt" | "sizes" | "fallback"> & { path: string }) {
  const [url, setUrl] = useState<string>();

  useEffect(() => {
    let mounted = true;
    void createClient().storage.from("staff-photos").createSignedUrl(path, 120).then(
      ({ data, error }) => {
        if (mounted && !error) setUrl(data?.signedUrl);
      },
      () => undefined,
    );
    return () => { mounted = false; };
  }, [path]);

  if (!url) return fallback;
  return (
    <Image src={url} alt={alt} fill sizes={sizes} unoptimized loading="eager"
      referrerPolicy="no-referrer" className="object-cover" onError={() => setUrl(undefined)} />
  );
}
