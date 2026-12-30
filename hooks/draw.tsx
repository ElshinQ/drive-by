// What the mod draws: the pane and, in the terminal, one row for each of its own calls.
import type { Elements, RenderSurface } from 'claude-code'

import type { Here, Item } from '../types'
import { scene, textPips } from './scene'
import { age, clip, line, sorted } from './text'

type View = {
  list: readonly Item[]
  here: Here
  now: number
  surface: RenderSurface
  columns: number
  isGlance: boolean
  isClosedShown: boolean
  isElsewhereShown: boolean
  onDone: (id: string) => unknown
  onDrop: (id: string) => unknown
  onReopen: (id: string) => unknown
  onToggleClosed: () => unknown
  onToggleElsewhere: () => unknown
}

const EMPTY = 'What you ask for is logged here. Each task closes with proof.'

export function pane(els: Elements[RenderSurface], view: View) {
  const { Box, Text, Button } = els
  const { open, closed, earlier, elsewhere } = sorted(view.list, view.here)
  const isTerminal = view.surface === 'terminal'
  const own = [...open, ...closed].sort((a, b) => a.createdAt - b.createdAt)
  const tint = open.length > 0 ? 'warning' : 'success'
  const count = open.length > 0 ? `${open.length} open` : 'Nothing open'

  if (view.isGlance) {
    const newest = open[open.length - 1]
    return (
      <Box flexDirection="column">
        <Text weight="semibold" color={tint}>{count}</Text>
        {newest && <Text dimColor wrap="end">{line(newest.text, 80)}</Text>}
      </Box>
    )
  }

  // Name, age and the two buttons on one row, the ask under it.
  const card = (one: Item, isElsewhere = false) => (
    <Box
      key={`card-${one.id}`}
      flexDirection="column"
      {...(isTerminal ? {} : { borderStyle: 'round', borderColor: 'subtle', paddingX: 1, gap: 'xs' as const })}
    >
      <Box flexDirection="row" justifyContent="space-between" gap={1}>
        <Text wrap="end">
          <Text color="warning">□ </Text>
          <Text mono weight="semibold">{one.id}</Text>
          <Text dimColor>
            {'  '}{age(view.now - one.createdAt)}
            {isElsewhere && one.project ? `  ${one.project.split('/').pop()}` : ''}
          </Text>
        </Text>
        <Box flexDirection="row" gap={isTerminal ? 2 : 'xs'} flexShrink={0}>
          <Button
            key={`done-${one.id}`}
            label="Done"
            {...(isTerminal ? { plain: true as const, dimColor: true } : { variant: 'primary' as const })}
            onPress={() => view.onDone(one.id)}
          />
          <Button
            key={`drop-${one.id}`}
            label="Drop"
            {...(isTerminal ? { plain: true as const, dimColor: true } : { variant: 'secondary' as const })}
            onPress={() => view.onDrop(one.id)}
          />
        </Box>
      </Box>
      <Box paddingLeft={isTerminal ? 2 : 0}>
        <Text maxLines={3}>{isTerminal ? line(one.text, view.columns * 3) : clip(one.text, 400)}</Text>
      </Box>
    </Box>
  )

  const section = (title: string, list: readonly Item[], isElsewhere = false) => (
    <Box flexDirection="column" gap={1}>
      <Text dimColor>{title} · {list.length} open</Text>
      {[...list].reverse().map(one => card(one, isElsewhere))}
    </Box>
  )

  return (
    <Box flexDirection="column" gap={1}>
      {!isTerminal && 'Svg' in els && (
        <els.Svg
          source={scene(own)}
          alt={open.length > 0 ? `${open.length} drive-by tasks open` : 'All drive-by tasks clear'}
          isInteractive
        />
      )}
      <Box flexDirection="row" justifyContent="space-between" gap={2} paddingRight={isTerminal ? 1 : 0}>
        <Text wrap="end">
          <Text weight="semibold" color={tint}>{count}</Text>
          {closed.length > 0 && <Text dimColor> · {closed.length} closed</Text>}
        </Text>
        {isTerminal && own.length > 0 && <Text color={tint}>{textPips(own, Math.max(8, view.columns - 28))}</Text>}
      </Box>

      <Box flexDirection="column" gap={1} {...(isTerminal ? { overflowY: 'scroll' as const, paddingRight: 1 } : {})}>
        {own.length === 0 && <Text dimColor>{EMPTY}</Text>}
        {[...open].reverse().map(one => card(one))}
        {earlier.length > 0 && section('Earlier in this project', earlier)}
        {view.isElsewhereShown && elsewhere.length > 0 && section('Other projects', elsewhere, true)}
        {view.isClosedShown &&
          [...closed].reverse().map(one => (
            <Box key={`closed-${one.id}`} flexDirection="column">
              <Box flexDirection="row" justifyContent="space-between" gap={1}>
                <Text dimColor wrap="end">
                  <Text color={one.status === 'done' ? 'success' : 'inactive'}>{one.status === 'done' ? '■' : '▪'} </Text>
                  <Text mono>{one.id}</Text>
                  {'  '}<Text strikethrough={one.status === 'dropped'}>{line(one.text, view.columns)}</Text>
                </Text>
                <Box flexShrink={0}>
                  <Button key={`reopen-${one.id}`} label="Reopen" plain dimColor onPress={() => view.onReopen(one.id)} />
                </Box>
              </Box>
              {one.note && (
                <Box paddingLeft={2}>
                  <Text size="caption" dimColor maxLines={2}>{line(one.note, view.columns * 2)}</Text>
                </Box>
              )}
            </Box>
          ))}
      </Box>

      {(closed.length > 0 || elsewhere.length > 0) && (
        <Box flexDirection="row" gap={isTerminal ? 3 : 'sm'}>
          {closed.length > 0 && (
            <Button
              key="toggle-closed"
              label={view.isClosedShown ? 'Hide closed' : `Show ${closed.length} closed`}
              plain
              dimColor
              onPress={view.onToggleClosed}
            />
          )}
          {elsewhere.length > 0 && (
            <Button
              key="toggle-elsewhere"
              label={view.isElsewhereShown ? 'Hide other projects' : `Other projects (${elsewhere.length})`}
              plain
              dimColor
              onPress={view.onToggleElsewhere}
            />
          )}
        </Box>
      )}
    </Box>
  )
}

const text = (v: unknown) => (typeof v === 'string' ? v : '')

// One quiet row in place of the engine's call and result: "■ D-3 done · header.tsx:12".
export function callRow(els: Elements['terminal'], name: string, input: Record<string, unknown>, isRunning: boolean) {
  const { Box, Text } = els
  const id = text(input.id).toUpperCase()
  const texts = Array.isArray(input.texts) ? input.texts.map(text) : [text(input.text)]
  const shape = {
    close: { mark: '■', color: 'success', what: `${id} done`, why: text(input.proof) },
    drop: { mark: '▪', color: 'inactive', what: `${id} dropped`, why: text(input.reason) },
    add: { mark: '□', color: 'warning', what: 'Logged', why: texts.join('; ') },
    list: { mark: '□', color: 'inactive', what: 'Read the open tasks', why: '' },
  }[name]
  if (!shape) return undefined
  return (
    <Box flexDirection="row" gap={1}>
      <Text color={isRunning ? 'inactive' : shape.color}>{shape.mark}</Text>
      <Text dimColor wrap="end">{shape.what}{shape.why ? ` · ${line(shape.why, 400)}` : ''}</Text>
    </Box>
  )
}
