import type { Vector2 } from "scenerystack/dot";
import { Shape } from "scenerystack/kite";
import type { ModelViewTransform2 } from "scenerystack/phetcommon";
import { Circle, KeyboardListener, Node, type NodeOptions, RichDragListener, Text } from "scenerystack/scenery";
import { ArrowNode } from "scenerystack/scenery-phet";
import { REMOVE_ITEM_HOTKEY_DATA } from "../../common/ElectricFieldMapperHotkeyData.js";
import ElectricFieldMapperColors from "../../ElectricFieldMapperColors.js";
import { ELECTRIC_FIELD_SENSOR_NODE_SETTINGS, FIELD_SENSOR_VIEW_RADIUS } from "../../ElectricFieldMapperConstants.js";
import { StringManager } from "../../i18n/StringManager.js";
import type { ElectricFieldSensor, ExploreModel } from "../model/ExploreModel.js";
import { readField } from "./readings.js";

/** Screen pixels of arrow per V/m, and the longest arrow drawn (near a charge the field grows without bound). */
const ARROW_PIXELS_PER_VOLT_PER_METRE: number = ELECTRIC_FIELD_SENSOR_NODE_SETTINGS.ARROW_PIXELS_PER_VOLT_PER_METRE;
const MAX_ARROW_LENGTH: number = ELECTRIC_FIELD_SENSOR_NODE_SETTINGS.MAX_ARROW_LENGTH;

/** The yellow sensor disk on its own, as shown in the toolbox and at the centre of a placed sensor. */
export function createFieldSensorDisk(options?: NodeOptions): Node {
  return new Circle(FIELD_SENSOR_VIEW_RADIUS, {
    fill: ElectricFieldMapperColors.fieldSensorFillColorProperty,
    stroke: ElectricFieldMapperColors.fieldSensorStrokeColorProperty,
    ...options,
  });
}

export type ElectricFieldSensorNodeCallbacks = {
  /** A pointer drag ended; `dropped` is false when it was cancelled or interrupted instead of released. */
  release: (sensor: ElectricFieldSensor, dropped: boolean) => void;
  /** Delete or Backspace was pressed. */
  remove: (sensor: ElectricFieldSensor) => void;
};

/** A draggable sensor that shows the local E vector as a red arrow with its magnitude and direction. */
export class ElectricFieldSensorNode extends Node {
  public readonly dragListener: RichDragListener;
  /** Announces the current reading to screen readers. */
  public readonly announceReading: () => void;

  public constructor(
    sensor: ElectricFieldSensor,
    model: ExploreModel,
    mvt: ModelViewTransform2,
    callbacks: ElectricFieldSensorNodeCallbacks,
  ) {
    const strings = StringManager.getInstance();
    const a11y = strings.getExploreA11yStrings();
    super({
      cursor: "grab",
      tagName: "div",
      focusable: true,
      focusHighlight: Shape.circle(0, 0, FIELD_SENSOR_VIEW_RADIUS + 5),
      accessibleName: a11y.controls.fieldSensorStringProperty,
      accessibleHelpText: a11y.controls.moveFieldSensorStringProperty,
    });
    const disk = createFieldSensorDisk();
    this.touchArea = disk.localBounds.dilated(ELECTRIC_FIELD_SENSOR_NODE_SETTINGS.DILATED_DILATION);
    const arrow = new ArrowNode(0, 0, 1, 0, {
      pickable: false,
      fill: ElectricFieldMapperColors.fieldSensorArrowColorProperty,
      stroke: ElectricFieldMapperColors.fieldSensorArrowColorProperty,
      headHeight: ELECTRIC_FIELD_SENSOR_NODE_SETTINGS.ARROW_HEAD_HEIGHT,
      headWidth: ELECTRIC_FIELD_SENSOR_NODE_SETTINGS.ARROW_HEAD_WIDTH,
      tailWidth: ELECTRIC_FIELD_SENSOR_NODE_SETTINGS.ARROW_TAIL_WIDTH,
    });
    const labelOptions = {
      font: "14px sans-serif",
      fill: ElectricFieldMapperColors.fieldSensorLabelColorProperty,
      pickable: false,
    };
    const strengthText = new Text("", labelOptions);
    const angleText = new Text("", labelOptions);
    this.children = [arrow, disk, angleText, strengthText];

    const update = (): void => {
      const position = sensor.positionProperty.value;
      this.translation = mvt.modelToViewPosition(position);
      const { field: e, magnitude, strengthText: strength, directionText } = readField(model, position);
      strengthText.string = strength;
      angleText.string = directionText;
      if (!Number.isFinite(magnitude)) {
        arrow.visible = false;
      } else {
        const length = Math.min(MAX_ARROW_LENGTH, ARROW_PIXELS_PER_VOLT_PER_METRE * magnitude);
        arrow.visible = length > 1;
        arrow.setTailAndTip(0, 0, (length * e.x) / (magnitude || 1), (length * e.y) / (magnitude || 1));
      }
      strengthText.centerX = 0;
      strengthText.bottom = -FIELD_SENSOR_VIEW_RADIUS - 2;
      angleText.centerX = 0;
      angleText.bottom = strengthText.top;
    };
    const updatePosition = (_position: Vector2): void => update();
    sensor.positionProperty.link(updatePosition);
    model.changeCountProperty.lazyLink(update);
    const showLabels = (visible: boolean): void => {
      strengthText.visible = visible;
      angleText.visible = visible;
    };
    model.showValuesProperty.link(showLabels);

    // Announce the reading once the sensor is released. (Changing PDOM content on every move would
    // rebuild the focused element and interrupt a keyboard drag.)
    this.announceReading = (): void => {
      if (model.sensors.includes(sensor)) {
        this.addAccessibleObjectResponse(readField(model, sensor.positionProperty.value).description);
      }
    };
    this.dragListener = new RichDragListener({
      positionProperty: sensor.positionProperty,
      transform: mvt,
      dragListenerOptions: {
        applyOffset: false,
        end: (event) => {
          callbacks.release(sensor, event !== null);
          this.announceReading();
        },
      },
      keyboardDragListenerOptions: {
        dragSpeed: 90,
        shiftDragSpeed: 30,
        mapPosition: (position) => model.settlePosition(position),
        end: this.announceReading,
      },
    });
    this.addInputListener(this.dragListener);
    const removeWithKeyboard = new KeyboardListener({
      keyStringProperties: REMOVE_ITEM_HOTKEY_DATA.keyStringProperties,
      fire: () => {
        this.interruptSubtreeInput();
        callbacks.remove(sensor);
      },
    });
    this.addInputListener(removeWithKeyboard);

    this.disposeEmitter.addListener(() => {
      sensor.positionProperty.unlink(updatePosition);
      model.changeCountProperty.unlink(update);
      model.showValuesProperty.unlink(showLabels);
      this.removeInputListener(this.dragListener);
      this.dragListener.dispose();
      this.removeInputListener(removeWithKeyboard);
      removeWithKeyboard.dispose();
      arrow.dispose();
      disk.dispose();
      strengthText.dispose();
      angleText.dispose();
    });
  }
}
