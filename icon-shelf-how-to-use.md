# Icon Shelf — Quick Guide

Icon Shelf is a self-hosted icon library manager. Your icons stay as plain files in a folder, so there is no database. It supports SVG, PNG, JPEG, WebP, JPEG XL, ICO, EPS, AI, PSD and Android XML.

## Add icons

- **Upload button** in the top bar, or **drag files** anywhere onto the page.
- **Paste SVG** from the clipboard, via the right-hand panel. If the browser blocks clipboard access, a dialog opens where you paste the markup with Ctrl/Cmd+V.
- **Drop files into the `icons/` folder** on the server, then press **Refresh** (or `R`).

## Collections

Each folder inside `icons/` is a collection. Nested folders and filename keywords feed the category filters. Icon files placed directly in `icons/` appear under **Unsorted**.

```
icons/
  Marketing/
    arrows/
    social/
  Dashboard/
    navigation/
```

- Create or delete collections from the sidebar. Deleting a collection moves its icons to the main library; it does not delete them.
- **Drag icons onto a collection** in the sidebar to move them.
- Click the **Collections** heading to collapse or expand the whole list. The **Expand all / Collapse all** button above it opens or closes every collection that has subfolders. Both choices are remembered.
- Click a collection's name to see its icons including those in its subfolders. Tick the small **checkbox** on a collection to combine several collections in one view: this shows only the icons directly inside each ticked collection, so tick a subfolder's checkbox as well to include its icons.
- Use the **category and format filters** above the grid to narrow things down.
- Sidebar views: **All icons**, **Favorites**, **Shared** and **Bin** (the bin is hidden from read-only accounts).

## Find and browse

- Press `/` to search, and use the **×** button to clear.
- Switch between **grid** (`G`) and **list** (`L`) view.
- Click an icon to see details in the right-hand panel. Open the preview window for a larger view; it zooms up to 1000%, with preset buttons for 150, 200, 250, 500, 750 and 1000%. When the icon is larger than the window, drag it with the mouse to move it; double-click recentres it.
- Press `F` in the preview to favorite it.
- See **Keyboard shortcuts** below for the full list.

## Work with icons

**Download, rename, favorite, copy SVG, delete** from the right-hand panel or the ••• window. Deleting moves the icon to the **Bin**, where you can restore it (see **Bin** below).

In the ••• window you can also edit the SVG source. **Trim outer whitespace** removes blank space around the markup, and **Crop to artwork** shrinks the viewBox to the visible artwork (tick **Keep square** to keep a square canvas). Press **Save changes** to keep either edit.

Colour changes are covered in **Change icon colour** below.

### Android XML icons

Android vector drawables (`.xml` files with a `<vector>` root, such as `ic_launcher_foreground.xml`) can be uploaded, browsed, previewed, downloaded, renamed, favourited and shared like any other icon.

- Previews are drawn on the server, including gradients, group transforms, clip paths, strokes and even-odd fills. Colour or theme references (`@color/…`, `?attr/…`) are shown in black, and sweep gradients use their middle colour.
- The original file is always kept and downloaded unchanged. Files that are not vector drawables are refused on upload.
- Select an XML icon and press **Convert to SVG** in the right-hand panel to add a real SVG copy next to it. The XML is kept, and if the name is taken, "-2" is added instead of overwriting. Read-only accounts do not see this button.

## Change icon colour

Colour changes work on **SVG** icons only. The colour controls are hidden for other formats.

**Read-only accounts** can use **Custom** (colour wheel, RGB, CMYK and HEX), **Black** and **White** too, but only as a preview. The label reads "Preview a colour (not saved).", **Save changes** is not shown, and the server never receives the change, so the icon file stays as it is. **Copy SVG** copies the recoloured source; **Download** still gives the original file. Closing the window or opening another icon discards the preview.

### Show an icon in another colour (does not change the file)

In the right-hand panel, the buttons above the preview change only how the icon is *shown*:

- **✦ Smart:** single-colour icons show white on the dark theme and black on the light theme; coloured icons stay as they are.
- **Original**, **Force white**, **Force black:** show the icon as it is, or all white, or all black.

### Recolour the SVG file

