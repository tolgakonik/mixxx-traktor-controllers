// Keep the profile-specific Quick Effect order out of the shared mapping.
const preset = process.env.Z1_RESYNC_PRESET ?? "0";
if (!/^(0|[1-9][0-9]{0,3})$/.test(preset)) {
  throw new Error("Z1_RESYNC_PRESET must be an integer from 0 to 9999");
}
const name = "Traktor Z1 MK2.hid.xml";
const xml = await Bun.file("res/" + name).text();
const option = /(<option\s+variable="resyncQuickEffectPreset"[^>]*default=")0"/;
if (!option.test(xml)) throw new Error("Missing Shift resync preset option");
await Bun.write("dist/" + name, xml.replace(option, (_, prefix) => prefix + preset + '"'));
