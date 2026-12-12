# HA Zuhause

The relay connects your Samsung Tizen TV to Home Assistant and prepares camera HLS only on demand.

- `relay_host` is the Home Assistant host's LAN IP or hostname. Use the same host when preparing the TV app and opening setup.
- `tv_ip` allows requests from the specified TV IPv4 address.
- `setup_ip` allows administration from one configured IPv4 address. Leave it empty to disable LAN setup.
- `external_port` matches the mapped Network port, normally 8766.

Start the App, then open `http://<relay_host>:<external_port>/setup` from the authorized setup device. The setup code is in the App logs. Enter the code displayed by **HA Zuhause** on the TV to finish pairing.

Views and selections are persisted in the App's data directory. The TV must pair again after the relay restarts. New entity selections take effect without rebuilding the TV app. For the optional doorbell, select a Home Assistant event/binary sensor and a camera capable of HLS. The dashboard must be open on the TV when the event occurs.

The App uses the Supervisor Core API credential at runtime. Keep its HTTP port on your trusted LAN. For unsigned Tizen builds and Samsung signing instructions, see the [repository README](https://github.com/mdlnr/ha-zuhause-tizen).

## Device cards

Room details, favorites, **Temperatur** and device details use two columns with up to six cards. Choose an approved switch, fan or simple light with **OK** to toggle it. A media player can play or pause when supported. A window contact only shows its state. The **Temperatur** view includes current readings and thermostat targets.

For a dimmable light or thermostat, press **OK** to start adjusting, use **Left/Right** to preview a value and press **OK** again to apply. **Back** cancels. In the dimmer, **Up** selects full brightness and **Down** selects off. Light brightness is available only for dimmable lights already selected in **Steuerung erlauben**. No additional entities are enabled automatically.

## Family dashboard

Select the house or the **Räume** shortcut to open all registered Home Assistant areas grouped by floor, highest level first. Use Up and Down to scroll between rows. Back from room details restores the selected tile. Empty areas stay visible. Areas without a known floor appear under **Ohne Etage**. When no floor assignments are available the app shows **Alle Räume**. The relay resolves configured Material Design Icons locally using @mdi/js (Pictogrammers). The entity area takes priority over its device area. Unassigned dashboard entries appear under **Ohne Bereich**. The room view also includes common household readings and device states that were omitted from the favorites or heating selection. Changes to devices still require explicit individual permission. Registry changes refresh the list on receipt of Home Assistant registry events or on reconnect.

**Geräte → Alle Geräte** lists devices with at least one visible dashboard entry by area, 12 devices per page. The TV and setup omit disabled or hidden entities and devices, missing states, and readings marked unknown, unavailable or restored. Lights that are off, closed windows and idle cameras remain visible. Saved selections return when the entity is active and visible again. Rooms keep their floor assignments even when empty. Press OK to view supported readings and approved controls, then Back to return to the same tile. Use Right on the last tile or Left on the first to turn pages. **Ohne Bereich** filters devices with no assigned area. **Ohne Gerät** lists supported dashboard entities without a registry device. **Licht** opens the active, visible light entities and **Freigegeben** shows only those entities selected for control. Pairing grants visibility of device names, areas, and supported household readings, including unassigned readings. Update both the relay and TV app to 1.4 or newer for this view.

Choose **Raum auf der Startseite** in setup to pin the temperature shortcut. If necessary the app adds a temperature from that area to the heating view. The **Licht** count includes active, visible Home Assistant light entities, including groups. **Fenster** summarizes only visible, available window contacts. With no visible window contacts, the shortcut opens favorites. Configure the doorbell camera for direct access from **Haustür**.

Select up to 12 calendars in **Familienkalender**. Calendar sharing starts disabled. Anyone who sees the TV can read titles, times and calendar names. Use dedicated shared calendars. The relay requests [calendar events](https://www.home-assistant.io/integrations/calendar/) every minute for today and the next six calendar days in the Home Assistant time zone. The agenda includes earlier events today and lists multi-day events on each applicable date. Descriptions and locations stay off the TV. Keep the television and HA time zones aligned.

The home screen shows the next three entries with date labels for future days. From the first entry press **Up** then **OK** to open **Kalender**. Use **Up** and **Down** to select a day and see its entire agenda. For a long list press **OK** or **Right**, then scroll with **Up** and **Down**. **Left** or **Back** returns to the selected day. The home timeline wraps longer titles and shows the date beneath the time. The four line icons in the header work independently of Samsung Smart Hub previews.
