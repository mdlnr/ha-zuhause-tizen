# HA Zuhause

The relay connects your Samsung Tizen TV to Home Assistant and prepares camera HLS only on demand.

- `relay_host` is the Home Assistant host's LAN IP or hostname. Use the same host when preparing the TV app and opening setup.
- `tv_ip` allows requests from the specified TV IPv4 address.
- `setup_ip` allows administration from one configured IPv4 address. Leave it empty to disable LAN setup.
- `external_port` matches the mapped Network port, normally 8766.

Start the App, then open `http://<relay_host>:<external_port>/setup` from the authorized setup device. The setup code is in the App logs. Enter the code displayed by **HA Zuhause** on the TV to finish pairing.

Views and selections are persisted in the App's data directory. The TV must pair again after the relay restarts. New entity selections take effect without rebuilding the TV app. For the optional doorbell, select a Home Assistant event/binary sensor and a camera capable of HLS. The dashboard must be open on the TV when the event occurs.

The App uses the Supervisor Core API credential at runtime. Keep its HTTP port on your trusted LAN. For unsigned Tizen builds and Samsung signing instructions, see the [repository README](https://github.com/mdlnr/ha-zuhause-tizen).
