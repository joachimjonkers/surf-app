import * as hmUI from "@zos/ui";
import { px } from "@zos/utils";

import { ACCENT_COLOR, MUTED_COLOR } from "../utils/config/constants";
import { DEVICE_WIDTH } from "../utils/config/device";

// Layout for round 480x480 screens (T-Rex 3).

const FULL_WIDTH = { x: 0, w: DEVICE_WIDTH, align_h: hmUI.align.CENTER_H };

export const SPOT_TEXT = {
  ...FULL_WIDTH,
  y: px(48),
  h: px(44),
  color: MUTED_COLOR,
  text_size: px(32),
};

export const WAVE_TEXT = {
  ...FULL_WIDTH,
  y: px(100),
  h: px(120),
  color: ACCENT_COLOR,
  text_size: px(100),
};

export const WAVE_SUB_TEXT = {
  ...FULL_WIDTH,
  y: px(220),
  h: px(44),
  color: 0xffffff,
  text_size: px(32),
};

export const SWELL_TEXT = {
  ...FULL_WIDTH,
  y: px(270),
  h: px(40),
  color: 0xffffff,
  text_size: px(28),
};

export const WIND_TEXT = {
  ...FULL_WIDTH,
  y: px(312),
  h: px(40),
  color: 0xffffff,
  text_size: px(28),
};

export const STATUS_TEXT = {
  ...FULL_WIDTH,
  y: px(354),
  h: px(36),
  color: MUTED_COLOR,
  text_size: px(24),
};

export const REFRESH_BUTTON = {
  x: (DEVICE_WIDTH - px(180)) / 2,
  y: px(396),
  w: px(180),
  h: px(56),
  text_size: px(26),
  radius: px(28),
  normal_color: 0x1a3a4a,
  press_color: 0x2a5a70,
  text: "Refresh",
};
