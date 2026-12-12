# HA Zuhause for Samsung Tizen

A remote-friendly Home Assistant dashboard for the Samsung Q6FN on Tizen 4.0 and Chromium 56. The TV displays favorites, automatically discovered cameras, heating and room readings, seven-day electricity and gas charts, and explicitly enabled device controls.

[Add the HA Zuhause repository to Home Assistant](https://my.home-assistant.io/redirect/supervisor_add_addon_repository/?repository_url=https%3A%2F%2Fgithub.com%2Fmdlnr%2Fha-zuhause-tizen)

## Device cards

![Six living room cards with the dimmable light selected in the demo](docs/device-cards.png)

Room details, favorites, **Temperatur** and device details use two columns with up to six cards. Choose an approved switch, fan or simple light with **OK** to toggle it. A media player can play or pause when supported. A window contact only shows its state. The **Temperatur** view includes current readings and thermostat targets.

For a dimmable light or thermostat, press **OK** to start adjusting, use **Left/Right** to preview a value and press **OK** again to apply. **Back** cancels. In the dimmer, **Up** selects full brightness and **Down** selects off. Light brightness is available only for dimmable lights already selected in **Steuerung erlauben**. No additional entities are enabled automatically.

## Family dashboard

Select the house or the **Räume** shortcut to open all registered Home Assistant areas grouped by floor, highest level first. Use Up and Down to scroll between rows. Back from room details restores the selected tile. Empty areas stay visible. Areas without a known floor appear under **Ohne Etage**. When no floor assignments are available the app shows **Alle Räume**. The relay resolves configured Material Design Icons locally using @mdi/js (Pictogrammers). The entity area takes priority over its device area. Unassigned dashboard entries appear under **Ohne Bereich**. The room view also includes common household readings and device states that were omitted from the favorites or heating selection. Changes to devices still require explicit individual permission. Registry changes refresh the list on receipt of Home Assistant registry events or on reconnect.

**Geräte → Alle Geräte** lists devices with at least one visible dashboard entry by area, 12 devices per page. The TV and setup omit disabled or hidden entities and devices, missing states, and readings marked unknown, unavailable or restored. Lights that are off, closed windows and idle cameras remain visible. Saved selections return when the entity is active and visible again. Rooms keep their floor assignments even when empty. Press OK to view supported readings and approved controls, then Back to return to the same tile. Use Right on the last tile or Left on the first to turn pages. **Ohne Bereich** filters devices with no assigned area. **Ohne Gerät** lists supported dashboard entities without a registry device. **Licht** opens the active, visible light entities and **Freigegeben** shows only those entities selected for control. Pairing grants visibility of device names, areas, and supported household readings, including unassigned readings. Update both the relay and TV app to 1.4 or newer for this view.

Choose **Raum auf der Startseite** in setup to pin the temperature shortcut. If necessary the app adds a temperature from that area to the heating view. The **Licht** count includes active, visible Home Assistant light entities, including groups. **Fenster** summarizes only visible, available window contacts. With no visible window contacts, the shortcut opens favorites. Configure the doorbell camera for direct access from **Haustür**.

Select up to 12 calendars in **Familienkalender**. Calendar sharing starts disabled. Anyone who sees the TV can read titles, times and calendar names. Use dedicated shared calendars. The relay requests [calendar events](https://www.home-assistant.io/integrations/calendar/) every minute for today and the next six calendar days in the Home Assistant time zone. The agenda includes earlier events today and lists multi-day events on each applicable date. Descriptions and locations stay off the TV. Keep the television and HA time zones aligned.

The home screen shows the next three entries with date labels for future days. From the first entry press **Up** then **OK** to open **Kalender**. Use **Up** and **Down** to select a day and see its entire agenda. For a long list press **OK** or **Right**, then scroll with **Up** and **Down**. **Left** or **Back** returns to the selected day. The home timeline wraps longer titles and shows the date beneath the time. The four line icons in the header work independently of Samsung Smart Hub previews.

## Samsung Smart Hub

Pin **HA Zuhause** to the TV Home bar and highlight the icon. On supported models the launcher can request illustrated shortcuts to **Termine**, **Räume**, **Kameras** and **Energie**. Each opens the matching dashboard view. Opening the camera list does not start a stream.

The [Samsung Smart Hub Preview](https://developer.samsung.com/smarttv/develop/guides/smart-hub-preview/implementing-public-preview.html) manifest points to the configured relay. Its preview JSON and four 444 × 250 JPEGs are available before pairing only to the configured TV IP and localhost. They contain static art and generic labels. They never include actual snapshots, calendar entries, credentials or room names. Keep the relay reachable while using the launcher. The packaged widget uses a versioned preview manifest URL. The relay also accepts the original URL. Update the relay before updating the widget. Signed local installs depend on the TV launcher and its cache. A successful widget installation does not confirm that Smart Hub displayed the tiles.

## Try the TV interface without connecting to Home Assistant

Inside `ha_zuhause`, run `npm ci --ignore-scripts` followed by `npm run preview`. Open [the local preview](http://127.0.0.1:4173/) and use the arrow keys, Enter and Escape. The preview runs on loopback with fictional data, a fixed Saturday morning clock and simulated controls. Camera playback requires AVPlay on a Samsung TV. For a separate demonstration of pairing and HLS use the relay demo below.

Inter and Tabler assets are bundled in `ha_zuhause/web/assets` with their OFL and MIT licenses. The house artwork was generated for this interface.

## How entities are chosen

There are no fixed production entity IDs. The relay discovers streaming cameras, temperatures and supported device types from Home Assistant. For energy it uses the configured Home Assistant Energy sources, or a statistic ID you select. The mobile-friendly setup page can override those choices. A lamp, switch, fan, thermostat or media player becomes controllable on the TV only after you enable it in setup.

The setup page saves choices in the relay's private configuration, so changing them does not require rebuilding the TV app. Demo entities are confined to demo mode and tests. The optional doorbell needs an existing Home Assistant event or binary sensor and a compatible camera.

## Run as a Home Assistant App

The Home Assistant App contains the relay and FFmpeg. It uses Supervisor's internal API and runtime credential. The TV never receives that credential.

1. In Home Assistant OS open **Settings → Apps → Install app → ⋮ → Repositories**. Add `https://github.com/mdlnr/ha-zuhause-tizen` and check for updates. The link above opens this dialog with the repository URL filled in.
2. Select **HA Zuhause** under **HA Zuhause Apps** and choose **Install**. Configure these options.
   - `relay_host` is the HA host's LAN IP or a DNS name the TV and setup device can resolve.
   - `tv_ip` is the IPv4 address of the TV.
   - `setup_ip` is the IPv4 address of the computer or phone that can manage the relay. Leaving it blank disables LAN setup access.
   - `external_port` is `8766` by default. Change it only if you also change the mapped port under Network.
3. Start the App and read the generated setup code in its log. Open `http://<relay_host>:<external_port>/setup` from the configured setup device, enter the setup code, and approve the pairing code displayed by the TV. Any previous HA OAuth authorization from the Mac run is unnecessary in Supervisor mode.

For a manual install, extract the `ha_zuhause` directory from the workflow's local app source archive into `/local_apps/ha_zuhause`. Both installs build from the included Dockerfile. Configure the signed TV widget for the same host and port as the relay. The separate image artifacts from Actions are available for inspection or `docker load`. This workflow does not publish to a container registry. Supervisor's Core API proxy provides admin-level access, so run the App on a trusted HA host. The dashboard routes only permit the client IPs configured above and only implement specific device actions. Keep the port on a trusted LAN. The setup address is required whenever the TV needs to pair, including after an App restart.

## Build and sign the Tizen app

Run the following inside `ha_zuhause/`. Replace the documentation address with your App host and port. The origin is written to both the TV configuration and the widget's network allowlist.

```sh
npm ci
npm run prepare:tizen -- http://192.0.2.10:8766
tizen build-web -- "$PWD/build/tizen"
tizen package -t wgt -s YOUR_SAMSUNG_PROFILE -- "$PWD/build/tizen/.buildResult"
```

Sign with your local Samsung author and TV distributor certificates. For upgrades to the existing HA Zuhause app, use the same author certificate. Copy the resulting WGT to an install directory as `HA-Dashboard.wgt`. With Developer Mode enabled and your Q6 connected to SDB, run these from that directory, substituting the TV's address:

```sh
sdb connect 192.0.2.20:26101
tizen install-permit -s 192.0.2.20:26101
tizen install -s 192.0.2.20:26101 -n HA-Dashboard.wgt -- "$PWD"
tizen run -s 192.0.2.20:26101 -p HATVHome01.Dashboard
```

The CI Tizen payload uses `http://homeassistant.local:8766` as its default origin. Build locally with your relay origin if the hostname or port differs. Samsung certificates, passwords and signed WGTs stay local. CI creates the unsigned widget payload.

## Run the relay outside Supervisor

Standalone mode is useful during development. Set `Q6_HA_ORIGIN`, `Q6_RELAY_HOST`, and `Q6_TV_IP` in your local shell. Run `npm start` in `ha_zuhause/` and complete the OAuth link on that same machine. The setup page defaults to `http://127.0.0.1:8766/setup`. `Q6_CONFIG` optionally selects a local configuration path. On a relay restart, both the standalone HA authorization and TV pairing must be renewed.

To try the dashboard with fictitious data, use `npm run demo`. Open the loopback preview and setup URLs printed in the terminal. The test video is encoded only when requested.

## Builds and checks

```sh
npm ci
npm test
Q6_NETWORK_TEST=1 npm test
```

Actions runs unit tests and prepares the unsigned Tizen payload, then builds and smoke-tests Home Assistant App images on GitHub's native amd64 and aarch64 Linux runners. The container smoke test pairs a demo TV, checks device permissions and decodes a short on-demand HLS stream with the FFmpeg shipped in the App. No Samsung certificate or Home Assistant token is required in Actions.

[Home Assistant Apps and Supervisor authentication](https://contributors.home-assistant.io/apps/guides/communication/) · [Local Apps](https://developers.home-assistant.io/docs/apps/tutorial/) · [Samsung TV CLI](https://developer.samsung.com/smarttv/develop/getting-started/using-sdk/command-line-interface.html)
