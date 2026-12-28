/**
 * Wait for this before turning buttons on again, when another one may come up where someone just tapped.
 * The second tap of two then does nothing, instead of something they didn't choose.
 */
export const doubleTap = () => new Promise<void>((resolve) => setTimeout(resolve, 500));
