import type { ListeningCueView } from '@lifeos/learning';

export interface ListeningPlayerOptions {
  onAdvance: () => Promise<void>;
  onChange?: () => void;
  createAudio?: () => HTMLAudioElement;
  setTimeoutFn?: (handler: () => void, timeout: number) => ReturnType<typeof setTimeout>;
  clearTimeoutFn?: (id: ReturnType<typeof setTimeout>) => void;
}

export interface ListeningPlayerState {
  cue: ListeningCueView | null;
  autoPlay: boolean;
  playing: boolean;
  repeatLeft: number;
  error: string;
}

type TimerId = ReturnType<typeof setTimeout>;

/**
 * Drives one cue at a time: play, repeat inside the cue, wait, then ask the
 * app to advance. The audio element lives outside the DOM so a full page
 * re-render never interrupts playback.
 */
export class ListeningPlayer {
  private readonly audio: HTMLAudioElement;
  private readonly onAdvance: () => Promise<void>;
  private readonly onChange: () => void;
  private readonly setTimer: (handler: () => void, timeout: number) => TimerId;
  private readonly clearTimerFn: (id: TimerId) => void;
  private cue: ListeningCueView | null = null;
  private repeatLeft = 1;
  private timer: TimerId | null = null;
  private autoPlay = false;
  private error = '';

  constructor(options: ListeningPlayerOptions) {
    this.onAdvance = options.onAdvance;
    this.onChange = options.onChange ?? (() => undefined);
    this.setTimer = options.setTimeoutFn ?? ((handler, timeout) => setTimeout(handler, timeout));
    this.clearTimerFn = options.clearTimeoutFn ?? ((id) => clearTimeout(id));
    this.audio = options.createAudio ? options.createAudio() : new Audio();
    this.audio.preload = 'auto';
    this.audio.addEventListener('ended', () => this.handleEnded());
    this.audio.addEventListener('play', () => this.notify());
    this.audio.addEventListener('pause', () => this.notify());
    this.audio.addEventListener('error', () => {
      this.error = '音频加载失败。点一下这段再试，或者先休息。';
      this.autoPlay = false;
      this.clearTimer();
      this.notify();
    });
  }

  setCue(cue: ListeningCueView | null, autoPlay = this.autoPlay): void {
    const same = cue?.id === this.cue?.id && cue?.audioSrc === this.cue?.audioSrc;
    if (same) {
      if (autoPlay && !this.autoPlay) {
        this.autoPlay = true;
        void this.playCurrent();
      } else if (!autoPlay) {
        this.autoPlay = false;
      }
      return;
    }

    this.clearTimer();
    this.audio.pause();
    this.cue = cue;
    this.repeatLeft = cue?.repeat ?? 1;
    this.error = '';
    this.autoPlay = autoPlay && Boolean(cue);
    if (!cue) {
      this.audio.removeAttribute('src');
      this.audio.load();
      this.notify();
      return;
    }
    this.audio.src = cue.audioSrc;
    this.audio.load();
    if (this.autoPlay) void this.playCurrent();
    this.notify();
  }

  play(): void {
    if (!this.cue) return;
    this.autoPlay = true;
    this.error = '';
    if (this.audio.ended) {
      this.repeatLeft = this.cue.repeat ?? 1;
      this.audio.currentTime = 0;
    }
    void this.playCurrent();
  }

  pause(): void {
    this.autoPlay = false;
    this.clearTimer();
    this.audio.pause();
    this.notify();
  }

  replay(): void {
    if (!this.cue) return;
    this.clearTimer();
    this.audio.pause();
    this.audio.currentTime = 0;
    this.repeatLeft = this.cue.repeat ?? 1;
    this.autoPlay = true;
    this.error = '';
    void this.playCurrent();
    this.notify();
  }

  async next(): Promise<void> {
    this.clearTimer();
    this.audio.pause();
    await this.advance();
  }

  stop(): void {
    this.autoPlay = false;
    this.clearTimer();
    this.audio.pause();
    this.cue = null;
    this.repeatLeft = 1;
    this.error = '';
    this.notify();
  }

  getState(): ListeningPlayerState {
    return {
      cue: this.cue,
      autoPlay: this.autoPlay,
      playing: this.autoPlay && !this.audio.paused && !this.audio.ended,
      repeatLeft: this.repeatLeft,
      error: this.error
    };
  }

  private async playCurrent(): Promise<void> {
    if (!this.cue) return;
    try {
      await this.audio.play();
      this.notify();
    } catch (error) {
      this.autoPlay = false;
      this.error =
        error instanceof Error && error.name === 'NotAllowedError'
          ? '浏览器暂时不让自动播放，点一下播放键就好。'
          : '这段音频暂时放不出来。点一下重试，或者先休息。';
      this.notify();
    }
  }

  private handleEnded(): void {
    if (!this.autoPlay || !this.cue) return;
    const pauseAfterMs = this.cue.pauseAfterMs ?? 0;
    if (this.repeatLeft > 1) {
      this.repeatLeft -= 1;
      this.timer = this.setTimer(() => {
        this.timer = null;
        if (!this.autoPlay || !this.cue) return;
        this.audio.currentTime = 0;
        void this.playCurrent();
        this.notify();
      }, pauseAfterMs);
      this.notify();
      return;
    }
    this.timer = this.setTimer(() => {
      this.timer = null;
      if (!this.autoPlay || !this.cue) return;
      void this.advance();
    }, pauseAfterMs);
  }

  private async advance(): Promise<void> {
    if (!this.cue) return;
    try {
      await this.onAdvance();
    } catch (error) {
      this.autoPlay = false;
      this.error = error instanceof Error ? error.message : String(error);
      this.notify();
    }
  }

  private clearTimer(): void {
    if (this.timer === null) return;
    this.clearTimerFn(this.timer);
    this.timer = null;
  }

  private notify(): void {
    this.onChange();
  }
}
