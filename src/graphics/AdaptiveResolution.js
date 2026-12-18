// Dynamic render-scale controller with sustained windows and hysteresis.
// Target frame budget: 16.67 ms (60 FPS). One scale step is 5%.
export class AdaptiveResolution {
  constructor({
    min = 0.65, max = 1.0, targetMs = 16.67,
    downMs = 19.0, upMs = 17.8,
    windowMs = 1000, downWindows = 3, upWindows = 4,
    step = 0.05, maxFrameMs = 250,
  } = {}) {
    this.min = min;
    this.max = max;
    this.targetMs = targetMs;
    this.downMs = downMs;
    this.upMs = upMs;
    this.windowMs = windowMs;
    this.downWindows = downWindows;
    this.upWindows = upWindows;
    this.step = step;
    this.maxFrameMs = maxFrameMs;
    this.reset(1);
  }

  reset(scale = 1) {
    this.scale = Math.max(this.min, Math.min(this.max, scale));
    this.acc = 0;
    this.frames = 0;
    this.holdDown = 0;
    this.holdUp = 0;
    this.avgMs = this.targetMs;
    this.fps = 60;
  }

  // frameMs: real frame duration (not the clamped gameplay dt). Returns true when scale changed.
  sample(frameMs, enabled) {
    if (!enabled) {
      this.acc = 0;
      this.frames = 0;
      this.holdDown = 0;
      this.holdUp = 0;
      return false;
    }
    if (!(frameMs > 0) || frameMs > this.maxFrameMs) return false;
    this.acc += frameMs;
    this.frames++;
    if (this.acc < this.windowMs) return false;

    const avg = this.acc / this.frames;
    this.avgMs = avg;
    this.fps = 1000 / avg;
    this.acc = 0;
    this.frames = 0;

    if (avg > this.downMs) {
      this.holdDown++;
      this.holdUp = 0;
    } else if (avg < this.upMs) {
      this.holdUp++;
      this.holdDown = 0;
    } else {
      // Inside the hysteresis band: decay counters instead of switching.
      this.holdDown = Math.max(0, this.holdDown - 1);
      this.holdUp = Math.max(0, this.holdUp - 1);
    }

    if (this.holdDown >= this.downWindows) {
      this.holdDown = 0;
      const next = Math.max(this.min, +(this.scale - this.step).toFixed(2));
      if (next !== this.scale) { this.scale = next; return true; }
    } else if (this.holdUp >= this.upWindows) {
      this.holdUp = 0;
      const next = Math.min(this.max, +(this.scale + this.step).toFixed(2));
      if (next !== this.scale) { this.scale = next; return true; }
    }
    return false;
  }
}
