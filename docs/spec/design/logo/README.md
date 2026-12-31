# App logo

A tree drawn as a git graph: one trunk that forks into three branches, each ending in a commit node. Three strokes and three dots, so it still reads at 32 px in the Dock and Finder.

| File | Background | Mark | Status |
|---|---|---|---|
| `ngytree-logo-teal.svg` | teal gradient `#2dd4bf` → `#0f766e` | white | In use: the app icon and the favicon |
| `ngytree-logo-dark.svg` | dark gradient `#1f2937` → `#0b0f14` | teal `#5eead4` | Kept as an alternative |

Both use the shape of the macOS icon grid: on a 1024 canvas, an 824 square with corner radius 185 and 100 around it.

The app icon source is `apps/src-tauri/icons/app-icon.svg`, a copy of the teal logo; `apps/public/favicon.svg` is another copy. To switch logos, copy the SVG there, keep the comment at the top of `app-icon.svg`, and regenerate the icon set as that comment says.
