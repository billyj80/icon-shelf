# Icon Shelf 1.1.0 — Keyboard Shortcuts

Derived from a code review of `public/index.html` (1.1.0) and compared against `README.md`. The app was not run; behavior is as read from the source. The global and select-mode key handlers are unchanged since 0.7.0; 0.9.0 added ZIP bundles, 1.0.1 added icon colour editing and 1.1.0 adds the Bin window, which bring the inputs listed below. User accounts (1.0.0), the language setting and Android XML icons (including **Convert to SVG**) add no shortcuts.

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

## Bin window (new in 1.1.0)

Open **Bin** in the sidebar. The icons in the Bin window are keyboard-focusable cards that act as checkboxes. The select-mode shortcuts do not apply here, because that mode only handles keys when no dialog is open.

| Input | Action |
|---|---|
| `Tab` / `Shift + Tab` | Move between the icons and the **Select all**, **Restore**, **Delete forever**, **Empty bin** and **Close** buttons |
| `Space` or `Enter` | Tick or untick the focused icon (focus stays on it) |
| Click | Tick or untick an icon |
| `Esc` | Close the Bin window; in a confirmation dialog it cancels the confirmation |

`Ctrl/Cmd + A` does not select icons in the Bin window; use the **Select all** / **Select none** button. The Bin is hidden for read-only accounts, so they have none of these inputs.

## Icon colour editing (new in 1.0.1)

Applies in the ••• window for SVG icons. Read-only accounts can use it too, as a preview that is never saved. There are no dedicated key shortcuts; every control is a button, the colour wheel, the brightness slider or a value box (**RGB** 0–255, **CMYK** 0–100%, **HEX**). See **Change icon colour** in `icon-shelf-how-to-use.md` for what each does.

| Input | Action |
|---|---|
| Click **Custom** | Open or close the colour panel |
| Click or drag on the wheel | Pick hue and saturation; the SVG source and preview update as you move |
| **Brightness** slider (`←` / `→` when focused) | Change brightness |
| Type in **R**, **G**, **B**, **C**, **M**, **Y**, **K** or **HEX** | Set the colour; the other boxes follow. HEX accepts `#3378ff`, `3378ff` or `#37f`. Boxes also take `↑` / `↓` |
| `Tab` / `Shift + Tab` | Move between the colour buttons and boxes |
| `Enter` or `Space` on **Black** / **White** | Apply that colour |
| Click **Reset** | Restore the source as it was when the window opened |
| `Esc` | Close the icon window (unsaved colour changes are discarded) |

Click **Save changes** to keep a colour edit. The ✦ Smart, Original, Force white and Force black buttons in the right-hand panel are mouse or touch only.

## Non-keyboard input

- Drag files anywhere on the page to upload them.
- Drag icons onto a collection in the sidebar to move them.
- Mouse wheel over the preview window zooms in and out (up to 1000%).
- When the icon is larger than the preview window, drag it with the mouse to move it; double-click recentres it.

## Findings

1. **README now covers the shortcuts.** As of 0.9.0 its Keyboard shortcuts section matches the tables above, including select mode, `Ctrl/Cmd+Shift+C` and the mobile `Esc` behavior. (The in-app Shortcuts window abbreviates the select-mode `Esc` row to "Exit select mode"; the table above is the fuller behavior.)
2. **`G`, `L`, `R` don't check for typing.** Only `/` skips text fields. Typing "g", "l" or "r" in the search box can toggle the view or refresh the library, and `F` can fire while typing in a rename field inside the preview dialog. Reusing the typing check already used for `/` would fix this.
3. **`G` and `L` ignore modifier keys.** Browser shortcuts such as `Ctrl+L` (address bar) would also switch to list view. `R` already guards against this.
4. **Still open from 0.7.0:** findings 2 and 3 are unchanged in 1.1.0; the `G`, `L` and `R` handlers still have no typing or modifier check.
5. **Typing in the colour boxes:** `F`, `G`, `L` and `R` follow finding 2, so typing a letter in a colour box (for example `f` in a HEX value) can trigger them. `F` favourites the open icon while the icon window is open. Reusing the typing check from `/` would fix this too.
