import { defaultedColor, dimColor, dimColorWhen } from "./TraktorColors";
import { TraktorScreen } from "./TraktorScreen";
import {
  Controller,
  ControllerButtonName,
  ControllerColoredLightName,
  ControllerGroup,
  ControllerKnobName,
} from "./Z1MK2Controller";

const LIGHT_INTERVAL_MS = 25;
const MIN_REMAINING_SECONDS = 0.1;
const PULSE_TICKS = 1500 / LIGHT_INTERVAL_MS;
const SCREEN_RESET_MS = 800;
const SOFT_TAKEOVER_MARGIN = 0.05;

type ButtonAction =
  | "shift"
  | "shiftWithResync"
  | "toggleDecks"
  | "toggleEqStem"
  | "toggleRecording"
  | "toggleAutoDJ"
  | "toggleLive"
  | "fx1"
  | "fx2"
  | "fx3"
  | "fx4"
  | "fx5"
  | "fx6"
  | "fx7"
  | "fx8"
  | "selectEqMode"
  | "selectStemMode"
  | "selectDeckAC"
  | "selectDeckBD"
  | "toggleFx"
  | "togglePrelisten"
  | "play"
  | "sync"
  | "cue"
  | "skipToStart"
  | "nudgeLeft"
  | "nudgeRight"
  | "disabled";

type TraktorZ1MK2Config = {
  syncPositionsOnConnect: boolean;
  resyncQuickEffectPreset: number;
  mapMainGain: boolean;
  mapHeadphoneGain: boolean;

  fxButton1Push: ButtonAction;
  fxButton1ShiftPush: ButtonAction;
  fxButton2Push: ButtonAction;
  fxButton2ShiftPush: ButtonAction;
  fxButton3Push: ButtonAction;
  fxButton3ShiftPush: ButtonAction;
  fxButton4Push: ButtonAction;
  fxButton4ShiftPush: ButtonAction;
  filterButtonPush: ButtonAction;
  eqModeButtonPush: ButtonAction;
  eqModeButtonShiftPush: ButtonAction;
  stemModeButtonPush: ButtonAction;
  stemModeButtonShiftPush: ButtonAction;
  topButtonPush: ButtonAction;
  fxTogglePush: ButtonAction;
  fxToggleShiftPush: ButtonAction;
  prelistenTogglePush: ButtonAction;
  prelistenToggleShiftPush: ButtonAction;

  disableCrossfader: boolean;

  colorTheme: string;
  colorEqSwitch: string;
  colorStemsSwitch: string;
  colorFx1: string;
  colorFx2: string;
  colorFx3: string;
  colorFx4: string;
  colorFx5: string;
  colorFx6: string;
  colorFx7: string;
  colorFx8: string;
  colorPrelistenToggle: string;
  colorBottomLedsDefault: string;
  colorEndWarning: string;
  colorActiveLoop: string;
  colorBottomLeds1: string;
  colorBottomLeds2: string;
  colorBottomLeds3: string;
  colorBottomLeds4: string;
  colorBottomLeds5: string;
  colorBottomLeds6: string;

  blinkBottomLeds: boolean;
  endWarning: boolean;
  activeLoop: boolean;
};

const DEFAULT_Z1_MK2_CONFIG: TraktorZ1MK2Config = {
  syncPositionsOnConnect: true,
  resyncQuickEffectPreset: 0,
  mapMainGain: false,
  mapHeadphoneGain: false,

  fxButton1Push: "fx1",
  fxButton1ShiftPush: "fx1",
  fxButton2Push: "fx2",
  fxButton2ShiftPush: "fx2",
  fxButton3Push: "fx3",
  fxButton3ShiftPush: "fx3",
  fxButton4Push: "fx4",
  fxButton4ShiftPush: "fx4",
  filterButtonPush: "shiftWithResync",
  eqModeButtonPush: "selectEqMode",
  eqModeButtonShiftPush: "selectEqMode",
  stemModeButtonPush: "selectStemMode",
  stemModeButtonShiftPush: "selectStemMode",
  topButtonPush: "toggleAutoDJ",
  fxTogglePush: "toggleFx",
  fxToggleShiftPush: "toggleFx",
  prelistenTogglePush: "togglePrelisten",
  prelistenToggleShiftPush: "togglePrelisten",

  disableCrossfader: false,

  colorTheme: "blue",
  colorEqSwitch: "default",
  colorStemsSwitch: "default",
  colorFx1: "red",
  colorFx2: "green",
  colorFx3: "blue",
  colorFx4: "yellow",
  colorFx5: "darkOrange",
  colorFx6: "magenta",
  colorFx7: "cyan",
  colorFx8: "purple",
  colorPrelistenToggle: "default",
  colorBottomLedsDefault: "default",
  colorEndWarning: "red",
  colorActiveLoop: "green",
  colorBottomLeds1: "default",
  colorBottomLeds2: "default",
  colorBottomLeds3: "default",
  colorBottomLeds4: "default",
  colorBottomLeds5: "default",
  colorBottomLeds6: "default",

  blinkBottomLeds: false,
  endWarning: true,
  activeLoop: true,
};

type ControllerState = {
  shift: boolean;
  decksToggle: {
    left: boolean;
    right: boolean;
  };
  stemToggle: {
    left: boolean;
    right: boolean;
  };
};

/**
 * Stores display status for a screen.
 */
type ScreenStatus =
  | { kind: "synced"; fxError: boolean }
  | {
      kind: "home";
    }
  | {
      kind: "value";
      label: string;
      value: string;
    }
  | {
      kind: "softTakeover";
      value: number;
      target: number;
      format: "signed" | "unsigned";
      label: string;
    };

type Side = "left" | "right";

class TraktorZ1MK2Class {
  /** Controller ID in Mixxx. */
  id: string = "";

  /** Are we in controller debugging mode.  */
  isDebugging = false;

  /** Configuration from Mixxx. */
  config: TraktorZ1MK2Config = Object.assign({}, DEFAULT_Z1_MK2_CONFIG);

  /** Timer to update the lights and animations. */
  lightsTimer?: engine.TimerID;
  private pulseTick = 0;
  private displayedAutoDJ?: boolean;

