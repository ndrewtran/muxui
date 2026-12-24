# Sidebar usage

Use Sidebar for persistent navigation beside the main content, with a separate header and drawer for narrow layouts. Provide an accessible name for the column.

## Sidebar or HeaderNav

- Use Sidebar for many destinations, grouped pages, or navigation that stays beside the content.
- Use [HeaderNav](/components/header-nav/) for a few top-level destinations in a header.
- Use [Tree](/components/tree/) to browse items in a data hierarchy, such as files, not to move between pages.

## Flat links or a group

- Keep the destinations people use most as flat links, so they stay visible.
- Group related secondary pages under one label, one level deep, such as Now, Next, and Later under Roadmap.
- A group starts closed, so open the one that holds the current page with `defaultExpanded` and mark that page `current`.

This is a teaching preference, not a limit. Sidebar supports groups of any depth, and a link beside its own group toggle. The Sidebar flat links or a group example shows the same destinations both ways.

## Pictures

- Give a row a `picture` in place of its `icon` when people know the destination by how it looks, such as a team, a person or a project. Use an icon for everything else.
- Pass a small [Avatar](/components/avatar/) or an image. The row sets its size: 32px in a row taller than the others, or 24px in a `compact` column, where every row is the same height.
- A picture is decorative: it is hidden from assistive technology, and the label names the row, folded too. Say anything else it shows, such as a pending state, in the label or the `badge`.
- Set `pictures` on Provider when any row can have one. The label of every top-level row with an icon or a picture then starts at the same place, in the column, the folded rail and the drawer, and stays there while the first picture is still to come. A row with neither keeps its own place, so give it an icon. The Sidebar pictures example shows it.
- The setting reaches only parts inside the Provider, so wrap a column or drawer that does not fold in one too.

## Tiles

- Use a NavTile for one or two destinations that should stand out for a while, such as an event, a campaign or a featured project. Use a NavItem for everything else: a tile takes the room of two rows or more, and a column of tiles has nothing that stands out.
- A tile needs only a `title` and an `href`. Add a `description` and a small `meta` line when they help people decide. The title is cut after three lines, the description after two and the small line after one.
- A tile has no icon, badge, action or nested items. A destination that needs one is a NavItem.
- `edge` is the default `variant` and the quietest: the picture runs down the start edge beside a light wash of the colour. `solid` fills the tile with the colour, for a stronger call. `cover` fills it with the picture, for when the picture is the reason to look.
- Use one variant in a sidebar. Several in one column compete, and none of them stands out.
- Give `color` any opaque hex or rgb() colour, even one a person picks. Mux UI works out readable text from it, so there is no text colour to choose. A value it cannot read, or one that is not opaque, is ignored: the tile is neutral, or a `cover` puts its words on black.
- Pass one image, or a node that fills its box, as the `picture`. It is cropped to a tall strip in `edge`, a circle in `solid`, and the whole tile in `cover`, where the words sit over its lower half. Folded, it is a 32px square, or 24px in a `compact` sidebar, and a circle in `solid`. Choose one with its subject in the middle that still reads when small, and no words in it.
- The picture is decorative and hidden from assistive technology, so say anything it adds in the words. Without a picture, a folded tile shows the first character of its title on the colour.
- The Sidebar tiles example shows the three variants with the same content.

## Row actions and breaks

- Give a row an action of its own, such as Pin or a menu of options, with `action`. It sits after the link as a separate control and tab stop, so it works without hover. Name it for its row, such as Pin Atlas.
- Folded, the action keeps its tab stop and shows over its row while it has keyboard focus. Pointer users reach it in the open sidebar.
- Break a long group of rows, such as pinned rows from the rest, with NavDivider inside the list. Between rows it separates groups without headings. It is decorative, so use a Section when the groups need names. The Sidebar row actions example shows both.
- To divide named sections visibly, put a NavDivider before each Section inside one NavList. The pair gets equal space above and below the line, and a folded rail draws the line once.

## Collapsible sections

- Make a Section's heading fold its rows with `collapsible`. A collapsible section starts open, and closing it moves focus on a hidden row to the heading.
- The heading is a button that Enter and Space operate. Its rows show and hide at once, with no motion, and render open or closed on the server as their state says.
- A folded rail has no room for headings, so it shows every section's rows and hides the heading buttons.
- Nested entries take an `icon`, drawn smaller than a top-level one. The Sidebar collapsible sections example shows both.

## Landmark and foot

- Give the navigation list a `navLabel` to wrap it in a named navigation landmark, distinct from header and phone navigation. Root alone is not one.
- Put actions that must stay in view, such as Help, in a Footer after the list. It stays at the column's foot while the list scrolls, open and folded, and sticks to the bottom of the window when the column runs past it. The Sidebar pinned footer example shows it.

## Widths and colours

- A layout beside a folding sidebar can read its widths from `--muxui-component-sidebar-open-size` and `--muxui-component-sidebar-rail-size`, instead of restating them. Add the 1px edge unless the border is hidden.
- Change the open width with `--muxui-component-sidebar-open-size`, set on Root or above it, not with a width on Root. A sidebar that loads folded lays a tile's words out for that size, so another width wraps them again once, as it first unfolds.
- Set `--muxui-component-sidebar-background` and `--muxui-component-sidebar-border-color` on Root to give one sidebar the page's ground and edge, in light and dark. The Sidebar beside a layout example uses all four.
- Parts of your own inside Root that change when it folds can run on its clock: transition them over `--muxui-component-sidebar-fold-transition-duration` with `--muxui-component-sidebar-fold-transition-easing`. Reduced motion sets the duration to zero. To remove a part once it has faded, delay its removal by the same duration.

## Column and drawer

Sidebar has no breakpoint of its own. The column and the header that opens the drawer are separate parts, and both show at every width until the application hides one. Wrap the drawer part in an element so the application has something to hide. The Responsive Sidebar example swaps them by the width of their container.

The drawer shows the navigation it is given and does not copy the column's. Pass the same navigation to both and mark the current page in each copy. Inside a provider, widening the layout while the drawer is open closes it and moves focus to the matching link in the column.

## Height and scrolling

The column fills the height of its container, so place it in one that has a height. Its navigation list scrolls when it is taller than the column, and the drawer, which is as tall as the viewport, scrolls its navigation the same way.

## Account card and menu

- AccountCard shows a name, an email, and an avatar.
- Put one AccountMenu inside the card for the account's own actions, such as Profile and Sign out. The card's Account options button opens it, and Escape closes it and returns focus to the button. A card without an AccountMenu has no button.
- Build the menu from [Menu](/components/menu/) items, and keep it to actions about the account. Navigation belongs in the column.

## Content

- Label each destination with a short noun, such as Inbox.
- Give each top-level item an icon or a picture. Without one, a folded rail shows only the first character of the item's label.
- Folded, header content is clipped to the rail, so give the header a compact leading mark that fits in it.

## Common mistake

Marking the current page in only one copy of the navigation. The drawer does not copy the column's navigation, so mark the current item in both.
