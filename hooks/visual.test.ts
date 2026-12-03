import { expect, test } from 'claude-code/testing'

import {
  COL,
  MAX_COMMAND_LINES,
  NARROW_COLUMNS,
  ROW,
  SAFE_COMMAND_CHARS,
  bottomLine,
  cardRows,
  commandCard,
  lastFirst,
  runnable,
  tooLong,
  windowFor,
  windowFrom,
} from './visual'
import type { CardCommand } from './visual'

const WIDTH = 647

test('卡片高度一律是一列（19px）的倍數，至少三列（按鈕疊在第 2 列，上下都要有框）', () => {
  const cases = [
    { id: 'a', command: 'make gen' },
    { id: 'b', command: 'make gen', reason: '要你跑' },
    { id: 'c', command: 'ls', status: 'done' as const, exitCode: 0, note: 'a\nb\nc', report: '回傳摘要' },
    { id: 'd', command: 'x\n'.repeat(12) },
  ]
  for (const c of cases) {
    const card = commandCard(c, 0, WIDTH)
    expect(card.height % ROW).toBe(0)
    expect(card.height / ROW).toBe(cardRows(c, WIDTH))
    expect(cardRows(c, WIDTH)).toBeGreaterThanOrEqual(3)
  }
  // 三筆都沒跑、各寫了原因：每張 3 列，加頁首剛好 10 列
  expect(cardRows({ id: 'a', command: 'git push origin feat-login', reason: '要你推' }, WIDTH)).toBe(3)
})

/**
 * 每種狀態最高的底下那列：折成好幾行的原因、沒寫原因、執行中、輸出頭尾 4 行、要終端機的說明。
 * 12-03 以前這裡只量一張「7 行指令＋4 行結果」的卡；把指令上限調大，這條照樣綠、卡片卻超出視窗。
 */
function everyStatus(command: string): CardCommand[] {
  const four = '第 1 秒\n⋯ 略過 17 行\n第 19 秒\n第 20 秒'
  return [
    { id: 'i', command, reason: '要你推' },
    { id: 'r', command, reason: '這一段原因寫得很長很長，'.repeat(8) },
    { id: 'u', command },
    { id: 'g', command, status: 'running', progress: 'remote: Counting objects' },
    { id: 'd', command, status: 'done', exitCode: 0, note: four, report: '回傳摘要' },
    { id: 'f', command, status: 'failed', exitCode: 1, note: four, report: '回傳摘要' },
    { id: 's', command, status: 'stopped', note: four },
    { id: 't', command, status: 'terminal', note: '這行需要你輸入（密碼或確認），這裡沒有地方打字：按「複製」到終端機跑' },
  ]
}

test('不管指令多長、在什麼狀態，整張卡都放得進視窗（12 列減頁首）；量的和畫的一樣高', () => {
  for (const n of [1, 2, 7, MAX_COMMAND_LINES - 1, MAX_COMMAND_LINES, MAX_COMMAND_LINES + 1, 40]) {
    const command = Array.from({ length: n }, (_, i) => `echo ${i}`).join('\n')
    for (const c of everyStatus(command)) {
      const card = commandCard(c, 0, WIDTH)
      const shown = [...card.source.matchAll(/>echo \d+<\/text>/g)].length
      const hidden = Number(/還有 (\d+) 行沒顯示/.exec(card.source)?.[1] ?? 0)

      expect(cardRows(c, WIDTH)).toBeLessThanOrEqual(11)
      expect(card.height / ROW).toBe(cardRows(c, WIDTH))
      // 上限內一行都不少；更長的，畫出來的加上「還有幾行」剛好是全部
      expect(shown + hidden).toBe(n)
      expect(hidden > 0).toBe(n > MAX_COMMAND_LINES)
    }
  }
})

test('底下那列：沒跑是原因，沒寫原因就明講', () => {
  expect(bottomLine({ id: 'a', command: 'x', reason: '要你推' }, WIDTH)).toMatchObject({ label: '原因', body: '要你推' })
  expect(bottomLine({ id: 'a', command: 'x' }, WIDTH)).toMatchObject({ label: '原因', dim: true })
  expect(bottomLine({ id: 'a', command: 'x', status: 'failed', exitCode: 2, note: 'boom' }, WIDTH).label).toBe('exit 2')
  // 按了停止的不是「沒跑成」
  expect(bottomLine({ id: 'a', command: 'x', status: 'stopped', note: '第 6 秒' }, WIDTH)).toMatchObject({ label: '已停止', body: '第 6 秒' })
  expect(runnable({ id: 'a', command: 'x', status: 'stopped' })).toBe(true)
})