  private autoDJChanged() {
    return this.config.topButtonPush === "toggleAutoDJ" &&
      this.displayedAutoDJ !== !!engine.getValue("[AutoDJ]", "enabled");
  }

  private fxRestoreTimer?: engine.TimerID;
  private resyncHold?: {
    timer: engine.TimerID;
    start: Controller["currentMessage"];
  };

  /** Time offset for animations. */
  time = 0;

  /** Display screens */
  screens: Record<ControllerGroup, TraktorScreen> = {
    left: new TraktorScreen(0),
    main: new TraktorScreen(1),
    right: new TraktorScreen(2),
  };

  /** Timers to return to the homescreen for each screen */
  screenResetTimerIds: Record<ControllerGroup, engine.TimerID | undefined> = {
    left: undefined,
    main: undefined,
    right: undefined,
  };

  /** Controller abstraction. */
  controller = new Controller();
  private startupSyncPending = false;

  /** Current state. */
  controllerState: ControllerState = {
    shift: false,
    decksToggle: {
      left: false,
      right: false,
    },
    stemToggle: {
      left: false,
      right: false,
    },
  };

  /** Current content for each screen. */
  screenStatuses: Record<ControllerGroup, ScreenStatus> = {
    left: { kind: "home" },
    main: { kind: "home" },
    right: { kind: "home" },
  };

  public init(id: string, isDebugging: boolean): void {
    this.id = id;
    this.isDebugging = isDebugging;
    if (this.isDebugging) {
      console.log(`TraktorZ1Mk2 initialized with id: ${id}`);
    }

    for (const key in this.config) {
      (this.config as Record<string, unknown>)[key] =
        engine.getSetting(key) ?? (this.config as Record<string, unknown>)[key];
    }

    this.startupSyncPending =
      this.config.syncPositionsOnConnect && this.decksAreStopped();
    if (this.startupSyncPending) {
      const report = this.controller.readPositionReport();
      if (report) this.applyMixerReport(report);
    }

    this.syncLights();
    this.lightsTimer = engine.beginTimer(LIGHT_INTERVAL_MS, () => {
      this.pulseTick = (this.pulseTick + 1) % PULSE_TICKS;
      this.syncLights();

      const isAnyScreenAnimated = Object.values(this.screenStatuses).some(
        (status) => status.kind === "softTakeover",
      );

      this.time = isAnyScreenAnimated ? this.time + 1 : 0;
      // Changes from Mixxx can arrive without a controller input report.
      const autoDJChanged =
        (this.screenStatuses.main.kind === "home" || this.screenStatuses.main.kind === "synced") &&
        this.autoDJChanged();
      if (isAnyScreenAnimated || autoDJChanged) this.syncScreens();
    });

    this.syncScreens();
  }

  public incomingData(data: Uint8Array, _length: number): void {
    this.applyMixerReport(data);
    this.handleButtons();
    if (this.resyncHold && !this.controller.currentMessage.isFilterHold(this.resyncHold.start)) {
      this.cancelResync();
    }
    this.syncLights();
    this.syncScreens();
  }

  private decksAreStopped(): boolean {
    const deckCount = engine.getValue("[App]", "num_decks");
    for (let deck = 1; deck <= deckCount; deck++) {
      if (engine.getValue(`[Channel${deck}]`, "play")) return false;
    }
    return deckCount > 0;
  }

  private applyMixerReport(data: Uint8Array): void {
    this.controller.processInput(data);
    // Playback may have started while waiting for the first incoming report.
    const syncAll = this.startupSyncPending && this.decksAreStopped();
    this.startupSyncPending = false;
    this.handleKnobs(syncAll);
  }

  public shutdown(): void {
    this.cancelResync();
    this.cancelFxRestore();
    this.controllerState.shift = false;
    for (const group of ["main", "left", "right"] as const) {
      this.cancelScreenReset(group);
      this.screenStatuses[group] = { kind: "home" };
    }

    // Stop the timer to update lights
    if (this.lightsTimer) {
      engine.stopTimer(this.lightsTimer);
      this.lightsTimer = undefined;
    }

    // Turn off all the lights
    this.controller.lights.clear();
    this.controller.lights.send();

    // Clear all the screens
    for (const screen of Object.values(this.screens)) {
      screen.clear();
      screen.send(this.isDebugging);
    }
  }

  /** Toggles the value of an engine boolean. */
  private toggleEngineBoolean(group: string, name: string) {
    const value = engine.getValue(group, name);
    engine.setValue(group, name, value === 0 ? 1 : 0);
  }

  /**
   * Scales a controller value between 0-1 into an engine value using the
   * specified algorithm.
   */
  private scaleValue(
    value: number,
    scale: "flat" | "gain" | "crossfader",
  ): number {
    switch (scale) {
      case "flat":
        return value;
      case "gain":
        /**
         * Scales a value from 0-1 into a value from 0-4, for use as a gain value. Values < 0.5 are
         * linearly mapped to 0-1, and 0.5-1 are mapped to 1-4. */
        if (value < 0.5) {
          return value * 2;
        } else {
          return (value - 0.5) * 6 + 1;
        }
      case "crossfader":
        /** Scales a value from 0-1 into a value from -1-1 for use as a crossfader value. */
        return value * 2 - 1;
    }
  }

  /** Converts engine gain value back into a number between 0 and 1. */
  private unscaleGain(value: number): number {
    if (value < 1) {
      return value / 2;
    } else {
      return (value - 1) / 6 + 0.5;
    }
  }

  private unscaleValue(
    value: number,
    scale: "flat" | "gain" | "crossfader",
  ): number {
    switch (scale) {
      case "flat":
        return value;
      case "gain":
        return this.unscaleGain(value);
      case "crossfader":
        return (value + 1) / 2;
    }
  }

  /** Formats a numerical value for display on a screen */
  private formatValueForScreen(
    value: number,
    format: "signed" | "unsigned",
  ): string {
    switch (format) {
      case "signed": {
        const scaled = Math.round(Math.abs(value - 0.5) * 100);
        return value > 0.5 || scaled === 0 ? `${scaled}` : `-${scaled}`;
      }
      case "unsigned":
        return `${Math.round(value * 100)}%`;
    }
  }

