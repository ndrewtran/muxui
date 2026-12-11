import { useState } from "react";
import { ThemePicker } from "@muxui/react";
import { MUXUI_THEME_PRESETS } from "@muxui/react/themes";
import type { MuxUIThemeId } from "@muxui/react/themes";

export function BasicThemePickerExample() {
  const [theme, setTheme] = useState<MuxUIThemeId>("standard-harbour");
  const [random, setRandom] = useState(false);
  // Random only reports. Turning it on rolls another preset here; turning it off keeps the theme.
  const changeRandom = (on: boolean) => {
    setRandom(on);
    const others = MUXUI_THEME_PRESETS.filter(({ id }) => id !== theme);
    if (on) setTheme(others[Math.floor(Math.random() * others.length)]?.id ?? theme);
  };
  return <ThemePicker value={theme} onChange={setTheme} random={random} onRandomChange={changeRandom} />;
}
