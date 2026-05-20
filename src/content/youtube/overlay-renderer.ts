import type { TranslatedCue } from './rolling-translator';
import type { Settings } from '../../shared/settings-schema';

export class OverlayRenderer {
  private container: HTMLDivElement | null = null;
  private originalEl: HTMLDivElement | null = null;
  private translationEl: HTMLDivElement | null = null;
  private style: Settings['subtitleStyle'];

  constructor(style: Settings['subtitleStyle']) {
    this.style = style;
  }

  mount(videoContainer: HTMLElement): void {
    if (this.container) return;
    this.container = document.createElement('div');
    this.container.className = 'tt-subtitle-overlay';
    this.container.dataset.position = this.style.position;
    this.container.dataset.fontsize = this.style.fontSize;

    this.originalEl = document.createElement('div');
    this.originalEl.className = 'tt-sub-original';
    if (!this.style.showOriginal) this.originalEl.style.display = 'none';

    this.translationEl = document.createElement('div');
    this.translationEl.className = 'tt-sub-translation';

    this.container.appendChild(this.originalEl);
    this.container.appendChild(this.translationEl);
    videoContainer.appendChild(this.container);

    // Move into the fullscreen element when entering fullscreen.
    document.addEventListener('fullscreenchange', this.handleFullscreen);
  }

  private handleFullscreen = () => {
    if (!this.container) return;
    const fsEl = document.fullscreenElement as HTMLElement | null;
    if (fsEl && !fsEl.contains(this.container)) {
      fsEl.appendChild(this.container);
    }
  };

  update(cue: TranslatedCue | undefined): void {
    if (!this.container || !this.originalEl || !this.translationEl) return;
    if (!cue) {
      this.originalEl.textContent = '';
      this.translationEl.textContent = '';
      this.container.style.opacity = '0';
      return;
    }
    this.originalEl.textContent = cue.text;
    this.translationEl.textContent = cue.translation || '…';
    this.container.style.opacity = '1';
  }

  updateStyle(style: Settings['subtitleStyle']): void {
    this.style = style;
    if (this.container) {
      this.container.dataset.position = style.position;
      this.container.dataset.fontsize = style.fontSize;
    }
    if (this.originalEl) this.originalEl.style.display = style.showOriginal ? '' : 'none';
  }

  unmount(): void {
    document.removeEventListener('fullscreenchange', this.handleFullscreen);
    this.container?.remove();
    this.container = null;
    this.originalEl = null;
    this.translationEl = null;
  }
}