  private syncKnobToEngine(syncAll: boolean, {
    controllerGroup,
    controllerKnobName,
    engineGroup,
    engineName,
    label,
    format,
    scale,
    showValueScreen = false,
    softTakeover = false,
    unmapped = false,
  }: {
    controllerGroup: ControllerGroup;
    controllerKnobName: ControllerKnobName;
    engineGroup: string;
    engineName: string;
    label: string;
    format: "signed" | "unsigned";
    scale: "flat" | "gain" | "crossfader";
    showValueScreen?: boolean;
    softTakeover?: boolean;
    unmapped?: boolean;
  }) {
    const value = syncAll
      ? this.controller.currentMessage.getKnobValue(
          controllerGroup,
          controllerKnobName,
        )
      : this.controller.getKnobIfChanged(controllerGroup, controllerKnobName);

    if (value === undefined) return;

    // Show physical position even during pickup. The side OLED still shows the target.
    if (!syncAll && (engineName === "pregain" || controllerKnobName === "fader")) {
      this.screenStatuses.main = {
        kind: "value",
        label: (engineName === "pregain" ? "Gain " : "Vol ") + engineGroup[8],
        value: this.formatValueForScreen(value, "unsigned"),
      };
      this.scheduleScreenReset("main", 2000);
    }

    // Check for soft takeover if enabled
    if (softTakeover && !syncAll) {
      const existingValue = this.unscaleValue(
        engine.getValue(engineGroup, engineName),
        scale,
      );

      if (Math.abs(existingValue - value) > SOFT_TAKEOVER_MARGIN) {
        // Value is out of range, diplay a message on the screen instead of changing it
        this.screenStatuses[controllerGroup] = {
          kind: "softTakeover",
          value: value,
          target: existingValue,
          format,
          label,
        };
        this.scheduleScreenReset(controllerGroup, SCREEN_RESET_MS);
        this.syncScreens();
        return;
      } else {
        if (this.screenStatuses[controllerGroup]?.kind === "softTakeover") {
          this.screenStatuses[controllerGroup] = { kind: "home" };
          this.syncScreens();
        }
      }
    }

    const scaledValue = this.scaleValue(value, scale);

    if (!unmapped) {
      engine.setValue(engineGroup, engineName, scaledValue);
    }

    if (this.isDebugging) {
      console.debug(
        `Synced knob ${controllerGroup}.${controllerKnobName} with value ${value} to engine ${engineGroup}.${engineName} value ${scaledValue}`,
      );
    }

    if (showValueScreen && !syncAll) {
      this.screenStatuses[controllerGroup] = {
        kind: "value",
        label,
        value: this.formatValueForScreen(value, format),
      };
      this.scheduleScreenReset(controllerGroup, SCREEN_RESET_MS);
      this.syncScreens();
    }
  }

  /** Gets the engine group which currently corresponds to a controller group. */
  getEngineGroup(group: ControllerGroup): string {
    switch (group) {
      case "main":
        return "[Master]";
      case "left":
        return this.controllerState.decksToggle.left
          ? "[Channel3]"
          : "[Channel1]";
      case "right":
        return this.controllerState.decksToggle.right
          ? "[Channel4]"
          : "[Channel2]";
    }
  }

  /** Gets the equalizer rack group which currently corresponds to a controller group. */
  getEqRackGroup(group: ControllerGroup): string {
    return `[EqualizerRack1_${this.getEngineGroup(group)}_Effect1]`;
  }

  /**
   * Gets the current engine group for the quick effects rack which currently
   * corresponds to a controller group.
   */
  getFxRackGroup(group: ControllerGroup) {
    return `[QuickEffectRack1_${this.getEngineGroup(group)}]`;
  }

  private cancelFxRestore() {
    if (this.fxRestoreTimer !== undefined) {
      engine.stopTimer(this.fxRestoreTimer);
      this.fxRestoreTimer = undefined;
    }
  }

  private switchFx(preset: number, resync = false) {
    this.cancelFxRestore();
    const sides = ["left", "right"] as const;
    const racks = sides.map(side => this.getFxRackGroup(side));
    const selected = (rack: string) => engine.getValue(rack, "loaded_chain_preset");
    const finish = (failed: boolean) => {
      this.fxRestoreTimer = undefined;
      if (resync || failed) this.showResyncResult(failed);
    };
    if (!Number.isInteger(preset) || preset < 1 ||
        !racks.every(rack => preset < engine.getValue(rack, "num_chain_presets"))) {
      finish(true);
      return;
    }

    const previous = racks.map(selected);
    // FX buttons select across decks. A Shift reset only touches the mapped pair.
    const targets = resync ? racks : [1, 2, 3, 4].map(n => `[QuickEffectRack1_[Channel${n}]]`);
    for (const rack of targets) {
      if (selected(rack) !== preset) engine.setValue(rack, "loaded_chain_preset", preset);
    }

    // Mixxx can publish the preset index before resetting super1. Check again
    // after applying the physical values, without reloading the preset.
    let retries = 8;
    let applied = false;
    const restore = () => {
      const current = racks.map(selected);
      if (sides.some((side, i) => this.getFxRackGroup(side) !== racks[i] ||
          (current[i] !== preset && (applied || current[i] !== previous[i])))) {
        finish(true);
        return;
      }
      if (current.every(value => value === preset)) {
        const matched = sides.every((side, i) =>
          Math.abs(engine.getValue(racks[i], "super1") -
            this.controller.currentMessage.getKnobValue(side, "fx")) < 0.0001);
        if (applied && matched) {
          finish(false);
          return;
        }
        for (const side of sides) this.syncFxKnob(side, true);
        applied = true;
      }
      if (retries-- > 0) this.fxRestoreTimer = engine.beginTimer(25, restore, true);
      else finish(true);
    };
    if (previous.every(value => value === preset)) {
      for (const side of sides) this.syncFxKnob(side, true);
      finish(false);
    } else {
      this.fxRestoreTimer = engine.beginTimer(1, restore, true);
    }
  }

