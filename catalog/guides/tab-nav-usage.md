# TabNav usage

Use TabNav for a row of tabs where each tab is its own page, such as queue filters, section columns or settings sections. It looks and moves like [Tabs](/components/tabs/), but each tab is a link in a navigation landmark.

## TabNav or Tabs

- Use TabNav when each tab goes to its own address, so it can be bookmarked, shared and opened in a new tab.
- Use [Tabs](/components/tabs/) when tabs switch panels on one page.
- Use [Sidebar](/components/sidebar/) or [HeaderNav](/components/header-nav/) for an app's main navigation.

## Router

- Give MuxProvider your router's navigate function and useHref hook. Each link then navigates through the router without a page load; without them it is an ordinary link.
- Pass the current route's item id as `value`. TabNav does not read the address itself.
- Render TabNav in a layout that stays mounted across the pages it links, so the indicator slides from the old page to the new one. A TabNav that remounts with each page shows the new current link at once.
- Without scripts, an overflow row starts at its first item, so the current item may be out of view until the page hydrates.

## Content

- Name the landmark with `aria-label` or `aria-labelledby`, such as Settings, so it is told apart from the page's other navigation.
- Keep labels short, a word or two each. The variants and sizes are those of Tabs; overflow suits a row that may not fit.

The Basic React TabNav example shows a row of queue filters. The TabNav with a router example navigates through MuxProvider.

## Common mistake

Using TabNav to switch panels on one page. Its links take the user to another page and its items have no panels; use [Tabs](/components/tabs/) for panels.
