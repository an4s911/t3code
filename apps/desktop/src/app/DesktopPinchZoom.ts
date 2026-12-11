import * as Electron from "electron";

// Electron disables pinch zoom by default. When enabled, it zooms the visual viewport in
// place like a browser (no reflow, unlike Ctrl+=); 5x is Chrome's pinch maximum.
let enabled = false;

export function applyTo(contents: Electron.WebContents): void {
  if (contents.isDestroyed()) return;
  void contents.setVisualZoomLevelLimits(1, enabled ? 5 : 1);
}

export function setEnabled(next: boolean): void {
  if (next === enabled) return;
  enabled = next;
  for (const contents of Electron.webContents.getAllWebContents()) applyTo(contents);
}
