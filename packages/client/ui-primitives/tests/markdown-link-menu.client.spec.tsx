// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MarkdownDelegateProvider } from '../src/index.ts'
import type { MarkdownLabels } from '../src/index.ts'
import { markdownLabels } from './labels.client.ts'
import { MarkdownText } from './markdown-test-components.tsx'

const labels: MarkdownLabels = {
  ...markdownLabels,
  links: {
    open: 'Open link', openInBrowser: 'Open in system browser', copyAddress: 'Copy link address',
    openFile: 'Open file', copyPath: 'Copy path', copy: 'Copy',
  },
}

const writeText = vi.fn(async (_text: string) => undefined)
const clipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard')

beforeEach(() => {
  writeText.mockClear()
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
})

afterEach(() => {
  window.getSelection()?.removeAllRanges()
  cleanup()
  if (clipboard === undefined) Reflect.deleteProperty(navigator, 'clipboard')
  else Object.defineProperty(navigator, 'clipboard', clipboard)
})

function rows(view: ReturnType<typeof render>): string[] {
  return view.queryAllByRole('menuitem').map(row => row.textContent)
}

async function choose(view: ReturnType<typeof render>, label: string): Promise<void> {
  await act(async () => { fireEvent.click(view.getByRole('menuitem', { name: label })) })
}

describe('Markdown link menu', () => {
  it('opens, opens in the system browser and copies a web link', async () => {
    const openExternalLink = vi.fn()
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    const view = render(
      <MarkdownDelegateProvider openExternalLink={openExternalLink}>
        <MarkdownText text="[site](https://example.com/a?b=1)" labels={labels} />
      </MarkdownDelegateProvider>,
    )
    const link = view.getByRole('link', { name: 'site' })
    expect(fireEvent.contextMenu(link)).toBe(false)
    expect(rows(view)).toEqual(['Open link', 'Open in system browser', 'Copy link address'])
    await choose(view, 'Open link')
    expect(openExternalLink).toHaveBeenCalledExactlyOnceWith('https://example.com/a?b=1')
    expect(rows(view)).toEqual([])
    fireEvent.contextMenu(link)
    await choose(view, 'Open in system browser')
    expect(open).toHaveBeenCalledExactlyOnceWith('https://example.com/a?b=1', '_blank', 'noopener,noreferrer')
    fireEvent.contextMenu(link)
    await choose(view, 'Copy link address')
    expect(writeText).toHaveBeenCalledExactlyOnceWith('https://example.com/a?b=1')
    // Choosing a row never also follows the link.
    expect(openExternalLink).toHaveBeenCalledTimes(1)
    open.mockRestore()
  })

  it('leaves out Open link when a click has no harness handler', () => {
    const view = render(<MarkdownText text="[site](https://example.com/)" labels={labels} />)
    fireEvent.contextMenu(view.getByRole('link', { name: 'site' }))
    expect(rows(view)).toEqual(['Open in system browser', 'Copy link address'])
  })

  it('opens a file link and copies its full path', async () => {
    const openFile = vi.fn()
    const view = render(
      <MarkdownDelegateProvider openFile={openFile} filePath={path => `G:/work/${path}`}>
        <MarkdownText text="[source](src/index.ts#L24)" labels={labels} />
      </MarkdownDelegateProvider>,
    )
    const link = view.getByRole('button', { name: 'source' })
    expect(fireEvent.contextMenu(link)).toBe(false)
    expect(rows(view)).toEqual(['Open file', 'Copy path'])
    await choose(view, 'Copy path')
    expect(writeText).toHaveBeenCalledExactlyOnceWith('G:/work/src/index.ts')
    fireEvent.contextMenu(link)
    await choose(view, 'Open file')
    expect(openFile).toHaveBeenCalledExactlyOnceWith('src/index.ts', { line: 24 })
  })

  it('opens a file mention and copies its full path', async () => {
    const openMention = vi.fn()
    const view = render(
      <MarkdownText
        text="see `index.ts`"
        labels={labels}
        fileMentions={{ resolve: value => ({ open: openMention, label: value, title: 'G:/work/src/index.ts' }) }}
      />,
    )
    fireEvent.contextMenu(view.getByRole('button', { name: 'index.ts' }))
    await choose(view, 'Copy path')
    expect(writeText).toHaveBeenCalledExactlyOnceWith('G:/work/src/index.ts')
    fireEvent.contextMenu(view.getByRole('button', { name: 'index.ts' }))
    await choose(view, 'Open file')
    expect(openMention).toHaveBeenCalledTimes(1)
  })

  it('copies a relative file mention as its full workspace path', async () => {
    const view = render(
      <MarkdownDelegateProvider filePath={path => `G:/work/${path}`}>
        <MarkdownText
          text="see `index.ts`"
          labels={labels}
          fileMentions={{ resolve: value => ({ open: vi.fn(), label: value, title: 'src/index.ts' }) }}
        />
      </MarkdownDelegateProvider>,
    )
    fireEvent.contextMenu(view.getByRole('button', { name: 'index.ts' }))
    await choose(view, 'Copy path')
    expect(writeText).toHaveBeenCalledExactlyOnceWith('G:/work/src/index.ts')
  })

  it('offers Copy for a selection on links, file links and mentions', async () => {
    const view = render(
      <MarkdownDelegateProvider openFile={vi.fn()} openExternalLink={vi.fn()}>
        <MarkdownText
          text="read [site](https://example.com/) and [source](src/a.ts) and `b.ts`"
          labels={labels}
          fileMentions={{ resolve: value => ({ open: vi.fn(), label: value, title: value }) }}
        />
      </MarkdownDelegateProvider>,
    )
    const selection = window.getSelection()
    if (selection === null) throw new Error('jsdom has no selection')
    selection.selectAllChildren(view.container)
    const selected = selection.toString()
    expect(selected).toContain('site')
    for (const target of [
      view.getByRole('link', { name: 'site' }),
      view.getByRole('button', { name: 'source' }),
      view.getByRole('button', { name: 'b.ts' }),
    ]) {
      // Using the menu collapses jsdom's selection; select again for each target.
      selection.selectAllChildren(view.container)
      writeText.mockClear()
      fireEvent.contextMenu(target)
      expect(rows(view)[0]).toBe('Copy')
      await choose(view, 'Copy')
      expect(writeText).toHaveBeenCalledExactlyOnceWith(selected)
    }
    selection.removeAllRanges()
    fireEvent.contextMenu(view.getByRole('link', { name: 'site' }))
    expect(rows(view)).toEqual(['Open link', 'Open in system browser', 'Copy link address'])
  })

  it('keeps the host menu without link labels, and on other schemes', () => {
    const view = render(
      <MarkdownText text="[site](https://example.com/) [mail](mailto:someone@example.com)" />,
    )
    expect(fireEvent.contextMenu(view.getByRole('link', { name: 'site' }))).toBe(true)
    view.rerender(<MarkdownText text="[mail](mailto:someone@example.com)" labels={labels} />)
    expect(fireEvent.contextMenu(view.getByRole('link', { name: 'mail' }))).toBe(true)
    expect(rows(view)).toEqual([])
  })
})
