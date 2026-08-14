# Final Launcher UI Specification

The visual source of truth is `images/reference/final-launcher-design.png`. Implement the launcher at a fixed design canvas of **1180 × 720 px**; scale responsively only after the fixed canvas matches the reference.

## Non-negotiable structure

- Root grid: `210px 970px` columns and `34px 644px 42px` rows.
- Sidebar: `x=0, y=0, w=210, h=720`; it spans every row.
- Main titlebar: `x=210, y=0, w=970, h=34`.
- Main content: `x=210, y=34, w=970, h=644`.
- Download footer: `x=210, y=678, w=970, h=42`. It belongs to the main column only and must never run beneath the sidebar.
- Use tight outer gutters (about `14px`) and `12px` gaps between cards. Rounded cards use approximately `14px` radii and a subtle `1px` light border.
- **There must be no News item, News route, News page, News card, or News section anywhere in the launcher.** Do not reserve empty space for one.

## Sidebar

- Background: near-black vertical gradient (`#0D1011` to `#111415`) with a right border around `#2A2D2E`.
- Center the brand block near the top. Use `images/logo.png` for the distressed orange/white “Сходка Даунов” logo; preserve transparency and fit without stretching. Place “MINI MINNESOTA” beneath it in small white uppercase text with a green tree accent.
- Navigation order is exactly: **Главная**, **Сервер**, **Настройки**, **Установки**, **Профиль**. The active Home row has an orange icon/text and a translucent brown/orange fill (`#5A2A13` at low opacity) with an orange border.
- Keep the user card and launcher/game version labels pinned above the social-button row at the bottom. Social buttons are Discord, VK, and YouTube.

## Main titlebar

- Transparent/near-black draggable strip over the main column. Window controls sit at the far right; minimize and close each occupy roughly `46 × 34px`.
- Do not put content, navigation, branding, or the footer under the titlebar.

## Hero and server card

- Hero region occupies the top part of main content, approximately `x=210, y=34, w=970, h=386`.
- Use `images/trio.jpeg` as the hero background. Render it edge-to-edge with `object-fit: cover`; crop from the center-right so all three men remain visible, the center figure is dominant, and the sunset/lamppost remain above them. Apply a strong left-to-right black gradient (`rgba(7,8,8,.96)` at the left, fading through `.55`, then near-transparent around 70%) plus a subtle bottom fade into the page.
- Place the welcome label and large distressed logo in the upper-left of the hero, with intro copy and the orange **ИГРАТЬ** button below. Reuse `images/logo.png`; do not recreate the logo as plain text.
- The Play button is a bright orange gradient (approximately `#F47A12` to `#D94E05`), with a white play icon, `10px` radius, and a restrained orange glow. The adjacent settings button is square and dark.
- Overlay the server card in the hero’s upper-right, approximately `220 × 325px`. Use a translucent near-black fill (`rgba(14,16,17,.90)`), `#3B3E40` border, and `14px` radius. It contains ONLINE status, player count, address, server version/ping, online players, and the full-width **ПОДРОБНЕЕ** action.

## Bottom cards

- Beneath the hero, use a two-column row: update card on the left (about `55%`) and screenshot card on the right (about `45%`), with equal height and a `12px` gap.
- Update card: title/meta and bullet list on the left; a warm sunset church/build image on the right. Use the best available project image that matches that subject. Crop with `object-fit: cover`, centered slightly right, keeping the church tower and orange sky visible.
- Screenshot card: use the best available project image matching a Minecraft lake at sunset. Crop with `object-fit: cover`, centered around the reflected sunset, retaining dark trees on both sides. Below it, show player avatar/name, caption, heart count, and carousel dots.
- If multiple candidate assets exist, choose by subject match and resolution; never upscale a smaller candidate when a larger equivalent exists. The final reference remains authoritative for composition.

## Footer download bar

- Use a dark raised panel with the same border/radius language as the cards.
- Left: orange download icon and current file/status. Center: orange progress track, percentage, downloaded/total size, speed, and ETA. Right: pause and cancel controls.
- Keep all footer content vertically centered in the fixed `42px` height and clipped to the main column.

## Color and type direction

- App background: `#080A0B`; panels: `#111415` / `#151819`; borders: `#303436`; primary text: `#F0F0ED`; secondary text: `#A3A5A4`.
- Primary orange: `#F36B0A`; deep orange: `#D94A04`; online green: `#84E13A`; ping lime: `#B6DF3A`; danger/heart red: `#E53935`.
- Use condensed/distressed display lettering only for branded headings; use a clean condensed sans-serif for controls and body copy. Preserve the reference’s compact sizes, uppercase labels, muted metadata, and high-contrast numeric status.

## Acceptance checks

1. A screenshot at `1180 × 720` matches the grid and crop relationships above.
2. Sidebar and main titlebar/footer boundaries are exactly `210px`, `34px`, and `42px`.
3. Hero and logo use `images/trio.jpeg` and `images/logo.png`.
4. Bottom cards use the closest available high-resolution church/sunset and lake/sunset images.
5. Search of labels, routes, components, and rendered UI finds no News feature or placeholder.
