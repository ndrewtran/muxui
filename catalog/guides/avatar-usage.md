# Avatar usage

Use Avatar for a compact picture of a person or workspace. `Avatar.Image` shows the picture, and `Avatar.Fallback` shows its content while there is no picture.

## Choosing fallback content

The fallback stays visible while the image loads, when no source is given, and after the image fails.

- Use a short, identity-derived fallback where it is meaningful, such as AB for a person or WS for a workspace.
- Use a generic glyph, such as a person silhouette, when no useful abbreviation exists, such as for an unnamed guest.
- Write the abbreviation in the person's own script. One character can be enough, as in 田 for 田中 太郎.
- Write each string in your own code. Avatar does not derive an abbreviation from a name.

The Avatar fallbacks example shows Latin, Cyrillic, and Japanese abbreviations, a workspace, a glyph, and fallbacks coloured by handle. The Basic React Avatar example pairs an image with its fallback.

## Sizes

- Use `sm`, `md` or `lg` in a row or a header. They match the control heights, so an avatar lines up with the buttons and fields beside it. `md` is the default.
- For any other size, such as on a profile page, pass a number of pixels, `size={96}`, or a CSS length, `size="6rem"`. The initials scale with the avatar.
- A size must be above 0, so don't pass a measurement before it has a value.
- Percentages and `em` units are not accepted on their own. Avatar cannot check inside a CSS function or a custom property, so keep them out of those too: the box and the initials would measure them against different things.

For a size that changes with the viewport, set a custom property in your own stylesheet and pass it. Give the property a unit, 96px rather than 96. The size is right from the first paint of a server-rendered page.

```css
:root { --profile-avatar: 6rem; }
@media (max-width: 30rem) { :root { --profile-avatar: 3.5rem; } }
```

```tsx
<Avatar.Root size="var(--profile-avatar)">
```

The Avatar profile header example uses `clamp()` instead, so the avatar follows the viewport's width.

## Colour

The fallback takes the colour of the text around the avatar, and the disc behind it is that colour at 5%. The initials reach 4.5:1 with a surface's default text, and with on-strong text on a strong surface such as a Popover's. Inside muted, secondary, or link text the initials take that colour, and the disc costs it a little contrast.

- Place an avatar inside an element that sets a text colour. A colour scheme scope alone sets none, so inside a dark scope on a light page with no colour set, the initials inherit the page's dark text, as plain text does.
- An image with transparent areas shows the 5% tint behind them.

To tell people apart in a list, give `Avatar.Root` a `colorKey`. The fallback then takes one of 11 colours, and the same string always gives the same one, on every page and at every size.

```tsx
<Avatar.Root colorKey="@ana@example.social"><Avatar.Fallback>AB</Avatar.Fallback></Avatar.Root>
```

- Pass a stable identifier, such as a full handle or an account id. A display name changes, and the colour would change with it.
- The string is read exactly as given, so @Ana and @ana can differ. Choose one case and one form, and use them everywhere.
- A colour is not an identifier. Many people share each one, so keep the name or the initials beside it.
- The colours don't follow the theme. They have a light and a dark form, and stay the same in every theme and in more contrast.
- Only the fallback is coloured. A loaded picture looks as it does without a key.
- A Mux UI release that adds, removes or reorders the colours moves people to other colours, so it counts as a breaking change.

## Content

- Give `Avatar.Image` an `alt` that names the person for an informative avatar, and `alt=""` for a decorative one, such as an avatar beside the person's visible name.
- Keep the fallback to one or two characters, or to one glyph. The avatar is a small round surface.
- For a picture that is not a person or workspace, use [Image](/components/image/).

## Common mistake

Putting a full name in the fallback. The round surface clips what does not fit, so the name is cut off. Use an abbreviation, or a generic glyph when there is none.
