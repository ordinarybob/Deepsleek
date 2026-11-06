/** Right-click menu for a link or file reference in rendered Markdown. */
import { useState } from 'react'
import type { MouseEvent, ReactNode } from 'react'
import { Menu } from '../Menu.tsx'

/** One row of the menu and what it does. */
export interface LinkMenuAction {
  readonly id: string
  readonly label: string
  readonly run: () => void
}

/** Where the pointer opened the menu, and its rows. */
interface OpenLinkMenu {
  readonly x: number
  readonly y: number
  readonly actions: readonly LinkMenuAction[]
}

/**
 * A right-click menu drawn at the pointer. Render `menu` beside the element,
 * not inside it: the rows' events bubble through the React tree, and inside a
 * link a click on a row would also follow the link.
 * @returns `open`, for the element's `onContextMenu`, taking the rows to show
 * (none keeps the host's own menu); and `menu`, the open menu or nothing.
 */
export function useLinkMenu(): {
  readonly open: (event: MouseEvent, actions: readonly LinkMenuAction[]) => void
  readonly menu: ReactNode
} {
  const [state, setState] = useState<OpenLinkMenu | undefined>(undefined)
  const open = (event: MouseEvent, actions: readonly LinkMenuAction[]): void => {
    if (actions.length === 0) return
    event.preventDefault()
    event.stopPropagation()
    setState({ x: event.clientX, y: event.clientY, actions })
  }
  const menu = state === undefined ? null : (
    <Menu
      open
      portal
      autoFocus
      anchor={null}
      getAnchorRect={() => new DOMRect(state.x, state.y, 0, 0)}
      items={state.actions.map(action => ({ id: action.id, label: action.label }))}
      onSelect={(id) => {
        setState(undefined)
        state.actions.find(action => action.id === id)?.run()
      }}
      onClose={() => { setState(undefined) }}
    />
  )
  return { open, menu }
}
