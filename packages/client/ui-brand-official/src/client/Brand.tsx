import { BrandWordmark, FishLogo } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { SidebarBrandMarkOwnerProps } from '@deepseek-ai/dsh-client-ui-sidebar/client'
import css from './Brand.module.css'

/**
 * Render the official mark with the presentation requested by its host surface.
 * @param props - Host-supplied mark presentation.
 * @returns the official shark mark.
 */
export function OfficialBrandMark({ size }: SidebarBrandMarkOwnerProps) {
  return <FishLogo size={size} />
}

/**
 * Render the official name artwork without its independently slotted mark. Light themes set it on the
 * art's dark card, white "Deep" and cyan "sleek" as the art draws them.
 * @returns the official name wordmark.
 */
export function OfficialBrandName() {
  return <span className={css.name}><BrandWordmark includeMark={false} /></span>
}
