import { logger } from '../../shared/logger';

/** Programmatically toggle YouTube's CC button off if it's currently on. */
export function disableNativeCC(): void {
  const ccButton = document.querySelector<HTMLButtonElement>('.ytp-subtitles-button');
  if (!ccButton) {
    logger.warn('cc-killer', 'CC button not found');
    return;
  }
  // aria-pressed="true" means CC is currently ON.
  if (ccButton.getAttribute('aria-pressed') === 'true') {
    ccButton.click();
    logger.info('cc-killer', 'disabled native CC');
  }
}