  private cancelResync() {
    if (this.resyncHold) {
      engine.stopTimer(this.resyncHold.timer);
      this.resyncHold = undefined;
    }
  }

  private startResyncHold() {
    const start = this.controller.currentMessage;
    const timer = engine.beginTimer(2000, () => {
      if (this.resyncHold?.start !== start) return;
      // Consume the press before applying the latest report, even during playback.
      this.resyncHold = undefined;
      this.resyncMixer();
    }, true);
    this.resyncHold = { timer, start };
  }

  private resyncMixer() {
    const preset = this.config.resyncQuickEffectPreset;
    if (preset === 0) {
      this.handleKnobs(true);
      this.showResyncResult(false);
      return;
    }

    this.handleKnobs(true, false);
    this.switchFx(preset, true);
  }

  private showResyncResult(fxError: boolean) {
    this.screenStatuses.left = { kind: "home" };
    this.screenStatuses.right = { kind: "home" };
    this.screenStatuses.main = { kind: "synced", fxError };
    // Compare against the state at confirmation, even if the home screen was hidden.
    this.displayedAutoDJ = !!engine.getValue("[AutoDJ]", "enabled");
    this.scheduleScreenReset("main", fxError ? 1500 : 5000);
    this.syncLights();
    this.syncScreens();
  }

  private handleButtonDown({
    group,
    name,
    action,
  }: {
    group: ControllerGroup;
    name: ControllerButtonName;
    action: ButtonAction;
  }) {
    if (!this.controller.wasButtonPressed(group, name)) {
      return;
    }

    switch (group) {
      case "main":
        switch (action) {
          case "shiftWithResync":
          case "shift":
            this.controllerState.shift = true;
            if (action === "shiftWithResync") this.startResyncHold();
            break;
          case "toggleDecks": {
            const newValue =
              !this.controllerState.decksToggle.left &&
              !this.controllerState.decksToggle.right;
            this.controllerState.decksToggle.left = newValue;
            this.controllerState.decksToggle.right = newValue;
            break;
          }
          case "toggleEqStem": {
            const newValue =
              !this.controllerState.stemToggle.left &&
              !this.controllerState.stemToggle.right;
            this.controllerState.stemToggle.left = newValue;
            this.controllerState.stemToggle.right = newValue;
            break;
          }
          case "toggleRecording":
            engine.setValue("[Recording]", "toggle_recording", 1);
            break;
          case "toggleLive":
            this.toggleEngineBoolean("[Shoutcast]", "enabled");
            break;
          case "toggleAutoDJ":
            this.toggleEngineBoolean("[AutoDJ]", "enabled");
            break;
          case "fx1":
            this.switchFx(1);
            break;
          case "fx2":
            this.switchFx(2);
            break;
          case "fx3":
            this.switchFx(3);
            break;
          case "fx4":
            this.switchFx(4);
            break;
          case "fx5":
            this.switchFx(5);
            break;
          case "fx6":
            this.switchFx(6);
            break;
          case "fx7":
            this.switchFx(7);
            break;
          case "fx8":
            this.switchFx(8);
            break;
          case "disabled":
            break;
          default:
            if (this.isDebugging) {
              console.warn(
                `No button down action for ${group} group: ${action}`,
              );
            }
        }
        break;
      case "left":
      case "right":
        switch (action) {
          case "selectEqMode":
            this.controllerState.stemToggle[group as "left" | "right"] = false;
            break;
          case "selectStemMode":
            this.controllerState.stemToggle[group as "left" | "right"] = true;
            break;
          case "selectDeckAC":
            this.controllerState.decksToggle[group as "left" | "right"] = false;
            break;
          case "selectDeckBD":
            this.controllerState.decksToggle[group as "left" | "right"] = true;
            break;
          case "toggleFx":
            this.toggleEngineBoolean(this.getFxRackGroup(group), "enabled");
            break;
          case "togglePrelisten":
            this.toggleEngineBoolean(this.getEngineGroup(group), "pfl");
            break;
          case "play":
            this.toggleEngineBoolean(this.getEngineGroup(group), "play");
            break;
          case "sync":
            this.toggleEngineBoolean(
              this.getEngineGroup(group),
              "sync_enabled",
            );
            break;
          case "cue":
            engine.setValue(this.getEngineGroup(group), "cue_default", 1);
            break;
          case "skipToStart":
            engine.setValue(this.getEngineGroup(group), "start", 1);
            break;
          case "nudgeLeft":
            engine.setValue(this.getEngineGroup(group), "beatjump_backward", 1);
            break;
          case "nudgeRight":
            engine.setValue(this.getEngineGroup(group), "beatjump_forward", 1);
            break;
          case "disabled":
            break;
          default:
            if (this.isDebugging) {
              console.warn(
                `No button down action for ${group} group: ${action}`,
              );
            }
        }
        break;
      default:
        throw new Error(`Invalid group name ${group}`);
    }
  }

  private handleButtonUp({
    group,
    name,
    action,
  }: {
    group: ControllerGroup;
    name: ControllerButtonName;
    action: ButtonAction;
  }) {
    if (!this.controller.wasButtonReleased(group, name)) {
      return;
    }

    switch (group) {
      case "main":
        switch (action) {
          case "shiftWithResync":
          case "shift":
            this.cancelResync();
            this.controllerState.shift = false;
            break;
          case "toggleRecording":
            engine.setValue("[Recording]", "toggle_recording", 0);
            break;
          case "disabled":
            break;
          default:
            if (this.isDebugging) {
              console.debug(
                `No button up action for ${group} group: ${action}`,
              );
            }
        }
        break;
      case "left":
      case "right":
        switch (action) {
          case "cue":
            engine.setValue(this.getEngineGroup(group), "cue_default", 0);
            break;
          case "skipToStart":
            engine.setValue(this.getEngineGroup(group), "start", 0);
            break;
          case "nudgeLeft":
            engine.setValue(this.getEngineGroup(group), "beatjump_backward", 0);
            break;
          case "nudgeRight":
            engine.setValue(this.getEngineGroup(group), "beatjump_forward", 0);
            break;
          case "disabled":
            break;
          default:
            if (this.isDebugging) {
              console.debug(
                `No button up action for ${group} group: ${action}`,
              );
            }
        }
        break;
      default:
        throw new Error(`Invalid group name ${group}`);
    }
  }

