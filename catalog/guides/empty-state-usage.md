# EmptyState usage

Use EmptyState for an area that holds nothing yet or nothing that matches, such as a folder with no bookmarks, a search with no results, or a side pane before its first item. It says what is empty and what to do next.

## Choosing a size

- Use `md`, the default, for a page or a panel.
- Use `sm` in a side pane, a popover or the empty slot of a list, where the larger icon and inset would crowd the space.

## Content

- Make the `title` say what is empty, such as No bookmarks yet or No tabs match. Do not apologise or blame.
- Use the `description` for the reason or the next step, in a sentence or two.
- Offer one action that fixes the emptiness, such as Import bookmarks or Clear search, and at most one more. Leave actions out when there is nothing to do.
- An icon is decorative and is not read. Leave it out in a small space.

## Headings and announcements

- Give a `headingLevel` when the empty state stands for a whole page or section, so the page outline keeps its heading: 1 when it is the whole page, otherwise the level of the section. Inside a list or a pane, leave it out and the title is a paragraph.
- By default EmptyState announces nothing. When it replaces results after a search or a filter, announce the result count from the search, such as No results, so people who cannot see the area hear it. Give the EmptyState the status role only when nothing else announces the change.

The Basic React EmptyState example fills an empty bookmarks page. The Small EmptyState in a side pane example shows a search with no matches in a narrow pane.

## Common mistake

Showing an empty state while content is still loading. Use [Skeleton](/components/skeleton/) or a [ProgressCircle](/components/progress-circle/) until the result is known, then show EmptyState only when there is nothing.
