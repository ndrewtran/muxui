import { Image } from '@muxui/react';

// A labelled panel the size of the box. A data URL keeps the example self-contained.
const overview = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='320' height='180'%3E%3Crect width='320' height='180' fill='%23e5e7eb'/%3E%3Ctext x='160' y='98' text-anchor='middle' font-family='sans-serif' font-size='24' fill='%23111827'%3EWorkspace overview%3C/text%3E%3C/svg%3E";

export function BasicImageExample() {
  return <Image
    src={overview}
    alt="Workspace overview"
    width={320}
    height={180}
    radius="md"
    fit="cover"
    fallbackSrc="/images/workspace-fallback.png"
  />;
}
