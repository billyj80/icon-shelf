# Icon Shelf 0.9.0 — Keyboard Shortcuts

Derived from a code review of `public/index.html` (0.9.0) and compared against `README.md`. The app was not run; behavior is as read from the source. The global and select-mode key handlers are unchanged since 0.7.0; 0.9.0 adds ZIP bundles, which bring the keyboard and mouse inputs listed below.

## Global shortcuts

| Key | Action | When it works |
|---|---|---|
| `/` | Focus the search box | Not while typing in a text field |
| `G` | Switch to grid view | No preview/dialog open |
| `L` | Switch to list view | No preview/dialog open |
| `R` | Refresh the library | No preview/dialog open; not with Ctrl/Cmd held |
| `F` | Favorite / unfavorite the open icon | Only while the preview dialog is open |
| `Ctrl/Cmd + Shift + C` | Download the selected icon | Whenever an icon is selected |
| `Esc` | Close the preview dialog | A dialog is open |
| `Esc` | Close the mobile menu drawer and bottom sheet | No dialog open |

## Multi-select mode

| Input | Action |
|---|---|
| `Ctrl/Cmd + A` | Select all icons currently shown; deselects them if all are already selected (not while typing in a field) |
| `Esc` | Cancel a pending move/delete confirmation; if nothing is pending, exit select mode |
| Click | Add or remove a single icon |
| `Ctrl/Cmd + Click` | Toggle an icon and enter select mode, even from normal mode |
| `Shift + Click` | Select the range from the last clicked icon |

## Dialogs and forms

| Input | Action |
|---|---|
| `Enter` | Confirm rename and prompt dialogs (including **Rename** in the bundle window) |
| `Enter` | Submit the 2FA setup code |
| `Esc` | Cancel confirm and prompt dialogs (backdrop click does the same) |
| `Ctrl/Cmd + V` | Paste SVG markup in the "Paste SVG" dialog (native browser paste) |

## ZIP bundles (new in 0.9.0)

| Input | Action |
|---|---|
| `Enter` or `Space` | Open the focused bundle card (in **Shared**) |
| Click | Open a bundle card to see its QR code, copy the link, download the ZIP or stop sharing |

## Non-keyboard input

- Drag files anywhere on the page to upload them.
- Drag icons onto a collection in the sidebar to move them.
- Mouse wheel over the preview window zooms in and out (up to 1000%).
- When the icon is larger than the preview window, drag it with the mouse to move it; double-click recentres it.

## Findings

1. **README now covers the shortcuts.** As of 0.9.0 its Keyboard shortcuts section matches the tables above, including select mode, `Ctrl/Cmd+Shift+C` and the mobile `Esc` behavior. (The in-app Shortcuts window abbreviates the select-mode `Esc` row to "Exit select mode"; the table above is the fuller behavior.)
2. **`G`, `L`, `R` don't check for typing.** Only `/` skips text fields. Typing "g", "l" or "r" in the search box can toggle the view or refresh the library, and `F` can fire while typing in a rename field inside the preview dialog. Reusing the typing check already used for `/` would fix this.
3. **`G` and `L` ignore modifier keys.** Browser shortcuts such as `Ctrl+L` (address bar) would also switch to list view. `R` already guards against this.
4. **Still open from 0.7.0:** findings 2 and 3 are unchanged in 0.9.0; the `G`, `L` and `R` handlers still have no typing or modifier check.
