export interface BoardPoint {
  x: number;
  y: number;
}

export interface BoardPinch {
  center: BoardPoint;
  distance: number;
}

export const boardPinch = (a: BoardPoint, b: BoardPoint): BoardPinch => ({
  center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
  distance: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)),
});

/** Keep the board point beneath the original midpoint under the moving midpoint. */
export const pinchView = (
  start: BoardPinch,
  current: BoardPinch,
  initialZoom: number,
  initialPan: BoardPoint,
): { zoom: number; pan: BoardPoint } => {
  const zoom = Math.min(2.5, Math.max(0.15, initialZoom * (current.distance / start.distance)));
  const ratio = zoom / initialZoom;
  return {
    zoom,
    pan: {
      x: current.center.x - (start.center.x - initialPan.x) * ratio,
      y: current.center.y - (start.center.y - initialPan.y) * ratio,
    },
  };
};