  private handleButton({
    group,
    name,
    action,
  }: {
    group: ControllerGroup;
    name: ControllerButtonName;
    action: ButtonAction;
  }) {
    this.handleButtonDown({ group, name, action });
    this.handleButtonUp({ group, name, action });
  }

  private syncFxKnob(controllerGroup: Side, syncAll: boolean) {
    this.syncKnobToEngine(syncAll, {
      controllerGroup,
      controllerKnobName: "fx",
      label: "FX",
      engineGroup: this.getFxRackGroup(controllerGroup),
      engineName: "super1",
      scale: "flat",
      format: "signed",
      showValueScreen: true,
    });
  }

  private handleKnobs(syncAll: boolean, includeFx = true) {
    // Handle center knobs and sliders
    this.syncKnobToEngine(syncAll, {
      controllerGroup: "main",
      controllerKnobName: "main",
      label: "Main",
      engineGroup: "[Master]",
      engineName: "gain",
      scale: "gain",
      format: "unsigned",
      showValueScreen: true,
      unmapped: !this.config.mapMainGain,
    });
    this.syncKnobToEngine(syncAll, {
      controllerGroup: "main",
      controllerKnobName: "hpmix",
      label: "Hp Mix",
      engineGroup: "[Master]",
      engineName: "headMix",
      scale: "crossfader",
      format: "signed",
      showValueScreen: true,
    });
    this.syncKnobToEngine(syncAll, {
      controllerGroup: "main",
      controllerKnobName: "hpvol",
      label: "Hp Vol",
      engineGroup: "[Master]",
      engineName: "headGain",
      scale: "gain",
      format: "unsigned",
      showValueScreen: true,
      unmapped: !this.config.mapHeadphoneGain,
    });
    if (!this.config.disableCrossfader) {
      this.syncKnobToEngine(syncAll, {
        controllerGroup: "main",
        controllerKnobName: "crossfader",
        label: "Xfade",
        engineGroup: "[Master]",
        engineName: "crossfader",
        scale: "crossfader",
        format: "signed",
        // Do not let an out-of-sync physical fader jump the software mix.
        // It must first pass through the current software position before it
        // takes control.
        softTakeover: true,
      });
    }

    // Handle changes for each side
    for (const controllerGroup of ["left" as const, "right" as const]) {
      const engineGroup = this.getEngineGroup(controllerGroup);
      const eqRackGroup = this.getEqRackGroup(controllerGroup);

      // Sync EQ or Stem knobs
      if (this.controllerState.stemToggle[controllerGroup]) {
        this.syncKnobToEngine(syncAll, {
          controllerGroup,
          controllerKnobName: "gain",
          label: "Drums",
          engineGroup: `[Channel${engineGroup[8]}_Stem1]`,
          engineName: "volume",
          scale: "flat",
          format: "unsigned",
          softTakeover: true,
        });
        this.syncKnobToEngine(syncAll, {
          controllerGroup,
          controllerKnobName: "hi",
          label: "Bass",
          engineGroup: `[Channel${engineGroup[8]}_Stem2]`,
          engineName: "volume",
          scale: "flat",
          format: "unsigned",
          softTakeover: true,
        });
        this.syncKnobToEngine(syncAll, {
          controllerGroup,
          controllerKnobName: "mid",
          label: "Other",
          engineGroup: `[Channel${engineGroup[8]}_Stem3]`,
          engineName: "volume",
          scale: "flat",
          format: "unsigned",
          softTakeover: true,
        });
        this.syncKnobToEngine(syncAll, {
          controllerGroup,
          controllerKnobName: "low",
          label: "Vocal",
          engineGroup: `[Channel${engineGroup[8]}_Stem4]`,
          engineName: "volume",
          scale: "flat",
          format: "unsigned",
          softTakeover: true,
        });
      } else {
        this.syncKnobToEngine(syncAll, {
          controllerGroup,
          controllerKnobName: "gain",
          label: "Gain",
          engineGroup,
          engineName: "pregain",
          scale: "gain",
          format: "signed",
          softTakeover: true,
        });
        this.syncKnobToEngine(syncAll, {
          controllerGroup,
          controllerKnobName: "hi",
          label: "Hi",
          engineGroup: eqRackGroup,
          engineName: "parameter3",
          scale: "gain",
          format: "signed",
          softTakeover: true,
        });
        this.syncKnobToEngine(syncAll, {
          controllerGroup,
          controllerKnobName: "mid",
          label: "Mid",
          engineGroup: eqRackGroup,
          engineName: "parameter2",
          scale: "gain",
          format: "signed",
          softTakeover: true,
        });
        this.syncKnobToEngine(syncAll, {
          controllerGroup,
          controllerKnobName: "low",
          label: "Low",
          engineGroup: eqRackGroup,
          engineName: "parameter1",
          scale: "gain",
          format: "signed",
          softTakeover: true,
        });
      }

      // Sync fx and fader knobs
      if (includeFx && this.fxRestoreTimer === undefined) this.syncFxKnob(controllerGroup, syncAll);
      this.syncKnobToEngine(syncAll, {
        controllerGroup,
        controllerKnobName: "fader",
        label: "Volume",
        engineGroup,
        engineName: "volume",
        scale: "flat",
        format: "unsigned",
        softTakeover: true,
      });
    }
  }

