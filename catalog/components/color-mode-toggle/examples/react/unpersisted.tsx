import { useState } from "react";
import { ColorModeToggle } from "@muxui/react";
import type { ColorMode } from "@muxui/react";

export function UnpersistedColorModeToggleExample() {
  // The page keeps the mode and applies it to a preview only: nothing is saved, and the document root is left alone.
  const [mode, setMode] = useState<ColorMode>("light");
  return (
    <div data-muxui-color-scheme={mode}>
      <ColorModeToggle persist={false} mode={mode} onModeChange={setMode} aria-label="Preview dark mode" />
    </div>
  );
}
