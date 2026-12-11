import type { MessageEntity } from 'grammy/types'

export const SPOILER_PLACEHOLDER = '[spoiler]'

// Replaces every spoiler range with a placeholder so hidden text never reaches the DB or the LLM.
// Entity offsets are UTF-16 code units, which is exactly what JS string indices are.
// `from` returns only the tail starting there (a command's argument) with its spoilers stripped.
export function stripSpoilers(fullText: string, entities: readonly MessageEntity[] | undefined, from = 0) {
  const text = fullText.slice(from)
  const ranges = (entities ?? [])
    .filter((entity) => entity.type === 'spoiler')
    .map((entity) => [Math.max(0, entity.offset - from), Math.min(text.length, entity.offset - from + entity.length)])
    .filter(([start, end]) => end > start)
    .sort((a, b) => a[0] - b[0])

  let result = ''
  let cursor = -1 // end of the last spoiler written; -1 before the first
  for (const [start, end] of ranges) {
    // Overlapping or touching ranges merge into the placeholder already written.
    if (start > cursor) {
      result += text.slice(Math.max(cursor, 0), start) + SPOILER_PLACEHOLDER
    }
    cursor = Math.max(cursor, end)
  }
  return result + text.slice(Math.max(cursor, 0))
}