  private handleButtons() {
    const wasShifted = this.controllerState.shift;

    // Handle main group buttons
    this.handleButton({
      group: "main",
      name: "top",
      action: this.config.topButtonPush,
    });
    this.handleButton({
      group: "main",
      name: "fxFilter",
      action: this.config.filterButtonPush,
    });
    // A chord can arrive or be released in a single HID report.
    const shift = wasShifted || this.controllerState.shift;
    this.handleButton({
      group: "main",
      name: "fx1",
      action: shift
        ? this.config.fxButton1ShiftPush
        : this.config.fxButton1Push,
    });
    this.handleButton({
      group: "main",
      name: "fx2",
      action: shift
        ? this.config.fxButton2ShiftPush
        : this.config.fxButton2Push,
    });
    this.handleButton({
      group: "main",
      name: "fx3",
      action: shift
        ? this.config.fxButton3ShiftPush
        : this.config.fxButton3Push,
    });
    this.handleButton({
      group: "main",
      name: "fx4",
      action: shift
        ? this.config.fxButton4ShiftPush
        : this.config.fxButton4Push,
    });

    // Handle side group buttons
    for (const group of ["left" as const, "right" as const]) {
      this.handleButton({
        group,
        name: "eqMode",
        action: shift
          ? this.config.eqModeButtonShiftPush
          : this.config.eqModeButtonPush,
      });
      this.handleButton({
        group,
        name: "stemMode",
        action: shift
          ? this.config.stemModeButtonShiftPush
          : this.config.stemModeButtonPush,
      });
      this.handleButton({
        group,
        name: "fxToggle",
        action: shift
          ? this.config.fxToggleShiftPush
          : this.config.fxTogglePush,
      });
      this.handleButton({
        group,
        name: "prelisten",
        action: shift
          ? this.config.prelistenToggleShiftPush
          : this.config.prelistenTogglePush,
      });
    }
  }

  private canPlayIntoMix(deck: string): boolean {
    if (
      !engine.getValue(deck, "track_loaded") ||
      engine.getValue(deck, "volume") <= 0 ||
      engine.getValue(deck, "mute")
    ) return false;

    // A finished track can remain loaded. Allow for a final position update
    // just short of 1 without suppressing the entire end-of-track warning.
    const duration = engine.getValue(deck, "duration");
    const remaining = duration * (1 - engine.getValue(deck, "playposition"));
    if (!(remaining > MIN_REMAINING_SECONDS)) return false;

    const position = engine.getValue("[Master]", "crossfader");
    const fade = engine.getValue("[Mixer Profile]", "xFaderReverse")
      ? -position
      : position;
    switch (engine.getValue(deck, "orientation")) {
      case 0: return fade < 1; // Left
      case 1: return true; // Bypass
      case 2: return fade > -1; // Right
      default: return false;
    }
  }

  /**
   * For actions with an associated color, gets the light color for
   * that action. Otherwise, uses the provided theme color, dimming it
   * if appropriate.
   */
  private getActionLightColor(
    name: ControllerColoredLightName,
    group: ControllerGroup,
    action: ButtonAction,
    defaultColor: string,
  ): string {
    switch (action) {
      case "shiftWithResync":
      case "shift":
        return dimColorWhen(
          defaultedColor(
            this.config.colorTheme,
            DEFAULT_Z1_MK2_CONFIG.colorTheme,
          ),
          !this.controllerState.shift,
        );
      case "fx1":
      case "fx2":
      case "fx3":
      case "fx4":
      case "fx5":
      case "fx6":
      case "fx7":
      case "fx8": {
        const n = Number(action[2]);
        const colorKey = `colorFx${n}` as keyof TraktorZ1MK2Config;

        return dimColorWhen(
          defaultedColor(
            this.config[colorKey] as string,
            DEFAULT_Z1_MK2_CONFIG[colorKey] as string,
          ),
          engine.getValue(
            this.getFxRackGroup("left"),
            "loaded_chain_preset",
          ) !== n,
        );
      }
      case "selectEqMode":
        return dimColorWhen(
          defaultColor,
          this.controllerState.stemToggle[group as "left" | "right"] ?? false,
        );
      case "selectStemMode":
        return dimColorWhen(
          defaultColor,
          !(
            this.controllerState.stemToggle[group as "left" | "right"] ?? false
          ),
        );
      case "selectDeckAC":
        return dimColorWhen(
          defaultColor,
          this.controllerState.decksToggle[group as "left" | "right"] ?? false,
        );
      case "selectDeckBD":
        return dimColorWhen(
          defaultColor,
          !(
            this.controllerState.decksToggle[group as "left" | "right"] ?? false
          ),
        );
      case "toggleFx": {
        const value = engine.getValue(
          this.getFxRackGroup(group),
          "loaded_chain_preset",
        );
        let color = defaultColor;
        if (value >= 1 && value <= 8) {
          const colorKey = `colorFx${value}` as keyof TraktorZ1MK2Config;
          color = this.config[colorKey] as string;
        }
        return dimColorWhen(
          color,
          engine.getValue(this.getFxRackGroup(group), "enabled") === 0,
        );
      }
      case "togglePrelisten":
        return dimColorWhen(
          defaultColor,
          engine.getValue(this.getEngineGroup(group), "pfl") === 0,
        );

      case "play": {
        const deck = this.getEngineGroup(group);
        if (engine.getValue(deck, "play")) return defaultColor;
        // The Z1 palette has two brightness levels. Keep both decks in phase.
        const pulse = name === "stemModeSwitch" && this.canPlayIntoMix(deck);
        return dimColorWhen(defaultColor, !pulse || this.pulseTick < PULSE_TICKS / 2);
      }
      case "sync":
        return dimColorWhen(
          defaultColor,
          engine.getValue(this.getEngineGroup(group), "sync_enabled") === 0,
        );
      case "cue":
        return dimColorWhen(
          defaultColor,
          engine.getValue(this.getEngineGroup(group), "cue_default") === 0,
        );
      case "skipToStart":
        return dimColorWhen(
          defaultColor,
          engine.getValue(this.getEngineGroup(group), "start") === 0,
        );
      case "nudgeLeft":
        return dimColorWhen(
          defaultColor,
          engine.getValue(this.getEngineGroup(group), "beatjump_backward") ===
            0,
        );
      case "nudgeRight":
        return dimColorWhen(
          defaultColor,
          engine.getValue(this.getEngineGroup(group), "beatjump_forward") === 0,
        );
      case "disabled":
        return dimColor(defaultColor);
      default:
        return defaultColor;
    }
  }

