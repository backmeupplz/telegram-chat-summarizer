import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, test } from 'bun:test'
import { stripSpoilers } from '../src/spoilers'

const spoiler = (offset: number, length: number) => ({ type: 'spoiler' as const, offset, length })

describe('stripSpoilers', () => {
  test('replaces a spoiler range and keeps other entities text', () => {
    expect(stripSpoilers('the killer is Bob, ok', [{ type: 'bold', offset: 0, length: 3 }, spoiler(14, 3)])).toBe(
      'the killer is [spoiler], ok'
    )
  })

  test('uses UTF-16 offsets (emoji before the spoiler)', () => {
    // '😀' is two UTF-16 code units, so 'secret' starts at offset 3.
    expect(stripSpoilers('😀 secret end', [spoiler(3, 6)])).toBe('😀 [spoiler] end')
  })

  test('whole-message spoiler', () => {
    expect(stripSpoilers('all hidden', [spoiler(0, 10)])).toBe('[spoiler]')
  })

  test('merges overlapping and touching ranges, keeps separate ones apart', () => {
    expect(stripSpoilers('abcdefghij', [spoiler(5, 2), spoiler(1, 3), spoiler(2, 1), spoiler(4, 1), spoiler(8, 1)])).toBe(
      'a[spoiler]h[spoiler]j'
    )
  })

  test('strips only the tail from an offset, e.g. a command argument', () => {
    expect(stripSpoilers('/summary 7d about twist', [{ type: 'bot_command', offset: 0, length: 8 }, spoiler(18, 5)], 9)).toBe(
      '7d about [spoiler]'
    )
    expect(stripSpoilers('/summary ab', [spoiler(5, 5)], 9)).toBe('[spoiler]b')
  })

  test('clamps entities that run past the text', () => {
    expect(stripSpoilers('abc', [spoiler(1, 100), spoiler(5, 1)])).toBe('a[spoiler]')
  })

  test('no spoilers leaves text untouched', () => {
    expect(stripSpoilers('plain', undefined)).toBe('plain')
    expect(stripSpoilers('plain', [{ type: 'italic', offset: 0, length: 5 }])).toBe('plain')
  })
})

test('bot stores messages, captions and edits without spoiler text', () => {
  const dir = mkdtempSync(join(tmpdir(), 'chad-summary-spoilers-'))
  try {
    const url = (file: string) => JSON.stringify(pathToFileURL(join(process.cwd(), file)).href)
    const script = `
      process.env.TELEGRAM_BOT_TOKEN = '1:test'
      process.env.LLM_API_KEY = 'test-key'
      process.env.LLM_BASE_URL = 'https://example.com/v1'
      process.env.LLM_MODEL = 'test-model'
      process.env.DATABASE_PATH = ${JSON.stringify(join(dir, 'db.sqlite'))}
      const { createBot } = await import(${url('src/bot.ts')})
      const db = await import(${url('src/db.ts')})
      const bot = createBot()
      bot.botInfo = { id: 1, is_bot: true, first_name: 'b', username: 'b' }
      const chat = { id: -100123, type: 'supergroup', title: 'G' }
      const from = { id: 7, is_bot: false, first_name: 'A' }
      const msg = (id, extra) => ({ message_id: id, date: 1, chat, from, ...extra })
      let u = 0
      const send = (key, message) => bot.handleUpdate({ update_id: ++u, [key]: message })
      await send('message', msg(1, { text: '  ending: hero dies  ', entities: [{ type: 'spoiler', offset: 10, length: 10 }] }))
      await send('message', msg(2, { photo: [], caption: 'look: twist', caption_entities: [{ type: 'spoiler', offset: 6, length: 5 }] }))
      await send('message', msg(3, { text: 'plot is secret' }))
      await send('edited_message', msg(3, { text: 'plot is secret', entities: [{ type: 'spoiler', offset: 8, length: 6 }], edit_date: 2 }))
      await send('edited_message', msg(2, { photo: [], caption: 'look: twist!', caption_entities: [{ type: 'spoiler', offset: 0, length: 4 }], edit_date: 3 }))
      await send('edited_message', msg(4, { text: 'never stored' }))
      const rows = db.recentMessages({ chatId: -100123, threadId: null, limit: 10 }).map((m) => [m.telegramMessageId, m.kind, m.text])
      console.log(JSON.stringify(rows))
      db.closeDb()
    `
    const result = Bun.spawnSync({ cmd: ['bun', '--eval', script], stdout: 'pipe', stderr: 'pipe' })
    if (result.exitCode !== 0) throw new Error(new TextDecoder().decode(result.stderr))
    expect(JSON.parse(new TextDecoder().decode(result.stdout))).toEqual([
      [1, 'text', 'ending: [spoiler]'],
      [2, 'photo', '[spoiler]: twist!'],
      [3, 'text', 'plot is [spoiler]'],
    ])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
