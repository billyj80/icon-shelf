# Icon Shelf 0.7.0 — Keyboard Shortcuts

Derived from a code review of `public/index.html` and compared against `README.md`. The app was not run; behavior is as read from the source.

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
| `Enter` | Confirm rename and prompt dialogs |
| `Enter` | Submit the 2FA setup code |
| `Esc` | Cancel confirm and prompt dialogs (backdrop click does the same) |
| `Ctrl/Cmd + V` | Paste SVG markup in the "Paste SVG" dialog (native browser paste) |

## Non-keyboard input

- Drag files anywhere on the page to upload them.
- Drag icons onto a collection in the sidebar to move them.

## Findings

1. **README is incomplete.** It documents `/`, `Esc`, `G`, `L`, `R` and `F`, but omits the select-mode shortcuts, `Ctrl/Cmd+Shift+C`, and the mobile `Esc` behavior.
2. **`G`, `L`, `R` don't check for typing.** Only `/` skips text fields. Typing "g", "l" or "r" in the search box can toggle the view or refresh the library, and `F` can fire while typing in a rename field inside the preview dialog. Reusing the typing check already used for `/` would fix this.
3. **`G` and `L` ignore modifier keys.** Browser shortcuts such as `Ctrl+L` (address bar) would also switch to list view. `R` already guards against this.