  private updateButtonLight(
    group: ControllerGroup,
    name: ControllerColoredLightName,
    action: ButtonAction,
    configColor: string,
  ) {
    let color = defaultedColor(
      defaultedColor(configColor, this.config.colorTheme),
      DEFAULT_Z1_MK2_CONFIG.colorTheme,
    );
    color = this.getActionLightColor(name, group, action, color);
    this.controller.lights.setColoredLight(group, name, color);
  }

  /** Syncs data from the engine to the lights. */
  private syncLights() {
    const { shift } = this.controllerState;

    for (let n = 1; n <= 4; n++) {
      this.updateButtonLight(
        "main",
        `fx${n}` as ControllerColoredLightName,
        shift
          ? (this.config[
              `fxButton${n}ShiftPush` as keyof TraktorZ1MK2Config
            ] as ButtonAction)
          : (this.config[
              `fxButton${n}Push` as keyof TraktorZ1MK2Config
            ] as ButtonAction),
        this.config.colorTheme,
      );
    }
    this.updateButtonLight(
      "main",
      "fxFilter",
      this.config.filterButtonPush,
      this.config.colorFx5,
    );

    for (const group of ["left" as const, "right" as const]) {
      const engineGroup = this.getEngineGroup(group);

      // Update buttons
      this.updateButtonLight(
        group,
        "eqModeSwitch",
        shift
          ? this.config.eqModeButtonShiftPush
          : this.config.eqModeButtonPush,
        this.config.colorEqSwitch,
      );
      this.updateButtonLight(
        group,
        "stemModeSwitch",
        shift
          ? this.config.stemModeButtonShiftPush
          : this.config.stemModeButtonPush,
        this.config.colorStemsSwitch,
      );
      this.updateButtonLight(
        group,
        "fxToggle",
        shift ? this.config.fxToggleShiftPush : this.config.fxTogglePush,
        defaultedColor(
          this.config.colorTheme,
          DEFAULT_Z1_MK2_CONFIG.colorTheme,
        ),
      );
      this.updateButtonLight(
        group,
        "prelisten",
        shift
          ? this.config.prelistenToggleShiftPush
          : this.config.prelistenTogglePush,
        this.config.colorPrelistenToggle,
      );

      // Update VU meter
      this.controller.lights.setVuValue(
        group,
        engine.getValue(engineGroup, "VuMeter") * 10,
      );

      // Update bottom LEDs
      const isBeatActive = engine.getValue(engineGroup, "beat_active") !== 0;
      for (let n = 1; n <= 6; n++) {
        const colorKey = `colorBottomLeds${n}`;
        if (!(colorKey in this.config)) {
          throw new Error("Invalid color index");
        }
        let color = defaultedColor(
          defaultedColor(
            defaultedColor(
              this.config[colorKey as keyof TraktorZ1MK2Config] as string,
              this.config.colorBottomLedsDefault,
            ),
            this.config.colorTheme,
          ),
          DEFAULT_Z1_MK2_CONFIG.colorTheme,
        );
        if (
          this.config.endWarning &&
          engine.getValue(engineGroup, "end_of_track") === 1
        ) {
          color = dimColorWhen(this.config.colorEndWarning, !isBeatActive);
        }
        if (
          this.config.activeLoop &&
          engine.getValue(engineGroup, "loop_enabled")
        ) {
          color = this.config.colorActiveLoop;
        }
        if (this.config.blinkBottomLeds) {
          color = dimColorWhen(color, !isBeatActive);
        }
        this.controller.lights.setColoredLight(
          group,
          `bottomLed${n}` as ControllerColoredLightName,
          color,
        );
      }
    }
    this.controller.lights.send();
  }

  private cancelScreenReset(group: ControllerGroup) {
    const timer = this.screenResetTimerIds[group];
    if (timer !== undefined) engine.stopTimer(timer);
    this.screenResetTimerIds[group] = undefined;
  }

  private scheduleScreenReset(group: ControllerGroup, millis: number) {
    this.cancelScreenReset(group);
    this.screenResetTimerIds[group] = engine.beginTimer(
      millis,
      () => {
        this.screenResetTimerIds[group] = undefined;
        this.screenStatuses[group] = {
          kind: "home",
        };
        this.syncScreens();
      },
      true,
    );
  }

  private drawHomeScreen(screen: TraktorScreen) {
    screen.clear();
    const recStatus = engine.getValue("[Recording]", "status");
    if (recStatus > 0) {
      screen.writeText({
        text: recStatus > 1 ? "Recording" : "Init Rec..",
        scale: 1,
        x: 0,
        y: 0,
        width: 12,
        height: 1,
      });
    }

    if (this.screenStatuses.main.kind === "synced") {
      screen.writeText({
        text: this.screenStatuses.main.fxError ? "FX ERR" : "SYNCED",
        x: 4,
        y: 24,
        width: 6,
        height: 1,
        scale: 2,
      });
      return;
    }

    if (this.config.topButtonPush === "toggleAutoDJ") {
      this.displayedAutoDJ = !!engine.getValue("[AutoDJ]", "enabled");
      screen.writeText({
        text: "AUTO DJ",
        x: 29,
        y: 16,
        width: 7,
        height: 1,
        scale: 1,
      });
      screen.writeText({
        text: this.displayedAutoDJ ? "ON" : "OFF",
        x: this.displayedAutoDJ ? 44 : 34,
        y: 32,
        width: 3,
        height: 1,
        scale: 2,
      });
      return;
    }

    const decksToggleLeft = this.controllerState.decksToggle.left;
    const decksToggleRight = this.controllerState.decksToggle.right;

    if (decksToggleLeft) {
      screen.drawBox({
        x: 0,
        y: 32,
        height: 32,
        width: 32,
        filled: true,
      });
    }
    screen.writeText({
      text: decksToggleLeft ? "C" : "A",
      x: 6,
      y: 32,
      width: 1,
      height: 1,
      scale: 2,
      invert: decksToggleLeft,
    });
    if (decksToggleRight) {
      screen.drawBox({
        x: 96,
        y: 32,
        height: 32,
        width: 32,
        filled: true,
      });
    }
    screen.writeText({
      text: decksToggleRight ? "D" : "B",
      x: 101,
      y: 32,
      width: 1,
      height: 1,
      scale: 2,
      invert: decksToggleRight,
    });
    const fx = engine.getValue(
      "[QuickEffectRack1_[Channel1]]",
      "loaded_chain_preset",
    );
    if (fx) {
      screen.writeText({
        text: `#${fx}`,
        scale: 2,
        x: 44,
        y: 32,
        width: 2,
        height: 1,
      });
    }
  }