test('能執行的都給按：再長也給（只畫開頭、底下說全文去哪看）；只有要終端機的只留複製', () => {
  const huge = 'x\n'.repeat(40)
  for (const c of everyStatus(huge)) {
    expect(runnable(c)).toBe(c.status !== 'terminal')
  }
  expect(bottomLine({ id: 'a', command: huge, reason: '要你跑' }, WIDTH).body).toContain('看全文')
  expect(bottomLine({ id: 'a', command: 'ls', reason: '要你跑' }, WIDTH).body).toBe('要你跑')
})

// 12-03：一行 432 字元、說明帶中文的 git push。舊版在 82 欄寬折成 9 行，拿掉執行鈕
const PUSH_WITH_MR =
  'git -C /home/someone/projects/workspace/server/.claude/worktrees/release-ci-port push origin hotfix/release-ci -o merge_request.create -o merge_request.target=release/v0.7.0-6 -o merge_request.remove_source_branch -o merge_request.label=branch -o merge_request.description="把發版分支 CI 搬進 release/v0.7.0-6（cherry-pick 自 main e451db97）。貼 branch 標籤在 dev 開分支環境，驗兩顆修正：a060552e 遠征通關後同步、97be3a8a 商店取消後重買。🤖 Generated with Claude Code"'

test('12-03 那一行：82 欄寬（WIDTH）整段畫得出來，一個字都不少', () => {
  const card = commandCard({ id: 'a', command: PUSH_WITH_MR, reason: '要你推' }, 0, WIDTH)
  expect(tooLong({ id: 'a', command: PUSH_WITH_MR }, WIDTH)).toBe(false)
  expect(card.source).not.toContain('沒顯示')
  expect(card.source).toContain('Claude Code&quot;')
})

/**
 * 寫給 Claude 的長度（register.tsx 的 GUIDE）要和卡片量的一致：這麼長的一行，帶子窄到 NARROW_COLUMNS 欄也畫得完。
 * 用最浪費版面的寫法量：長路徑開頭（比一行長、要硬切），後面接不能從中間拆的選項，或整段中文說明（一個字佔兩格）。
 */
test('寫給 Claude 的字元數：最難折的寫法，在最窄的帶子也整段畫得出來', () => {
  const head = 'git -C /home/someone/projects/workspace/server/.claude/worktrees/release-ci-port push origin hotfix/release-ci'
  const pad = (tail: string): string => {
    let command = head
    while ([...command].length < SAFE_COMMAND_CHARS) command += tail
    return [...command].slice(0, SAFE_COMMAND_CHARS).join('')
  }
  const width = Math.max(320, Math.floor(NARROW_COLUMNS * COL))
  const tails = [' -o merge_request.remove_source_branch', ' -o merge_request.description="把發版分支搬進來，驗兩顆修正"', ' 把發版分支搬進來驗兩顆修正把發版分支搬進來驗兩顆修正']
  for (const command of tails.map(pad)) {
    expect([...command].length).toBe(SAFE_COMMAND_CHARS)
    expect(tooLong({ id: 'a', command }, width)).toBe(false)
    // 對照：兩倍長就畫不完，證明這條量得到差別
    expect(tooLong({ id: 'a', command: `${command} ${command}` }, width)).toBe(true)
  }
})

test('執行中的卡會動，alt 把指令、原因、回傳都講完', () => {
  const running = commandCard({ id: 'a', command: 'make gen', status: 'running', progress: 'protoc …' }, 1, WIDTH)
  expect(running.animated).toBe(true)
  expect(running.alt).toContain('第 2 筆指令：make gen')

  const done = commandCard({ id: 'a', command: 'ls', reason: 'r', status: 'done', note: 'ok', report: '回傳摘要' }, 0, WIDTH)
  expect(done.animated).toBe(false)
  expect(done.alt).toContain('帶給 Claude：回傳摘要')
})

test('視窗挑卡：放得下全放，放不下以新的那張為準、只放整張', () => {
  expect(windowFor([3, 3, 3], 11, 2)).toEqual({ first: 0, last: 2, above: 0, below: 0 })
  expect(windowFor([5, 4, 3], 11, 2)).toEqual({ first: 1, last: 2, above: 1, below: 0 })
  expect(windowFor([5, 4, 3], 11, 0)).toEqual({ first: 0, last: 1, above: 0, below: 1 })
  expect(windowFrom([5, 4, 3], 11, 0)).toEqual({ first: 0, last: 1, above: 0, below: 1 })
  expect(lastFirst([5, 4, 3], 11)).toBe(1)
})