Open the ••• window. Under the large preview, **Custom**, **Black** and **White** rewrite the colours in the SVG source. The preview and the source update straight away (the preview ignores the main window's Force white / Force black setting), and nothing is stored until you press **Save changes**.

- **Black** and **White** apply `#000000` or `#ffffff` at once and close the colour panel.
- **Custom** opens the colour panel to the left of the preview (the window widens). Click **Custom** again to close it. The swatch on the button shows the current colour.
- **Reset** (next to "Edit the icon colour.", shown after the first change) restores the source as it was when the window opened.

### The custom colour panel

| Control | What it does |
|---|---|
| **Colour wheel** | Click or drag to pick hue (angle) and saturation (distance from the centre). |
| **Brightness** slider | 0–100%. The wheel darkens as you lower it. |
| **RGB** (R, G, B) | Red, green and blue, each 0–255. |
| **CMYK %** (C, M, Y, K) | Cyan, magenta, yellow and black, each 0–100%. A simple screen conversion, not an ICC print profile, so treat it as an approximation for print work. |
| **HEX** | A colour such as `#3378ff`. The `#` is optional and short forms like `#37f` work. Nothing changes until the value is a valid colour. |

All of these show the same colour. Change one and the others update. Values outside the range are clamped (for example 300 in a red box becomes 255).

### What gets recoloured

- Fills, strokes, gradient stops and other colours set as attributes, in `style` attributes or in `<style>` blocks all become the one chosen colour, so gradients become flat.
- `none`, `transparent` and similar values are kept, masks and filters are left alone, and an icon with no fill at all gets the colour as its fill.
- If the source is not valid SVG, a message says so and nothing changes.
- The SVG source box grows to fill the window, so **Save changes**, **Trim outer whitespace** and **Crop to artwork** line up with the **Custom / Black / White** buttons.

## Select several icons

1. Click the select button, or Ctrl/Cmd+Click or Shift+Click an icon.
2. Shift+Click picks a range; `Ctrl/Cmd+A` selects everything shown.
3. Use the bar to **move, delete, share or stop sharing** the selection. In **Favorites**, the bar shows **Unfavourite** instead of share and stop sharing. Delete and move ask you to confirm first (deleted icons go to the **Bin**), and long jobs show a progress bar with **Cancel**. With two or more icons selected, the blue **Download** button in the right-hand panel becomes **Download all (N)** (one ZIP) and **Share** becomes **Share bundle (N)** (one public link that downloads them as a ZIP). Icons from different collections that share a file name get " (2)", " (3)" and so on added inside the ZIP.
4. Press `Esc` to leave select mode.

## Bin

Deleting an icon moves it to the bin instead of removing it. Open **Bin** in the sidebar (it shows how many icons are in it).

- Click an icon, or focus it and press `Space` or `Enter`, to tick it. **Select all** / **Select none** ticks or clears every icon.
- **Restore** puts the selected icons back in their original collection, with " (2)" added if the name is taken.
- **Delete forever** removes the selected icons, and **Empty bin** removes everything. Both ask you to confirm and cannot be undone.
- Each icon shows how many days it has left before it is deleted automatically.
- The administrator chooses the period under **Settings → Display → Bin**: delete after 7, 14, 30 (default), 60 or 90 days, keep until the bin is emptied by hand, or **Don’t use the bin** (deleting removes icons at once). Icons already in the bin can still be restored when the bin is switched off. Expired icons are removed automatically, checked hourly and at start-up.
- Read-only accounts cannot see the bin.
- Binned files are kept in a hidden `icons/.icon-shelf-bin` folder. They are not part of the library, share links or full backups. A share link of a deleted icon stops working and is not brought back by a restore.
- Rebuild the container after updating to 1.1.0.

## Keyboard shortcuts

### Global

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

### Multi-select mode

| Input | Action |
|---|---|
| `Ctrl/Cmd + A` | Select all icons currently shown; deselects them if all are already selected (not while typing in a field) |
| `Esc` | Cancel a pending move/delete confirmation; if nothing is pending, exit select mode |
| Click | Add or remove a single icon |
| `Ctrl/Cmd + Click` | Toggle an icon and enter select mode, even from normal mode |
| `Shift + Click` | Select the range from the last clicked icon |

### Dialogs and forms

| Input | Action |
|---|---|
| `Enter` | Confirm rename and prompt dialogs |
| `Enter` | Submit the 2FA setup code |
| `Esc` | Cancel confirm and prompt dialogs (backdrop click does the same) |
| `Ctrl/Cmd + V` | Paste SVG markup in the "Paste SVG" dialog (native browser paste) |

### Bin window

| Input | Action |
|---|---|
| `Tab` / `Shift + Tab` | Move between the icons and buttons |
| `Space` or `Enter` | Tick or untick the focused icon |
| Click | Tick or untick an icon |
| `Esc` | Close the Bin window (or cancel a confirmation) |

`Ctrl/Cmd + A` does not work here; use the **Select all** button.

### Mouse and drag

- Drag files anywhere on the page to upload them.
- Drag icons onto a collection in the sidebar to move them.
- Mouse wheel over the preview window zooms in and out. When the icon is larger than the window, drag it with the mouse to move it; double-click recentres it.

## Public share links

In the right-hand panel, **Share** creates a public link (and opens the device share sheet where supported) and **Copy link** copies it. In the ••• window, **Share** does the same and shows the link with a blue **Copy link** button and **Stop sharing**. Links look like `https://your-host/s/<token>/icon.svg`.

- Anyone with the link can view that one icon without signing in. Nothing else is exposed.
- Tokens are random and unguessable. **Stop sharing**, or **Manage shared**, revokes them.
- Links follow an icon when it is renamed or moved. When it is deleted, the link stops working, and restoring the icon from the bin does not bring it back.
- For a shared icon, the switch in the top right corner of the right-hand preview swaps the icon for a **QR code** of its link and back. The choice is remembered per browser. The QR code is made on the server, so rebuild the container after updating to 0.9.0 (it needs the `qrcode` package).
- A **ZIP bundle** (**Share bundle (N)** in the right-hand panel) takes the full width of the panel, hides **Copy link**, creates one public link and copies it. Choosing the same set of icons again reuses the existing link.
- Bundles are listed first in **Shared** and in **Manage shared**, with a bundle icon and the number of icons. Open one to see a QR code of the link, copy the link (shown in full, wrapped over several lines), download the ZIP or stop sharing. The window loads every icon in the bundle: it shows four rows and scrolls for the rest, with **+N more** under the grid. Thumbnails follow the theme, and **Force white** / **Force black** from the right-hand panel.
- **Rename** (in the bundle window) gives a bundle your own name, which is also used as the ZIP's file name. Leave it empty to restore the default name.
- The ZIP is built when the link is opened, so it follows renamed and moved icons and drops deleted ones. A bundle with no icons left is removed.
- Bundles are stored in `icons/.icon-shelf-bundles.json`.
- Single-icon links are stored in `icons/.icon-shelf-shares.json`.
- For links to work outside your network, Icon Shelf itself must be reachable (reverse proxy / HTTPS).
- Share links are unaffected by the password and 2FA.

## Two-factor authentication

Go to **Settings → Two-factor authentication → Set up 2FA**, scan the QR code with a TOTP app, and enter the 6-digit code. Save the 8 recovery codes you are shown.

- Sign-in then needs the password and a 6-digit (or recovery) code.
- Disable it in Settings with your password and a current or recovery code.
- Stored in `icons/.icon-shelf-2fa.json`.
- **Locked out?** Stop the container, delete that file, and start again. Password-only sign-in returns.
- **Trust this device for 48 hours** (sign-in checkbox) skips the 2FA code on that browser; the password is still required. Cleared whenever 2FA is turned on or off.

## No login on the local network (optional)

**Settings → Access → No login on local network** (off by default). Devices on private addresses (`10.x`, `172.16–31.x`, `192.168.x`, `127.x`, IPv6 equivalents) skip sign-in. Everyone else still needs the password and 2FA.

- Requests with proxy headers (`X-Forwarded-For`, `X-Real-IP`, `Forwarded`, `CF-Connecting-IP`, …) are never treated as local.
- Do not enable it if you port-forward to the internet and Docker hides visitors' real IPs.
- Stored in `icons/.icon-shelf-settings.json`; delete it to turn the setting off.
- `ICON_SHELF_PASSWORD` is still required to start the container.

## Backup and restore

**Settings → Backup** offers two kinds of backup. Passwords and two-factor secrets are never included in either.

- **Download full backup (.zip):** every icon file in its collection folder, empty collections, and your display settings, no-login-on-local-network setting, share links and ZIP bundles. Icons in the bin are not included.
- **Download settings backup (.json):** a small file with only the settings, share links and ZIP bundles.
- **Restore from backup…:** accepts either file. For a ZIP, icons are added and same-named icons are replaced (nothing is deleted); settings, share links and bundles are replaced by the backup's. Restoring a ZIP is limited to about 2 GB.

## Display settings

**Settings → Display** has these options. Choices are stored in the browser and included in backups.

- **Language:** choose a language for the whole interface, including this guide and the shortcuts window, or leave it on **Automatic (browser)** to follow your browser. English and Polish are included, and anything not yet translated falls back to English. More languages can be added as a folder in `public/locales/` (see `public/locales/TRANSLATING.md`). The choice is remembered in a cookie.
- **Grid icon size:** how large the cards appear in grid view. Options: **Compact**, **Default**.
- **Icon size:** make the icon itself larger inside its tile (the area that turns blue when selected). Options: **Default**, **Large**, **Extra large**.
- **Two columns in list view:** show list view in two columns on wider screens.
- **Native JPEG XL:** show JPEG XL images directly in the browser instead of converting them on the server.
- **Bin (administrator only):** how long deleted icons stay in the bin: 7, 14, 30 (default), 60 or 90 days, until you empty it, or never (**Don’t use the bin**). See **Bin** above.

## Information and support

**Settings → Information** has a **Shortcuts** button (keyboard shortcuts) and a **User Guide** button, which open inside Icon Shelf. **Settings → Support** has a yellow **Buy me a coffee** button that opens https://buymeacoffee.com/billyj in a new tab.

## Performance settings

- `ICON_SHELF_RESCAN_SECONDS` (default `300`, minimum `30`, `0` = off): how often the whole library is re-read as a safety net for changes made outside Icon Shelf. Icon Shelf's own uploads, moves, renames and deletes update instantly regardless. Lower it if you edit the icons folder by hand on a mount that doesn't report changes.

## Faster loading with HTTP/2 (optional)

A page of icons loads many small images. Over plain HTTP the browser fetches about 6 at a time; over HTTPS with HTTP/2 it fetches them in parallel.

- Use your existing reverse proxy (Caddy, Nginx Proxy Manager, Traefik) with HTTP/2 enabled, **or** use the bundled Caddy front end: `docker compose -f docker-compose.yml -f docker-compose.https.yml up -d --build`, then open `https://<your-host>:3322`.
- The bundled proxy uses its own certificate, so the browser shows a warning until you trust Caddy's local CA (or you use a proxy with a real certificate).
- Any proxy adds `X-Forwarded-*` headers, so **No login on local network** will not apply to requests that come through it.
- The bundled files are untested on ZimaOS; the ZimaOS app definition (`IconShelf.yml`) is unchanged.

## Tips

- AI files need to be PDF-compatible, and PSD files need "Maximize Compatibility" for previews to render.

## User accounts and read-only access

The administrator can give other people their own sign-in under **Settings → Users**.

1. Type your administrator password at the top of the Users section. It is asked for on every change.
2. Under **New account**, enter a username and a password of at least 12 characters.
3. Leave **Read only (view icons only)** ticked to let that person look at icons without changing anything, or untick it for a standard account that can also add, edit, move, delete and share icons.
4. For a read-only account, optionally tick **Only let this account see selected collections** and choose which collections it can open (subfolders are included).
5. Press **Create account**.

A read-only account limited to chosen collections only sees the icons in them; everything else is hidden and cannot be opened or downloaded. Use **Collections…** next to the account to change this.

Read-only accounts can browse, search, preview, copy SVG and download icons, and can try colours on an SVG icon with **Custom**, **Black** and **White** as a preview that is never saved. They cannot upload, edit, rename, move, delete or share, and they do not see the Manage shared view, the Bin or any public links. Standard accounts can use the bin, but cannot open users, two-factor sign-in, access settings or backups. Use **Make read only / Allow editing**, **New password** or **Delete** next to an account to change it. Two-factor sign-in applies to the administrator account only.
