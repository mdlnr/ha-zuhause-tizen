# HA Zuhause for Samsung Tizen

A remote-friendly Home Assistant dashboard for the Samsung Q6FN on Tizen 4.0 and Chromium 56. The TV displays favorites, automatically discovered cameras, heating and room readings, seven-day electricity and gas charts, and explicitly enabled device controls.

## How entities are chosen

There are no fixed production entity IDs. The relay discovers streaming cameras, temperatures and supported device types from Home Assistant. For energy it uses the configured Home Assistant Energy sources, or a statistic ID you select. The mobile-friendly setup page can override those choices. A lamp, switch, fan, thermostat or media player becomes controllable on the TV only after you enable it in setup.

The setup page saves choices in the relay's private configuration, so changing them does not require rebuilding the TV app. Demo entities are confined to demo mode and tests. The optional doorbell needs an existing Home Assistant event or binary sensor and a compatible camera.

## Run as a Home Assistant App

The Home Assistant App contains the relay and FFmpeg. It uses Supervisor's internal API and runtime credential. The TV never receives that credential.

1. For a private repository, download the **ha-zuhause-local-app-source.tar.gz** artifact from the [Build HA Zuhause workflow](https://github.com/mdlnr/ha-zuhause-tizen/actions). Extract the `ha_zuhause` directory into the local Apps directory on the HA host, conventionally `/addons/ha_zuhause`. You can also copy the directory from a private clone.
2. Reload the Home Assistant App Store, install **HA Zuhause** from Local apps, and set its options:
   - `relay_host` is the HA host's LAN IP or a DNS name the TV and setup device can resolve.
   - `tv_ip` is the IPv4 address of the TV.
   - `setup_ip` is the IPv4 address of the computer or phone that can manage the relay. Leaving it blank disables LAN setup access.
   - `external_port` is `8766` by default. Change it only if you also change the mapped port under Network.
3. Start the App and read the generated setup code in its log. Open `http://<relay_host>:<external_port>/setup` from the configured setup device, enter the setup code, and approve the pairing code displayed by the TV. Any previous HA OAuth authorization from the Mac run is unnecessary in Supervisor mode.

The local Apps install builds from the included Dockerfile. The separate image artifacts from Actions are available for inspection or `docker load`. This workflow does not publish to a container registry. Supervisor's Core API proxy provides admin-level access, so run the App on a trusted HA host. The dashboard routes only permit the client IPs configured above and only implement specific device actions. Keep the port on a trusted LAN. After initial setup you can clear `setup_ip` to disable the administration page, but a relay restart requires pairing again so re-enable setup when you need to pair.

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

Actions runs tests, prepares the unsigned Tizen payload, and builds and smoke-tests Home Assistant App images on GitHub's native amd64 and aarch64 Linux runners. The container smoke test pairs a demo TV and decodes a short on-demand HLS stream. No Samsung certificate or Home Assistant token is required in Actions.

[Home Assistant Apps and Supervisor authentication](https://contributors.home-assistant.io/apps/guides/communication/) · [Local Apps](https://developers.home-assistant.io/docs/apps/tutorial/) · [Samsung TV CLI](https://developer.samsung.com/smarttv/develop/getting-started/using-sdk/command-line-interface.html)