  private drawEqScreen(screen: TraktorScreen, group: "left" | "right") {
    const engineGroup = this.getEngineGroup(group);
    const eqRackGroup = this.getEqRackGroup(group);
    const volume = engine.getValue(this.getEngineGroup(group), "volume");
    const gain = this.unscaleGain(engine.getValue(engineGroup, "pregain"));
    const hi = this.unscaleGain(engine.getValue(eqRackGroup, "parameter3"));
    const mid = this.unscaleGain(engine.getValue(eqRackGroup, "parameter2"));
    const low = this.unscaleGain(engine.getValue(eqRackGroup, "parameter1"));

    screen.clear();
    screen.writeText({
      x: 0,
      y: 0,
      scale: 1,
      width: 1,
      height: 4,
      text: "VOL",
    });
    screen.drawVertVolGauge({
      x: 14,
      y: 2,
      width: 10,
      height: 61,
      value: volume,
    });

    screen.writeText({
      x: 32,
      y: 0,
      scale: 1,
      width: 1,
      height: 4,
      text: "EQ",
    });
    screen.drawEqGauge({
      x: 44,
      y: 2,
      width: 14,
      height: 61,
      value: low,
    });
    screen.drawEqGauge({
      x: 60,
      y: 2,
      width: 14,
      height: 61,
      value: mid,
    });
    screen.drawEqGauge({
      x: 76,
      y: 2,
      width: 14,
      height: 61,
      value: hi,
    });

    screen.writeText({
      x: 96,
      y: 0,
      scale: 1,
      width: 1,
      height: 4,
      text: "GAIN",
    });
    screen.drawEqGauge({
      x: 108,
      y: 2,
      width: 20,
      height: 61,
      value: gain,
    });
  }

  private drawStemScreen(screen: TraktorScreen, group: "left" | "right") {
    const engineGroup = this.getEngineGroup(group);
    const volume = engine.getValue(this.getEngineGroup(group), "volume");
    const drums = engine.getValue(`[Channel${engineGroup[8]}_Stem1]`, "volume");
    const bass = engine.getValue(`[Channel${engineGroup[8]}_Stem2]`, "volume");
    const other = engine.getValue(`[Channel${engineGroup[8]}_Stem3]`, "volume");
    const vocal = engine.getValue(`[Channel${engineGroup[8]}_Stem4]`, "volume");
    screen.clear();
    screen.writeText({
      x: 0,
      y: 0,
      scale: 1,
      width: 1,
      height: 4,
      text: "VOL",
    });
    screen.drawVertVolGauge({
      x: 14,
      y: 2,
      width: 10,
      height: 61,
      value: volume,
    });

    screen.writeText({
      text: "Drums",
      scale: 1,
      x: 28,
      y: 0,
      width: 5,
      height: 1,
    });
    screen.drawHorzVolGauge({
      x: 82,
      y: 2,
      width: 46,
      height: 12,
      value: drums,
    });
    screen.writeText({
      text: "Bass",
      scale: 1,
      x: 28,
      y: 16,
      width: 5,
      height: 1,
    });
    screen.drawHorzVolGauge({
      x: 82,
      y: 18,
      width: 46,
      height: 12,
      value: bass,
    });
    screen.writeText({
      text: "Other",
      scale: 1,
      x: 28,
      y: 32,
      width: 5,
      height: 1,
    });
    screen.drawHorzVolGauge({
      x: 82,
      y: 34,
      width: 46,
      height: 12,
      value: other,
    });
    screen.writeText({
      text: "Vocal",
      scale: 1,
      x: 28,
      y: 48,
      width: 5,
      height: 1,
    });
    screen.drawHorzVolGauge({
      x: 82,
      y: 50,
      width: 46,
      height: 12,
      value: vocal,
    });
  }

  private drawValueScreen(
    screen: TraktorScreen,
    data: Extract<ScreenStatus, { kind: "value" }>,
  ) {
    screen.clear();
    screen.writeText({
      x: 0,
      y: 0,
      scale: 2,
      text: data.label,
      width: 6,
      height: 1,
    });
    screen.writeText({
      x: 0,
      y: 32,
      scale: 2,
      text: data.value,
      width: 6,
      height: 1,
    });
  }

  private drawSoftTakeoverScreen(
    screen: TraktorScreen,
    data: Extract<ScreenStatus, { kind: "softTakeover" }>,
  ) {
    screen.clear();
    screen.writeText({
      x: 0,
      y: 0,
      scale: 2,
      text: data.label,
      width: 6,
      height: 1,
    });
    screen.drawSoftTakeoverChart({
      x: 0,
      y: 32,
      width: 128,
      height: 32,
      target: data.target,
      value: data.value,
      time: this.time,
    });
  }

  /** Sync data to controller screens */
  private syncScreens() {
    if (this.screenStatuses.main.kind === "synced" && this.autoDJChanged()) {
      this.cancelScreenReset("main");
      this.screenStatuses.main = { kind: "home" };
    }
    for (const group of ["main" as const, "left" as const, "right" as const]) {
      const screen = this.screens[group];
      const status = this.screenStatuses[group];
      switch (status.kind) {
        case "value":
          this.drawValueScreen(screen, status);
          break;
        case "softTakeover":
          this.drawSoftTakeoverScreen(screen, status);
          break;
        case "synced":
        case "home":
          if (group === "main") {
            this.drawHomeScreen(screen);
          } else if (this.controllerState.stemToggle[group]) {
            this.drawStemScreen(screen, group);
          } else {
            this.drawEqScreen(this.screens[group], group);
          }
          break;
      }
      screen.send(this.isDebugging);
    }
  }
}

var TraktorZ1MK2 = new TraktorZ1MK2Class();

// workaround to avoid global var being automatically removed by the bundler
var keep = TraktorZ1MK2;
