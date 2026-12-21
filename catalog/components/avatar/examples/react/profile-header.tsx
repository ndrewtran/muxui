import { Avatar, Text } from '@muxui/react';

export function AvatarProfileHeaderExample() {
  return (
    <div style={{ display: 'flex', gap: '1rem', alignItems: 'center' }}>
      {/* 20% of the viewport, from 56px on a phone to 96px. The name is beside the avatar, so the picture is decorative. */}
      <Avatar.Root size="clamp(3.5rem, 20vw, 6rem)">
        <Avatar.Image src="/avatars/ana.png" alt="" />
        <Avatar.Fallback>AB</Avatar.Fallback>
      </Avatar.Root>
      <div>
        <Text as="h1" variant="heading" size="sm">Ana Barros</Text>
        <Text as="p" color="muted">@anabarros</Text>
      </div>
    </div>
  );
}
