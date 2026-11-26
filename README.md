# Icon Shelf
A Docker-first icon library manager for SVG, PNG, ICO and EPS files. Icons stay as plain files in the mounted `./icons` folder; no database is needed.

What's new in 0.5.0
1. PNG support
PNG files can now be uploaded, browsed, previewed, downloaded, renamed, favorited and shared like SVGs. The details panel shows pixel dimensions. Uploads are checked for a valid PNG signature. Icon colour overrides and source editing remain SVG-only.

What was new in 0.4.0
1. Display
Large cards are now the default in both dark and light themes.
New Display → Compact cards switch (91px preview on desktop, 72px on phones, against 120px for large), remembered between visits.
The selected card in the dark theme gets a light blue tint on the preview area.
The Preview window now follows the Icon colour setting (Original, Force white, Force black).

2. Sidebar and top bar
All icons, Favorites and Recently viewed use new icons at a slightly larger size.
The Switch appearance button is now an icon-only button in the top bar, between + Add icon and Settings.

3. Sharing
The right-hand panel has Share and Copy link buttons above Download.

4. Clipboard
Copy and paste now work over plain HTTP, with a new Settings → Display → HTTP clipboard support switch.

5. Access
New Settings → Access → No login on local network switch, off by default.




## Run
```bash
mkdir -p icons
docker compose up -d --build
```
Open http://localhost:3322. To update, replace the folder, then run `docker compose down` and `docker compose up -d --build`.

## Collections
Each folder inside `icons/` is a collection. Nested folders and filename keywords feed the category filters. SVG, PNG, ICO and EPS files placed directly in `icons/` appear under **Unsorted**.

```
icons/
  Marketing/
    arrows/
    social/
  Dashboard/
    navigation/
```

## Shortcuts
`/` search · `Esc` close preview · `G` grid · `L` list · `R` refresh · `F` favorite the open icon

## Password protection
Set `ICON_SHELF_PASSWORD` (at least 12 characters) and optionally `ICON_SHELF_USERNAME` (default `admin`) in a `.env` file beside `docker-compose.yml`:

```env
ICON_SHELF_USERNAME=admin
ICON_SHELF_PASSWORD=replace-this-with-a-long-unique-password
```

## Public share links
In the right-hand panel, **Share** creates a public link (and opens the device share sheet where supported) and **Copy link** copies it. In the ••• window, **Share** does the same and shows the link with a blue **Copy link** button and **Stop sharing**. Links look like `https://your-host/s/<token>/icon.svg`.

- Anyone with the link can view that one icon without signing in. Nothing else is exposed.
- Tokens are random and unguessable. **Stop sharing**, or **Manage shared**, revokes them.
- Links follow an icon when it is renamed or moved, and are removed when it is deleted.
- Stored in `icons/.icon-shelf-shares.json`.
- For links to work outside your network, Icon Shelf itself must be reachable (reverse proxy / HTTPS).

## Two-factor authentication
Go to **Settings → Two-factor authentication → Set up 2FA**, scan the QR code with a TOTP app, and enter the 6-digit code. Save the 8 recovery codes you are shown.

- Sign-in then needs the password and a 6-digit (or recovery) code.
- Disable it in Settings with your password and a current or recovery code.
- Stored in `icons/.icon-shelf-2fa.json`.
- **Locked out?** Stop the container, delete that file, and start again. Password-only sign-in returns.
- Share links are unaffected by the password and 2FA.
- **Trust this device for 48 hours** (sign-in checkbox) skips the 2FA code on that browser; the password is still required. Cleared whenever 2FA is turned on or off.

## No login on the local network (optional)
**Settings → Access → No login on local network** (off by default). Devices on private addresses (`10.x`, `172.16–31.x`, `192.168.x`, `127.x`, IPv6 equivalents) skip sign-in. Everyone else still needs the password and 2FA.

- Requests with proxy headers (`X-Forwarded-For`, `X-Real-IP`, `Forwarded`, `CF-Connecting-IP`, …) are never treated as local.
- Do not enable it if you port-forward to the internet and Docker hides visitors' real IPs.
- Stored in `icons/.icon-shelf-settings.json`; delete it to turn the setting off.
- `ICON_SHELF_PASSWORD` is still required to start the container.
