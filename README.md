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

## Shift and manual resync

In the Z1 MK2 controller preferences, set **FX Select Buttons → Filter Button
Push** to **Shift / Hold to Resync**. This is the new default. Check this setting
if you previously saved **Shift** or **Select FX 5**.

Hold the Filter button alone for two seconds. Mixxx immediately adopts the
mapped positions once, even during playback or with startup sync disabled.
**Check levels and the crossfader first. The sound can change abruptly.**
The center display shows **SYNCED** for five seconds. With the top button
assigned to Auto DJ, toggling Auto DJ on the Z1 or in Mixxx immediately
replaces the confirmation with **AUTO DJ ON** or **OFF**. Soft takeover
resumes as soon as the sync finishes.

Shift works immediately as a modifier. Releasing early, using another button,
or moving a knob or fader more than 5% of its travel cancels the hold until
you release Shift. Choose **Shift** for modifier use only.

Moving a deck gain knob in EQ mode or a channel fader shows its physical
position as a percentage on the center display. The home display returns
two seconds after the last adjustment. During pickup the side display shows
the target and Mixxx keeps its current level until the control reaches it.

**Top Button → Toggle Auto DJ** is the default and acts immediately on press.
It has no hold gesture.

### Restore AULowpass on Shift hold

Mixxx 2.5 exposes the Quick Effect preset number to controller scripts. The
number depends on your Quick Effect order. In the deck's Quick Effect menu,
count from 1 for the first preset after the empty entry. Enter the number for
**AULowpass** under **Shift Resync → Quick Effect preset number**. The
portable default of 0 keeps each deck's current preset. To customize the XML
default across local builds, set `Z1_RESYNC_PRESET` to your preset number in
the ignored `.env.local` file and run `bun run build`. A saved Mixxx setting
takes precedence over the XML default.

**Select FX 5** and **Shift / Hold to Resync** are separate assignments for
the Filter button. The former selects preset 5 immediately without resetting
other mixer controls. Both paths recheck the FX positions after a preset load.

Test with playback stopped. Choose a different Quick Effect, hold Shift alone
for two seconds, and check both assigned decks for AULowpass. The fourth knob
below each EQ controls the preset's super knob. The mapping leaves the FX
on/off switches alone. Startup and short Shift presses do not recall presets.

**Recheck the number after changing the Quick Effect list.** A different
preset at the same number cannot be detected by name. If the number is out
of range or selection cannot be confirmed, the OLED shows **FX ERR**. The
other mixer controls still sync, but the FX knob positions are skipped.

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
