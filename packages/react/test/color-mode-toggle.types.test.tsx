import * as React from 'react';
import { ColorModePicker, ColorModeToggle, type ColorModeToggleProps } from '@muxui/react';
import { Moon, Sun } from 'lucide-react';

const setMode = (mode: 'light' | 'dark') => { void mode; };
const animated = <ColorModeToggle size="sm" ref={React.createRef<HTMLLabelElement>()} />;
const icon = <ColorModeToggle appearance="icon" variant="neutral" size="lg" icons={{ light: <Sun />, dark: <Moon /> }} />;
const unpersisted = <ColorModeToggle persist={false} mode="dark" onModeChange={setMode} appearance="icon" />;
const props: ColorModeToggleProps = { appearance: 'icon', storageKey: 'theme', defaultMode: 'dark' };
// @ts-expect-error The animated appearance draws its own glyph, so it takes no icons.
const animatedIcons = <ColorModeToggle icons={{ light: <Sun />, dark: <Moon /> }} />;
// @ts-expect-error The animated appearance takes no variant.
const animatedVariant = <ColorModeToggle variant="neutral" />;
const extraSmall = <ColorModeToggle size="xs" />;
// @ts-expect-error Sizes are IconButton's: xs, sm, md and lg.
const wrongSize = <ColorModeToggle size="xl" />;
// @ts-expect-error A toggle the page keeps needs mode.
const unpersistedNoMode = <ColorModeToggle persist={false} onModeChange={setMode} />;
// @ts-expect-error A toggle the page keeps needs onModeChange.
const unpersistedNoHandler = <ColorModeToggle persist={false} mode="dark" />;
// @ts-expect-error onModeChange is a function, never undefined, when the page keeps the mode.
const unpersistedUndefinedHandler = <ColorModeToggle persist={false} mode="dark" onModeChange={undefined} />;
// @ts-expect-error Nothing is saved, so there is no storage key.
const unpersistedKey = <ColorModeToggle persist={false} mode="dark" onModeChange={setMode} storageKey="theme" />;
// @ts-expect-error Nothing is restored, so there is no default mode.
const unpersistedDefault = <ColorModeToggle persist={false} mode="dark" onModeChange={setMode} defaultMode="light" />;

const picker = <ColorModePicker persist={false} mode="system" onModeChange={(mode) => { const next: 'light' | 'dark' | 'system' = mode; void next; }} />;
// @ts-expect-error A picker the page keeps needs mode and onModeChange.
const pickerNoMode = <ColorModePicker persist={false} />;
// @ts-expect-error Nothing is saved, so there is no storage key.
const pickerKey = <ColorModePicker persist={false} mode="light" onModeChange={() => {}} storageKey="theme" />;

void [animated, icon, unpersisted, props, animatedIcons, animatedVariant, wrongSize, unpersistedNoMode, unpersistedNoHandler, unpersistedUndefinedHandler, unpersistedKey, unpersistedDefault, picker, pickerNoMode, pickerKey];
