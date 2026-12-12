# Room cards in 1.7.0

The visual reference is the third device concept, stored locally as `exec-cd5f4847-6fcd-4a35-b7cc-0f0ac0c757f8.png`. Compare the [Chrome screenshot](docs/device-cards.png) at 1672 × 941, device scale factor 1, with the original at the same size. Run the demo and select **Räume → Wohnzimmer** with focus on **Stehlampe**. These checks cover the browser demo with fictional device data.

## Layout and focus

The full view shows two columns and three rows above the navigation. The rendered rows start at y = 225, 404 and 584. The reference starts at 230, 409 and 588. Both footers have a divider at y = 808. All six labels and their states fit inside the cards. The focus color is lime (#d1ff00) on the first card with dark text. The other cards use white labels and gray state text on charcoal. Local Inter weights 400, 600 and 700 and packaged SVG icons load without external requests.

The first review found small card labels, a light thermostat reading and a second outline icon on the fan (P2). Increased the label and reading sizes, gave the slider more room and added a filled rotor. In the repeat check the focused light shows a slider at 70%, the off switch knob is on the left, the speaker has a play button and the window shows its closed state. The amber temperature reading and target fit together. **Temperatur** appears on both the card and navigation.

The room title is smaller and the sides have more padding for TV viewing (P3). Icon contours differ slightly from the concept (P3). The demo badge, clock and weather use the demo data. No outstanding P0, P1 or P2 findings in this comparison.

## Interaction

The browser check covered ten simulated changes, cancellation with Back without sending a command, focus after updates, the read-only window and all four header shortcuts. Added a favicon route to fix a missing resource. The repeated card check reported no console errors. This check does not exercise physical switches or the native Samsung launcher.

final result: passed

---

# Family dashboard visual review

Source is the selected third concept. The local demo uses the same three appointments, Saturday morning clock, selected swim lesson and four home readings.

First comparison at two adjacent 832 × 468 frames. The date was smaller, the bottom divider was 19 px higher, and the agenda used less vertical space. P2. Bring the agenda scale and lower edge closer to the reference, then compare again.

Second comparison at the same size, with the original on the left and the rendered app on the right. Increased the date and event type, adjusted row height, moved the house down and aligned the divider. All three event names, labels and four shortcuts fit. The selected event, date, house silhouette and footer now occupy the intended regions. No remaining P0–P2 visual issues found.

P3 differences include a shorter roof base, alternate icon shapes from Tabler, and small differences in font metrics. The illustration is a fixed entrance to the room list.

Checked the 1280 × 720 browser layout, keyboard focus, agenda details, room list, room controls, Back, window status and browser camera fallback using fictional data. The physical Tizen runtime and live calendar connection have not been tested with this version.

final result: passed
