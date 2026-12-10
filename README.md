# Icon Shelf
A docker icon library manager for SVG, PNG, JPEG, WebP, JPEG XL, ICO, EPS, AI, PSD and Android XML (vector drawable) files. Icons stay as plain files in the mounted `./icons` folder; no database is needed.
![Icon Shelf 1.1.0](https://raw.githubusercontent.com/billyj80/icon-shelf/main/1.1.0.png)
![Icon Shelf 1.1.0](https://raw.githubusercontent.com/billyj80/icon-shelf/main/1.1.0_pl.png)
![Icon Shelf 1.0.0](https://raw.githubusercontent.com/billyj80/icon-shelf/main/1.0.0_ce.png)
![Icon Shelf 1.0.0](https://raw.githubusercontent.com/billyj80/icon-shelf/main/1.0.0_ua.png)
![Icon Shelf 0.9.0](https://raw.githubusercontent.com/billyj80/icon-shelf/main/0.9.0.png)
![Icon Shelf 0.7.0](https://raw.githubusercontent.com/billyj80/icon-shelf/main/0.7.0.png)

# What's new in 1.2.0

## Library and Bin
- **Drag icons to Bin:** Drag an icon onto **Bin** in the sidebar to delete it. If the icon belongs to the current multi-selection, the entire selection is moved after confirmation.
- **Bin drop target styling:** Bin uses a red dashed drop outline, matching the Collections drop-target style.
- **Bin selection:** Every item in Bin has a selection circle in its top-left corner. **Shift+Click** selects or deselects a range. Action buttons show the number of selected icons, for example **Restore (3)** and **Delete forever (3)**.
- **Bin card design:** Cards in the Bin window match the main icon grid in style, width and preview area, in both themes. They are slightly taller to show the collection and the number of days remaining.
- **Bin display settings:** **Grid icon size** and **Icon size** under **Settings → Display** now also apply to Bin.
- **Four cards per row:** The Bin window widens to fit four cards per row. On screens 700 px wide or less, it uses the same number of columns as the main screen.

## Copying icons
- **Copy graphic:** The right-hand panel has a large button for copying artwork to the clipboard. The **Vector (SVG)** / **Bitmap (PNG)** toggle selects the format:
  - **Vector** copies SVG markup as text, which can be pasted into Illustrator as editable vector artwork.
  - **Bitmap** copies a transparent PNG. For SVG icons, it is rendered at up to 2048 px on its longest side. Non-SVG icons always use Bitmap.
  - Copy graphic also works over plain HTTP, for example through a LAN address. Vector copies as SVG text; Bitmap copies as an embedded image. Clipboard image support depends on the browser and secure-context support; the HTTP clipboard option may help when using plain HTTP.
  - Dragging the button to another app is not supported.
  - InDesign does not accept pasted SVG text. Download the SVG and use **File → Place** to insert vector artwork.
  - The colour override (**Smart**, **Force white**, **Force black**) affects the preview only. The copied graphic always uses the original artwork.
  - Your Vector / Bitmap choice is remembered and included in the settings backup.
- **SVG copy and Base64 tools:** The ••• icon window includes **Copy SVG**, **Copy Base64**, **Copy Data URI** and **Export Base64**. These use the current SVG source, including unsaved colour changes and source edits. You no longer need to save first to copy or export; use **Save changes** only when you want edits permanently written to the icon file. Export Base64 creates a `.base64.txt` file.

## Importing icons
- **Import icons:** The right-hand panel's **Import Icon** button opens a single window for importing SVG markup, SVG Base64, supported raster-image Base64 and complete image data URIs such as `data:image/...;base64,...`. The format is detected automatically. Use the window's **Paste SVG** button to read clipboard text into the input field; it supports SVG and supported Base64/data-URI text. Review or edit the content before pressing **Import Icon**. Supported image formats are SVG, PNG, JPEG, WebP, ICO and JPEG XL. A filename is requested before an image is added.

## Editing icons
- **SVG transform controls:** The ••• window includes icon-only controls for **Rotate 90° clockwise**, **Flip horizontal** and **Flip vertical**. They update the SVG source and preview immediately. Press **Save changes** to keep the transformation. These controls are available for SVG icons. Rotation adjusts the viewBox dimensions to avoid cropping non-square artwork.
- **Edit-window action layout:** **Share**, **Download**, **Rename** and **Delete** are grouped in one four-button row, below the SVG copy/Base64 and transform controls. Delete stays on the same row rather than wrapping onto a third line.
- **SVG source editing layout:** The source-editing hint and **Keep square** checkbox share one line. **Save changes**, **Trim outer whitespace** and **Crop to artwork** are on a separate row, with enough spacing to keep labels visible and prevent overlap. These buttons have the same 38 px height as **Custom**, **Black** and **White**.
- **Transform controls in the preview:** **Rotate 90° clockwise**, **Flip horizontal** and **Flip vertical** are centred inside the darker preview field, above the icon. They are not shown in the enlarged Preview window toolbar.

## Right-hand panel and appearance
- **Compact right-hand panel:** The **Copy graphic** button is slimmer, the gaps between panel buttons are tighter, and the preview window has a fixed height so the whole icon remains visible.
- **Open preview button:** The open-preview control is now a small expand icon in the bottom-right corner of the preview window. The QR / icon switch remains in the top-right corner. This removes the separate row previously used by the preview button.
- **Matching button heights:** **Original**, **Force white** and **Force black** are the same height as the **Vector (SVG)** / **Bitmap (PNG)** buttons. **✦ Smart** is the same height as **Rename** and **Paste SVG**. A small gap separates the colour buttons from the preview window.
- **Rename replaces Copy SVG:** The button next to **Paste SVG** is now **Rename** for every icon. **Copy SVG** was a duplicate of **Copy graphic → Vector (SVG)** and remains available in the ••• icon window. Read-only accounts do not see this row.
- **Clearer blue outline:** Hovered, open and selected cards on the main screen, as well as hovered and selected cards in Bin, have a 2 px blue outline. Touch screens do not show a hover outline.

## Settings and documentation
- **Updated User guide:** The User guide has been updated to reflect the latest features and interface changes.
- **Shortcuts in Settings:** The keyboard shortcuts reference is now accessible from **Settings**.
- **Settings information links:** **Settings → Information** includes six icon-resource websites, arranged in two rows with equal-height buttons.
- **Search field fix:** The Search field stays empty after sign-in and after a page refresh. Browser autofill is discouraged so the logged-in username is not inserted into Search.

What's new in 1.1.0
- **Language support:** the whole interface, including the user guide and shortcuts pages, can be shown in another language. Choose one under **Settings → Display → Language**, or leave it on **Automatic** to follow the browser. Polish is included, and anything not yet translated falls back to English. Each language is a folder in `public/locales/`, so more can be added (see `public/locales/TRANSLATING.md`).
- **Bin with auto-delete:** deleting an icon now moves it to a bin instead of removing it. Open **Bin** in the sidebar (it shows how many icons are in it) to select icons and **Restore** them, **Delete forever**, or **Empty bin**. Each icon shows how many days it has left. Restored icons go back to their original collection, with " (2)" added if the name is taken. The administrator chooses what happens under **Settings → Bin**: delete after 7, 14, 30 (default), 60 or 90 days, keep until the bin is emptied by hand, or turn the bin off so deleting removes icons at once. Expired icons are removed automatically (checked hourly and at start-up). Read-only accounts cannot see the bin. Binned files are kept in a hidden `icons/.icon-shelf-bin` folder and are not part of the library, share links or full backups. Rebuild the container after updating.
- **Android XML icons:** upload, browse, preview, download, rename, favourite and share Android vector drawables (`.xml` files with a `<vector>` root, such as `ic_launcher_foreground.xml`). Previews are drawn on the server, including gradients, group transforms, clip paths, strokes and even-odd fills, and the original file is always kept and downloaded unchanged. Files that are not vector drawables are refused on upload.
- **Convert to SVG:** select an XML icon and press **Convert to SVG** in the right-hand panel to add a real SVG copy next to it. The XML is kept, and an existing name gets "-2" added instead of being overwritten.
- **Collapsible Collections:** click the **Collections** heading in the sidebar to collapse or expand the whole list. Your choice is remembered, and it is included in the settings backup.
- **Expand all / Collapse all:** a button above **Collections** opens or closes every collection that has subfolders in one click.
- **Ticking a collection shows only its own icons:** ticking a collection's checkbox now shows only the icons directly inside that collection. Tick a subfolder's checkbox to include its icons too. Clicking the collection's name still shows its subfolders as before.
- **UI changes:** added a share icon to the Share buttons, and updated the app icon in the light theme, other tweaks.

What's new in 1.0.0
- **Edit icon colour:** in the ••• window, **Custom**, **Black** and **White** under the large preview recolour an SVG icon. **Custom** opens a colour panel with a **colour wheel**, a brightness slider and **RGB** (0–255), **CMYK** (0–100%) and **HEX** boxes that stay in step with each other. The preview and the SVG source change straight away, **Save changes** keeps the result and **Reset** undoes it before saving. Every colour in the icon becomes the one chosen colour, so gradients become flat. See **Change icon colour** in the guide below.
- **Colour preview for read-only accounts:** read-only accounts now get **Custom** (colour wheel, **RGB**, **CMYK**, **HEX**), **Black** and **White** in the icon window. Everything is preview only: nothing can be saved, and the icon file is not changed.
- **Smart colour button:** above **Original**, **Force white** and **Force black** in the right-hand panel, **✦ Smart** shows single-colour icons white on the dark theme and black on the light theme, and leaves coloured icons as they are. Like the other three it only changes how the icon is shown, not the file.
- **Icon window layout:** the SVG source box now grows to fill the empty space, so **Save changes**, **Trim outer whitespace** and **Crop to artwork** sit level with **Custom**, **Black** and **White**. The box can no longer be resized by dragging its corner.
- **User accounts:** the administrator (the `ICON_SHELF_USERNAME` / `ICON_SHELF_PASSWORD` account) can now create more accounts in **Settings → Users**. Each account has its own username and password and signs in on the normal sign-in screen.
- **Read only option:** tick **Read only (view icons only)** when creating an account (it is on by default). A read-only account can browse, search, preview, copy SVG and download icons (including as a ZIP) and use favourites and recently viewed in its own browser. It cannot add, edit, rename, move, delete or share anything, cannot see public share links, and has no access to settings other than display options and sign out. The page hides those controls, and the server also refuses the requests, so a read-only account cannot get around it.
- **Limit a read-only account to certain collections:** when creating a read-only account, tick **Only let this account see selected collections** and choose them (ticking a collection includes its subfolders). The account then only sees, opens and downloads icons in those collections; everything else is hidden. Change it later with **Collections…** next to the account. Renaming a collection keeps the access; deleting it removes it, and an account whose collections are all gone sees nothing (never everything).
- **Standard accounts:** an account without the Read only tick can manage icons and collections (add, edit, move, delete, share) but not users, two-factor sign-in, **No login on local network** or backups. Those stay administrator-only.
- **Managing accounts:** use **Make read only / Allow editing**, **New password** and **Delete**. Changes take effect immediately: deleting an account or changing its password signs it out, and switching an account to read only applies on its next click. Every change asks for the administrator password again.
- **Passwords:** at least 12 characters, stored only as salted scrypt hashes in `icons/.icon-shelf-users.json` (up to 50 accounts). Accounts are not included in backups, and share links, 2FA and "No login on local network" behave as before. Two-factor sign-in applies to the administrator account only.
- **Locked out of the administrator?** The administrator password still comes from `ICON_SHELF_PASSWORD`. To remove all extra accounts, stop the container and delete `icons/.icon-shelf-users.json`.

What's new in 0.9.0
- **Download all (zip):** with two or more icons selected, the blue **Download** button in the right-hand panel becomes **Download all (N)** and saves the icons as one ZIP. Icons from different collections that share a file name get " (2)", " (3)" added inside the ZIP.
- **Share bundle:** with two or more icons selected, **Share** in the right-hand panel becomes **Share bundle (N)** and takes the full width, and **Copy link** is hidden. It creates one public link that downloads the icons as a ZIP, and copies it. Choosing the same set again reuses the link.
- **ZIP bundles in Shared:** a bundle appears first in **Shared** and in **Manage shared**, with a bundle icon and the number of icons. Open it to see a QR code of the link, copy the link, download the ZIP or stop sharing. Use **Rename** (in the bundle window) to give a bundle your own name; the name is also used as the ZIP's file name, and leaving it empty restores the default. The ZIP is built when the link is opened, so it follows renamed and moved icons and drops deleted ones; a bundle with no icons left is removed.
- **QR code for shared icons:** when the selected icon is shared, a small switch in the top right corner of the right-hand preview swaps the icon for a QR code of its public link (and back). The choice is remembered per browser. The QR code is made on the server (`/api/qr`) with the `qrcode` package, so rebuild the container after updating.
- **Backups:** bundles are stored in `icons/.icon-shelf-bundles.json` and included in settings and full backups. Rebuild the container after updating.
- **Bundle window: correct icon colours:** the thumbnails in a ZIP bundle window were drawn as plain white squares, because the white/black colour filter was also applied to the tile behind each icon. The tile background now sits on its own layer, matches the current theme (dark or light), and only the icon is recoloured. Single-colour icons show white on the dark theme and black on the light theme; coloured icons keep their colours. If **Force white** or **Force black** is chosen in the right-hand panel, the bundle window follows it. The colours update when you switch theme.
- **Bundle window: scroll through every icon:** the window now loads all icons in the bundle, not just the first 28. It shows four rows and scrolls for the rest, and still shows **+N more** under the grid. When the grid scrolls, the tiles get slightly smaller so there is a margin between the icons and the scroll bar. Bundles of 28 icons or fewer have no scroll bar.
- **Bundle window: full link:** the public ZIP link wraps onto several lines instead of being cut off with "…". Click it to select all of it, or use **Copy link**.
- **Preview icon:** Open the icon preview. Zoom with the buttons, the presets (up to 1000%) or the mouse wheel. When the icon is larger than the window, drag it with the mouse to move it; double-click recentres it. **Close** returns to the bundle window.

What's new in 0.8.0
- **Crop to artwork:** in the icon detail window, **Crop to artwork** trims the empty padding around an icon by rewriting the root `<svg>` viewBox to fit the visible artwork. **Keep square** (on by default) pads the crop to a centred square. If the tag has plain numeric `width` and `height`, they shrink by the same ratio. The change goes into the source box only, so click **Save changes** to keep it. It is accurate to about 0.1% of the icon's size, and icons that rely on external images or web fonts may not measure correctly.
- **Unfavourite in Favorites:** in the Favorites view the select bar shows one **Unfavourite** button in place of Share and Stop sharing. It removes the selected icons from Favorites straight away without deleting them.
- **Zoom up to 1000%:** the preview window now zooms to 1000% (was 500%) with the − and ＋ buttons and the mouse wheel, and has preset buttons for 150%, 200%, 250%, 500%, 750% and 1000%. The preset matching the current zoom is highlighted.
- **Settings → Information:** new **Shortcuts** and **User Guide** buttons open the keyboard shortcuts and the user guide inside Icon Shelf. The user guide now follows `icon-shelf-how-to-use.md`.
- **Settings → Support:** a yellow **Buy me a coffee** button opens https://buymeacoffee.com/billyj in a new tab.
- **Settings order:** Display, Clipboard, Two-factor authentication, Access, Backup, Information, Support.
- **Move confirmation:** moving icons now asks "Move N icons?" and names the destination. A new collection is only created after you confirm.
- **Delete confirmation:** **Delete** in the select bar opens the confirmation straight away. The **Execute** button has been removed, and **Exit** now only leaves select mode.
- **Buttons that stand out:** standard buttons (Copy link, Open, Close and so on) now have a lighter fill and a clearer border in both dark and light mode, including the Compact / Default and Default / Large / Extra large options in Settings → Display. The colours are the `--btn-bg`, `--btn-bg-hover` and `--btn-line` variables.
- **Red Delete and Stop sharing:** every **Delete** button has a red background, white text and a bin icon, and **Stop sharing** in the select bar is red with white text.
- **Select bar:** the bar uses the main window's background colour so its buttons stand out.
- **Icon detail preview:** the preview fills the whole left column, so small icons are no longer tiny. On narrow screens it gets a fixed-height box of up to about 260 px.
- **Layout fixes:** the Paste SVG window shrinks to fit its content with no gap at the bottom, and the icon detail row (Save changes, Trim outer whitespace, Crop to artwork, Keep square) stays on one line, wrapping only under 700 px.

What's new in 0.7.0
- **Full backup (.zip):** **Settings → Backup → Download full backup (.zip)** saves every icon file (all formats, in their collection folders), empty collections, your display settings and your share links in one ZIP. The file is built on the server without extra packages, so no rebuild beyond the usual update is needed.
- **Full backup progress:** **Download full backup (.zip)** shows a progress bar with the number of icons added so far, and a **Cancel** button. This needs the updated server, so rebuild the container after updating.
- **Restore from a ZIP:** **Restore from backup…** now accepts the full ZIP as well as the small settings `.json`. Icons in the ZIP are added; icons with the same name are replaced; nothing is deleted. Settings and share links are replaced by the backup's. The old JSON backup is now labelled **Download settings backup (.json)**.
- **Restore progress:** **Restore from backup…** with a full ZIP shows a progress bar: first the upload (MB sent, with a **Cancel** button), then the icons restored so far. Like the backup progress, this needs the updated server, so rebuild the container after updating.
- **Adobe AI and PSD:** upload, browse, preview, download, rename, favorite and share Illustrator (`.ai`) and Photoshop (`.psd`) files. AI files must be PDF-compatible (Illustrator's default "Create PDF Compatible File" option, or legacy PostScript-based AI); they are rendered to PNG on the server with Ghostscript. PSD files are rendered from their flattened composite (Photoshop's "Maximize Compatibility" option) with ImageMagick. The Docker image now installs `imagemagick`, so **rebuild the image** after updating. Downloads and share links serve the original file.
- **Android XML icons:** upload, browse, preview, download, rename, favorite and share Android vector drawables (`.xml` with a `<vector>` root, e.g. `ic_launcher_foreground.xml`). Previews are converted to SVG on the server, including gradients (`aapt:attr`), group transforms, clip paths, strokes and even-odd fills. The original file is always kept and downloaded unchanged. Select an XML icon and press **Convert to SVG** to add a real SVG copy next to it (the XML is kept; an existing name gets a `-2` suffix). Colour or theme references (`@color/…`, `?attr/…`) are shown in black, and sweep gradients use their middle colour. No extra tools are needed.
- **Bin with auto-delete:** deleting an icon now moves it to a bin (the **Bin** entry in the sidebar) instead of removing it. Open the bin to restore icons (to their original collection, with a `(2)` suffix if the name is taken), delete them for good, or empty the bin. Deleted icons are removed automatically after a set time: the administrator picks 7, 14, 30 (default), 60 or 90 days, keep until emptied, or no bin at all (delete at once) under Settings → Bin. Binned files live in a hidden `.icon-shelf-bin` folder inside the icons folder and are not part of the library, share links or the full backup. Share links of a deleted icon stop working and are not brought back by a restore.
- **Faster Adobe previews:** rendered AI, PSD, EPS and JPEG XL previews are cached on disk (keyed by file name, size and modified time, so edits refresh automatically). The grid uses small 320 px thumbnails and the inspector and preview window use a 1024 px image; the browser also caches both. Identical requests share one render, and at most 3 renders run at once.
- **Accurate colour:** CMYK PSD files are converted to sRGB through an ICC profile (Ghostscript's bundled CMYK profile by default) instead of a naive conversion, and RGB PSDs with an embedded profile such as Adobe RGB are converted to sRGB. AI files are colour-managed by Ghostscript. If no profile is found it falls back to a basic conversion.
- **More file details:** the inspector now shows **Dimensions** for AI files (artboard size) and, for PSD files, **Color mode**, **Bit depth**, **Resolution** (ppi) and **Layers**. The Docker image now also installs `poppler-utils`, so **rebuild the image**.
- **Native JPEG XL support:** a new switch in **Settings → Display** shows JPEG XL images directly in the browser (for example recent Chrome) instead of converting them on the server. The switch reports whether the browser can decode JPEG XL, and any image that fails to decode falls back to the server preview automatically. The setting is per browser and is included in backups.
- **Refresh now rescans the folder:** the **Refresh** button (or the **R** key) forces an immediate re-scan of the icons folder, so icons deleted, added or changed outside Icon Shelf show up straight away instead of waiting for the file watcher or the 5-minute background re-scan. A toast reports what changed (for example "Library refreshed: 2 removed, 1 modified") or "Library is up to date", and the button spins while it works. If the selected icon was deleted externally, the selection resets. This needs the updated server, so rebuild the container after updating.
- **Shared view:** **Library → Shared** (under Favorites) lists every icon that currently has a public link, and updates as you share or stop sharing.
- **Share several icons at once:** the Select bar has new **Share** and **Stop sharing** buttons. **Share** creates public links for every selected icon (icons that are already shared keep their link) and copies all the links to the clipboard, one per line. **Stop sharing** disables the links of the selected icons that are shared and shows how many that is. Both show a progress bar with a Cancel button.
- **Library counts:** **Favorites** and **Shared** in the sidebar now show how many icons they hold, like **All icons** already did. The counts update as you favourite or share icons, and the badge is hidden when the number is zero.
- **Drag stack:** dragging several selected icons now shows a stack of 2-3 tiles with a count badge, so it's clear more than one icon is being moved.
- **Search clear:** an **×** button appears at the right of the search field while it contains text; one click clears it.
- **New toolbar icons:** the select, grid, list, refresh and rename icons in the toolbar have been replaced with new artwork.
- **In-app dialogs:** every confirmation, name prompt and notice (delete, rename, new collection or subfolder, stop sharing, restore backup, skipped-icon warnings and so on) now opens as a dialog inside Icon Shelf instead of the browser's pop-up. Esc or a click outside cancels, and Enter confirms a name.
- **Progress bars:** moving and deleting several icons now shows a progress bar with a count and percentage, and a **Cancel** button that stops after the current batch. Deleting a collection and renaming files from SVG titles show a busy bar while they work.

## **Docker Compose for ZimaOS**

```
services:
  icon-shelf:
    container_name: icon-shelf-web
    environment:
      - PORT=3000
      - ICON_DIR=/icons
      - ICON_SHELF_USERNAME=admin
      - ICON_SHELF_PASSWORD=your_password_12_characters
    image: ghcr.io/billyj80/icon-shelf:latest
    network_mode: bridge
    ports:
      - 3322:3000
    restart: unless-stopped
    volumes:
      - /DATA/AppData/icon-shelf/icons:/icons
x-casaos:
  hostname: ""
  icon: https://raw.githubusercontent.com/billyj80/icon-shelf/deca02416cbe801e7c4b6883c92462cb09c55219/icons/IconShelf.svg
  index: /
  main: icon-shelf
  port_map: "3322"
  scheme: http
  title:
    custom: Icon Shelf
name: icon-shelf
```

# Quick Guide

Icon Shelf is a self-hosted icon library manager. Your icons stay as plain files in a folder, so there is no database. It supports SVG, PNG, JPEG, WebP, JPEG XL, ICO, EPS, AI, PSD and Android XML.

## Start it

```bash
mkdir -p icons
docker compose up -d --build
```

Open http://localhost:3322. To update, replace the folder, run `docker compose down`, then `docker compose up -d --build`.

## Password protection

Set `ICON_SHELF_PASSWORD` (at least 12 characters) and optionally `ICON_SHELF_USERNAME` (default `admin`) in a `.env` file beside `docker-compose.yml`:

```env
ICON_SHELF_USERNAME=admin
ICON_SHELF_PASSWORD=replace-this-with-a-long-unique-password
```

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
- Click an icon to see details in the right-hand panel. Open the preview window for a larger view; it zooms up to 1000%, with preset buttons for 150, 200, 250, 500, 750 and 1000%.
- Press `F` in the preview to favorite it.
- See **Keyboard shortcuts** below for the full list.

## Work with icons

**Download, rename, favorite, delete** from the right-hand panel or the ••• window. **Copy SVG** is in the ••• window; in the right-hand panel use **Copy graphic** → **Vector (SVG)**.

In the ••• window you can also edit the SVG source. **Trim outer whitespace** removes blank space around the markup, and **Crop to artwork** shrinks the viewBox to the visible artwork (tick **Keep square** to keep a square canvas). The **Rotate 90° clockwise**, **Flip horizontal** and **Flip vertical** icon buttons transform SVG artwork and update the source and preview immediately. Press **Save changes** to keep a transformation or other source edit.

The top action row contains **Copy SVG**, **Copy Base64**, **Copy Data URI** and **Export Base64** (the Base64 actions are for SVG icons). These copy or export the current source, including colour changes that have not yet been saved. The management row keeps **Share**, **Download**, **Rename** and **Delete** together on one line.

To add an icon from text, choose **Import Icon** in the right-hand panel. In the single import window, paste SVG markup, Base64 text or a complete supported image data URI. Use **Paste SVG** to fill the box from the clipboard, then press **Import Icon**. Supported Base64 image formats include SVG, PNG, JPEG, WebP, ICO and JPEG XL.

Colour changes are covered in **Change icon colour** below.

### Copy graphic (clipboard)

The **Copy graphic** button copies artwork to the clipboard. The **Vector (SVG)** / **Bitmap (PNG)** toggle chooses the format.

- **Vector (SVG):** copies SVG markup as text; Illustrator can paste it as editable vector art.
- **Bitmap (PNG):** copies a transparent PNG, rendered at up to 2048 px on its longest side for SVG icons.
- **Other formats:** non-SVG icons always use **Bitmap**.
- **HTTP:** the **HTTP clipboard support** setting enables the supported clipboard workflow over plain HTTP, though some desktop apps may still reject copied images.
- **InDesign:** SVG text cannot be pasted as vector artwork. Drag-and-drop from Icon Shelf and SVG-to-PDF conversion are not supported. Download the SVG and use **File → Place** for vector artwork, or use a PNG for raster artwork.

The colour override (Smart, Force white, Force black) is preview only, so the copied graphic is always the original. Your Vector / Bitmap choice is remembered and included in the settings backup.

## Change icon colour

Colour changes work on **SVG** icons only. The colour controls are hidden for other formats.

**Read-only accounts** can use **Custom** (colour wheel, RGB, CMYK and HEX), **Black** and **White** too, but only as a preview. The label reads "Preview a colour (not saved).", **Save changes** is not shown, and the server never receives the change, so the icon file stays as it is. **Copy SVG** copies the recoloured source; **Download** still gives the original file. Closing the window or opening another icon discards the preview.

### Show an icon in another colour (does not change the file)

In the right-hand panel, the buttons above the preview change only how the icon is *shown*:

- **✦ Smart:** single-colour icons show white on the dark theme and black on the light theme; coloured icons stay as they are.
- **Original**, **Force white**, **Force black:** show the icon as it is, or all white, or all black.

### Recolour the SVG file

Open the ••• window. Under the large preview, **Custom**, **Black** and **White** rewrite the colours in the SVG source. The preview and the source update straight away (the preview ignores the main window's Force white / Force black setting), and nothing is stored until you press **Save changes**. **Copy SVG**, **Copy Base64** and **Copy Data URI** use this current source, so you can copy the recoloured icon without saving it first. **Download** still downloads the original file until the changes are saved.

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
3. Use the bar to **move, delete, share or stop sharing** the selection. In **Favorites**, the bar shows **Unfavourite** instead of share and stop sharing. Delete and move ask you to confirm first, and long jobs show a progress bar with **Cancel**.
4. Press `Esc` to leave select mode.

## Bin

Deleting an icon moves it to the bin instead of removing it. Open **Bin** in the sidebar (it shows how many icons are in it).

- Each icon has a selection circle in its top-left corner, like the main icon list. Click an icon, or focus it and press `Space` or `Enter`, to tick it: the circle fills with the accent colour and a tick, and the card is highlighted. **Shift+Click** ticks or unticks the whole range between the last icon you clicked and this one. **Select all** / **Select none** ticks or clears every icon.
- The buttons show how many icons are selected, for example **Restore (3)** and **Delete forever (3)**. With nothing selected they read plain **Restore** and **Delete forever** and are disabled. **Select all** and **Empty bin** act on everything, so they show no count.
- **Restore** puts the selected icons back in their original collection, with " (2)" added if the name is taken.
- **Delete forever** removes the selected icons, and **Empty bin** removes everything. Both ask you to confirm and cannot be undone.
- Each icon shows how many days it has left before it is deleted automatically. The administrator chooses the period under **Settings → Bin**, or turns the bin off.
- Bin cards follow **Grid icon size** and **Icon size** from **Settings → Display**, and are shown four per row (fewer or narrower on small screens).
- Read-only accounts cannot see the bin.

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
| `Shift + Click` | Tick or untick the range between the last icon you clicked and this one |
| `Shift + Space` or `Shift + Enter` | The same range selection from the keyboard |
| `Esc` | Close the Bin window (or cancel a confirmation) |

`Ctrl/Cmd + A` does not work here; use the **Select all** button.

### Mouse and drag

- Drag files anywhere on the page to upload them.
- Drag icons onto a collection in the sidebar to move them.
- Mouse wheel over the preview window zooms in and out.

## Public share links

In the right-hand panel, **Share** creates a public link (and opens the device share sheet where supported) and **Copy link** copies it. In the ••• window, **Share** does the same and shows the link with a blue **Copy link** button and **Stop sharing**. Links look like `https://your-host/s/<token>/icon.svg`.

- Anyone with the link can view that one icon without signing in. Nothing else is exposed.
- Tokens are random and unguessable. **Stop sharing**, or **Manage shared**, revokes them.
- Links follow an icon when it is renamed or moved, and are removed when it is deleted.
- Stored in `icons/.icon-shelf-shares.json`.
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

- **Download full backup (.zip):** every icon file in its collection folder, empty collections, and your display settings, no-login-on-local-network setting and share links.
- **Download settings backup (.json):** a small file with only the settings and share links.
- **Restore from backup…:** accepts either file. For a ZIP, icons are added and same-named icons are replaced (nothing is deleted); settings and share links are replaced by the backup's. Restoring a ZIP is limited to about 2 GB.

## Display settings

**Settings → Display** has these options. Choices are stored in the browser and included in backups.

- **Grid icon size:** how large the cards appear in grid view. Options: **Compact**, **Default**.
- **Icon size:** make the icon itself larger inside its tile (the area that turns blue when selected). Options: **Default**, **Large**, **Extra large**.
- **Two columns in list view:** show list view in two columns on wider screens.
- **Native JPEG XL:** show JPEG XL images directly in the browser instead of converting them on the server.

## Information and support

**Settings → Information** has **Shortcuts** and **User Guide** buttons, plus six clickable icon-resource websites: Icon Shelf, SVG Repo, Iconscout, The Noun Project, Iconify and Google Fonts Icons. The website links open in a new tab. The buttons are arranged in two rows and have equal height. **Settings → Support** has a yellow **Buy me a coffee** button that opens https://buymeacoffee.com/billyj in a new tab.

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
  
## License
Icon Shelf is released under the MIT License. See [LICENSE](LICENSE). The license file is also included in the Docker image at `/app/LICENSE`.


## Translations

The interface can be translated: each language is a folder in `public/locales/`. See `public/locales/TRANSLATING.md`. Check a translation with `node scripts/i18n-check.mjs <lang>`.
