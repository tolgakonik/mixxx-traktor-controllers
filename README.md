# mixxx-traktor-controllers

[![CI](https://github.com/infifox/mixxx-traktor-controllers/workflows/CI/badge.svg)](https://github.com/infifox/mixxx-traktor-controllers/actions)
[![Release](https://github.com/infifox/mixxx-traktor-controllers/workflows/Build%20and%20Release/badge.svg)](https://github.com/infifox/mixxx-traktor-controllers/actions)

A Mixxx controller mapping for the Native Instruments Traktor Kontrol Z1 MK2.

## Installation

### From Releases (Recommended)

1. Go to the [Releases page](https://github.com/infifox/mixxx-traktor-controllers/releases)
2. Download the latest `infinifox-mixxx-traktor-controller-mappings.zip`
3. Extract the contents to your [Mixxx controllers directory](https://github.com/mixxxdj/mixxx/wiki/Controller-Mapping-File-Locations)
4. Restart Mixxx
5. Go to Preferences → Controllers and enable your controller

### From Source

To install dependencies:

```bash
bun install
```

To build:

```bash
bun run build
```

To install locally:

```bash
bun run copy
```

This will install all controller mappings in ~/.mixxx/controllers

## Startup positions

By default, Mixxx adopts the physical positions of the mapped knobs and faders
when the Z1 connects with all decks stopped. To keep Mixxx's positions instead,
clear **Use Z1 knob and fader positions on connection** under
**Preferences → Controllers → Z1 MK2 → Startup**.

If the Z1 waits
for movement before reporting its positions, moving one knob or fader syncs them
all. Connecting during playback skips the startup sync. Soft takeover still
applies to subsequent movements and deck changes.

## Top button

Under **Preferences → Controllers → Z1 MK2 → Top Button**, choose
**Toggle Auto DJ / Hold to Resync** (the default). If you previously saved
another assignment, select this option to enable the hold gesture.

- Tap and release to toggle Auto DJ.
- Hold for two seconds to apply the current mapped knobs and faders once.
  The center screen shows **SYNCED**. Releasing leaves Auto DJ unchanged.
  Soft takeover resumes after the sync.

**The hold works during playback**, even with startup sync disabled. Check
the physical levels and crossfader first, as the sound can change abruptly.
Select **Toggle Auto DJ** for immediate toggling on press without resync.

## Development

### Building

The build process compiles the TypeScript source into JavaScript and copies the XML configuration:

```bash
bun run build
```

After building, run `node --test test/startup-sync.test.mjs` to check the
startup behavior with simulated controller reports. To check that Mixxx 2.5.6
can parse the bundle, run `qmllint dist/Traktor-Z1-MK2.script.js` with Qt 6.5.3.

### Releasing

Releases are automatically created when you push a git tag:

```bash
git tag v1.0.0
git push origin v1.0.0
```

The GitHub Actions workflow will:
1. Build the project
2. Create a GitHub release
3. Upload the compiled files as release assets

You can also manually trigger a release from the Actions tab in GitHub.
