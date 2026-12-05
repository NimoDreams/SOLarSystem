/** A direction in the sky, in degrees: azimuth in (-180, 180], right positive; elevation up positive. */
export interface Dir {
  az: number;
  el: number;
}

/** Where the viewer looks: azimuth, tilt (elevation of the view axis) and zoom (1 is the landing view). */
export interface Camera {
  az: number;
  tilt: number;
  zoom: number;
}

/** The drawing area in css px; scale = min(w / 1600, h / 900). */
export interface Viewport {
  w: number;
  h: number;
  scale: number;
}
