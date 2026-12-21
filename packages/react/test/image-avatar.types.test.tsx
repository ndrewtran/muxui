import { createRef } from 'react';
import { Avatar, Image } from '@muxui/react';

const imageRef = createRef<HTMLImageElement>();
const avatarRef = createRef<HTMLSpanElement>();
const avatarImageRef = createRef<HTMLImageElement>();

const image = <Image ref={imageRef} src="/logo.svg" alt="Mux logo" width={160} height={96} fit="contain" radius="md" loading="lazy" />;
const decorativeImage = <Image src="/pattern.svg" alt="" />;
const avatar = (
  <Avatar.Root ref={avatarRef} size="sm" aria-label="Workspace avatar">
    <Avatar.Image ref={avatarImageRef} src="/avatar.svg" alt="Workspace avatar" />
    <Avatar.Fallback><strong>WS</strong></Avatar.Fallback>
  </Avatar.Root>
);
const fallbackOnly = <Avatar.Root><Avatar.Fallback>WS</Avatar.Fallback></Avatar.Root>;
const customAvatars = <>
  <Avatar.Root size={96} /><Avatar.Root size="6rem" /><Avatar.Root size="24.5px" /><Avatar.Root size="20cqi" /><Avatar.Root size="10svmin" />
  <Avatar.Root size="var(--profile-avatar)" /><Avatar.Root size="clamp(3.5rem, 20vw, 6rem)" />
</>;
const unavailableAvatarImage = <Avatar.Image alt="Workspace avatar" />;
const decorativeAvatarImage = <Avatar.Image alt="" />;
void image;
void decorativeImage;
void avatar;
void fallbackOnly;
void customAvatars;
void unavailableAvatarImage;
void decorativeAvatarImage;

// The public Image API requires an explicit alt string, including the empty decorative value.
// @ts-expect-error Images must declare their accessible or decorative alt text.
const unnamedImage = <Image src="/logo.svg" />;
void unnamedImage;
// @ts-expect-error Avatar images follow the same explicit alt rule as Image.
const unnamedAvatarImage = <Avatar.Image src="/avatar.svg" />;
void unnamedAvatarImage;

// Mux owns the visual vocabulary for Image and Avatar.
// @ts-expect-error Image fit values are finite.
const invalidFit = <Image src="/logo.svg" alt="Logo" fit="stretch" />;
void invalidFit;
// @ts-expect-error An Avatar size is a named size or a length, not a bare word.
const invalidAvatarSize = <Avatar.Root size="medium">WS</Avatar.Root>;
void invalidAvatarSize;
// @ts-expect-error A size name Avatar does not have is a typo, not a length.
const unknownAvatarSize = <Avatar.Root size="xl" />;
void unknownAvatarSize;
// @ts-expect-error A percentage would size the box and the initials against different things.
const percentageAvatarSize = <Avatar.Root size="50%" />;
void percentageAvatarSize;
