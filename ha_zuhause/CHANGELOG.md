# Changelog

## 1.7.2

- Show only active, visible entities across the dashboard and setup. Hide devices with no remaining TV entries. Keep all rooms and preserve saved selections.
- Refresh calendars, statistics and camera access when visibility or availability changes. Off and idle states remain valid.
- Update the Home Assistant app and pair the TV again. The 1.7.1 TV widget stays compatible.

## 1.7.1

- Let the remote focus read-only cards and keep Left and Right on the same row. OK still controls only actionable cards.
- Preserve focus on readings when Home Assistant refreshes their values. Only the TV widget needs updating from 1.7.0.

## 1.7.0

- Show type-specific cards with large readings, switches, media controls, window status and dimming for authorized lights.
- Use Temperatur in the TV navigation and setup. Preview brightness and temperature adjustments before confirming with OK.
- Add a versioned Smart Hub preview URL and support direct Home Assistant repository installation.

## 1.6.1

- Use the full card width for room names on Tizen 4 and wrap long labels.

## 1.6.0

- Group rooms by Home Assistant floor level with area icons, temperatures, and active light counts.
- Keep unassigned rooms accessible and restore the selected room when returning from details.

## 1.5.0

- Hide disabled devices and entities, including child entities of disabled devices. Keep temporarily offline devices visible.
- Show today and the following six days with event counts and a complete, scrollable list for the selected date.
- Include finished events in the day view and keep the three home previews current. Remove the 200-event cutoff.
- Request local calendar days from Home Assistant across daylight-saving changes.

## 1.4.0

- Browse all registered devices, including devices with no room or supported readings. Keep device controls restricted to the configured selection.
- Replace the in-app header thumbnails with line icons and keep the active navigation label readable on focus.
- Align calendar dots on a single line and wrap longer event titles on the home screen.

## 1.3.0

- Show every registered Home Assistant area, including rooms without selected favorites.
- Display the next 28 days and let the remote browse appointments by date.
- Bundle four illustrated shortcuts on the TV home screen and accept launcher HEAD requests for static preview artwork.

## 1.2.2

- Show room names for generic temperature readings and localize the default weather title.
- Bundle amber icons directly for reliable rendering on the 2018 TV.

## 1.2.1

- Add a house-and-heart widget icon and four illustrated Smart Hub deep links.
- Use favorite readings when no family calendars are enabled.
- Preserve TV pairing and control checks for launcher requests.

## 1.2.0

- Show a daily family agenda from explicitly selected calendars.
- Use Home Assistant areas for room navigation and the configurable temperature shortcut.
- Add a remote-friendly TV home screen with weather, lighting, window contacts and camera access.
- Bundle artwork, fonts and icons locally. Include an isolated demo with simulated controls.

## 1.1.0

- Package the relay as a Home Assistant App.
- Connect through Home Assistant Supervisor with a runtime-only credential.
- Configure the Tizen relay URL at build time.
- Auto-discover entities without any installation-specific defaults.
