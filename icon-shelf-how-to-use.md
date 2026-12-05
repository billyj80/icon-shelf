# Icon Shelf — Quick Guide

Icon Shelf is a self-hosted icon library manager. Your icons stay as plain files in a folder, so there is no database. It supports SVG, PNG, JPEG, WebP, JPEG XL, ICO, EPS, AI and PSD.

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
- Use the **category and format filters** above the grid to narrow things down.
- Sidebar views: **All icons**, **Favorites**, **Shared**.

## Find and browse

- Press `/` to search, and use the **×** button to clear.
- Switch between **grid** (`G`) and **list** (`L`) view.
- Click an icon to see details in the right-hand panel. Open the preview window for a larger view; it zooms up to 1000%, with preset buttons for 150, 200, 250, 500, 750 and 1000%. When the icon is larger than the window, drag it with the mouse to move it; double-click recentres it.
- Press `F` in the preview to favorite it.
- See **Keyboard shortcuts** below for the full list.

## Work with icons

**Download, rename, favorite, copy SVG, delete** from the right-hand panel or the ••• window.

In the ••• window you can also edit the SVG source. **Trim outer whitespace** removes blank space around the markup, and **Crop to artwork** shrinks the viewBox to the visible artwork (tick **Keep square** to keep a square canvas). Press **Save changes** to keep either edit.

## Select several icons

1. Click the select button, or Ctrl/Cmd+Click or Shift+Click an icon.
2. Shift+Click picks a range; `Ctrl/Cmd+A` selects everything shown.
3. Use the bar to **move, delete, share or stop sharing** the selection. In **Favorites**, the bar shows **Unfavourite** instead of share and stop sharing. Delete and move ask you to confirm first, and long jobs show a progress bar with **Cancel**. With two or more icons selected, the blue **Download** button in the right-hand panel becomes **Download all (N)** (one ZIP) and **Share** becomes **Share bundle (N)** (one public link that downloads them as a ZIP). Icons from different collections that share a file name get " (2)", " (3)" and so on added inside the ZIP.
4. Press `Esc` to leave select mode.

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

### Mouse and drag

- Drag files anywhere on the page to upload them.
- Drag icons onto a collection in the sidebar to move them.
- Mouse wheel over the preview window zooms in and out. When the icon is larger than the window, drag it with the mouse to move it; double-click recentres it.

## Public share links

In the right-hand panel, **Share** creates a public link (and opens the device share sheet where supported) and **Copy link** copies it. In the ••• window, **Share** does the same and shows the link with a blue **Copy link** button and **Stop sharing**. Links look like `https://your-host/s/<token>/icon.svg`.

- Anyone with the link can view that one icon without signing in. Nothing else is exposed.
- Tokens are random and unguessable. **Stop sharing**, or **Manage shared**, revokes them.
- Links follow an icon when it is renamed or moved, and are removed when it is deleted.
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

- **Download full backup (.zip):** every icon file in its collection folder, empty collections, and your display settings, no-login-on-local-network setting, share links and ZIP bundles.
- **Download settings backup (.json):** a small file with only the settings, share links and ZIP bundles.
- **Restore from backup…:** accepts either file. For a ZIP, icons are added and same-named icons are replaced (nothing is deleted); settings, share links and bundles are replaced by the backup's. Restoring a ZIP is limited to about 2 GB.

## Display settings

**Settings → Display** has these options. Choices are stored in the browser and included in backups.

- **Grid icon size:** how large the cards appear in grid view. Options: **Compact**, **Default**.
- **Icon size:** make the icon itself larger inside its tile (the area that turns blue when selected). Options: **Default**, **Large**, **Extra large**.
- **Two columns in list view:** show list view in two columns on wider screens.
- **Native JPEG XL:** show JPEG XL images directly in the browser instead of converting them on the server.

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