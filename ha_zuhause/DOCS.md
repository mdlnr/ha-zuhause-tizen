# HA Zuhause

The relay connects your Samsung Tizen TV to Home Assistant and prepares camera HLS only on demand.

- `relay_host` is the Home Assistant host's LAN IP or hostname. Use the same host when preparing the TV app and opening setup.
- `tv_ip` allows requests from the specified TV IPv4 address.
- `setup_ip` allows administration from one configured IPv4 address. Leave it empty to disable LAN setup.
- `external_port` matches the mapped Network port, normally 8766.

Start the App, then open `http://<relay_host>:<external_port>/setup` from the authorized setup device. The setup code is in the App logs. Enter the code displayed by **HA Zuhause** on the TV to finish pairing.

Views and selections are persisted in the App's data directory. The TV must pair again after the relay restarts. New entity selections take effect without rebuilding the TV app. For the optional doorbell, select a Home Assistant event/binary sensor and a camera capable of HLS. The dashboard must be open on the TV when the event occurs.

The App uses the Supervisor Core API credential at runtime. Keep its HTTP port on your trusted LAN. For unsigned Tizen builds and Samsung signing instructions, see the [repository README](https://github.com/mdlnr/ha-zuhause-tizen).

## Family dashboard

Select the house with **Right** and **OK** to open **Räume**. Room membership follows the Home Assistant entity area, falling back to the device area. Supported dashboard entries without an assignment appear under **Ohne Bereich**. The house illustration is static. Changing a room in Home Assistant updates the grouping when registry events are available, or on reconnect. Device actions still require individual permission.

Choose **Raum auf der Startseite** in setup to pin the temperature shortcut. If necessary the app adds a temperature from that area to the heating view. The lighting count covers the devices in the controls view. **Fenster** uses window-class binary sensors and shows an unknown state when a contact is unavailable and none are known open. With no window contacts, the shortcut opens favorites. Configure the doorbell camera for direct access from **Haustür**.

Choose up to 12 **Familienkalender** in setup. No calendars are enabled by default. Everyone who can see the screen can read event titles, times and calendar names. Use dedicated shared calendars. The relay requests [calendar events](https://www.home-assistant.io/integrations/calendar/) every minute, uses the Home Assistant time zone when available, and forwards up to 48 ongoing or upcoming events for today. It omits separate description and location fields. Keep the television and HA time zones aligned. The home screen shows three events. Press **OK** for details and additional pages.
