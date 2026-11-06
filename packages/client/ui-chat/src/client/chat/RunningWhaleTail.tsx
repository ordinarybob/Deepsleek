/** Animated shark-fin mask and static SVG fallback for the running Chat status (the fin of the Deepsleek shark). */
import css from './ChatView.module.css'

const REST_PATH = 'M3.58 12.2C3.72 11.86 4.26 10.74 4.44 10.14C4.62 9.54 4.69 9.28 4.65 8.6C4.61 7.92 4.38 6.87 4.21 6.04C4.04 5.21 3.71 4.01 3.61 3.6C3.73 3.63 3.86 3.55 4.36 3.75C4.86 3.95 5.82 4.28 6.63 4.81C7.44 5.34 8.45 6.21 9.22 6.94C9.99 7.67 10.6 8.33 11.23 9.21C11.86 10.09 12.72 11.7 13.02 12.2M0.8 12.64L1.2 12.74L1.6 12.72L2 12.59L2.4 12.37L2.8 12.11L3.2 11.88L3.6 11.71L4 11.65L4.4 11.71L4.8 11.88L5.2 12.11L5.6 12.37L6 12.59L6.4 12.72L6.8 12.74L7.2 12.64L7.6 12.45L8 12.2L8.4 11.95L8.8 11.76L9.2 11.66L9.6 11.68L10 11.81L10.4 12.03L10.8 12.29L11.2 12.52L11.6 12.69L12 12.75L12.4 12.69L12.8 12.52L13.2 12.29L13.6 12.03L14 11.81L14.4 11.68L14.8 11.66L15.2 11.76'

/**
 * Render the decorative running icon; the APNG asset owns its animation timing.
 * @returns mask and static SVG selected by browser capabilities and accessibility preferences.
 */
export function RunningWhaleTail() {
  return (
    <span className={css.runningIcon} aria-hidden="true">
      <span className={css.runningWhaleAnimated} />
      <svg className={css.runningWhaleStill} width="100%" height="100%" viewBox="0 0 16 16" fill="none">
        <path d={REST_PATH} stroke="currentColor" strokeWidth={1} strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  )
}
