import { describe, expect, it } from 'vitest'
import { mergeConcurrentText } from '../src/editor/merge-concurrent-text'

describe('mergeConcurrentText', () => {
  it('keeps a remote edit when the local content did not change', () => {
    expect(mergeConcurrentText('기준', '기준', '원격 수정')).toEqual({
      text: '원격 수정',
      strategy: 'remote',
    })
  })

  it('keeps a local edit when the remote content did not change', () => {
    expect(mergeConcurrentText('기준', '로컬 수정', '기준')).toEqual({
      text: '로컬 수정',
      strategy: 'local',
    })
  })

  it('preserves non-overlapping edits from both sides', () => {
    const base = '# 문서\n\n첫 문단\n\n둘째 문단'
    const local = '# 문서\n\n첫 문단 로컬 수정\n\n둘째 문단'
    const remote = '# 문서\n\n첫 문단\n\n둘째 문단 원격 수정'

    expect(mergeConcurrentText(base, local, remote)).toEqual({
      text: '# 문서\n\n첫 문단 로컬 수정\n\n둘째 문단 원격 수정',
      strategy: 'patch',
    })
  })

  it('preserves simultaneous insertions at the same position', () => {
    const merged = mergeConcurrentText('abc', 'aXbc', 'aYbc')

    expect(merged.strategy).toBe('patch')
    expect(merged.text).toContain('X')
    expect(merged.text).toContain('Y')
  })

  it('rebases typing that continued while the previous save was merging', () => {
    expect(mergeConcurrentText('aXbc', 'aXZbc', 'aXbcY')).toEqual({
      text: 'aXZbcY',
      strategy: 'patch',
    })
  })

  it('does not duplicate a local insertion when only the save response was lost', () => {
    expect(mergeConcurrentText('abc', 'aXbc', 'aXbcY')).toEqual({
      text: 'aXbcY',
      strategy: 'remote',
    })
  })

  it('does not mistake a coincidental subsequence for an applied replacement', () => {
    expect(mergeConcurrentText('ab', 'ac', 'abc')).toEqual({ text: 'ac', strategy: 'patch' })
  })

  it('uses the latest local value when the same block was fully rewritten', () => {
    expect(
      mergeConcurrentText('같은 문단', '로컬에서 완전히 다시 작성', '원격에서 완전히 다시 작성')
    ).toEqual({
      text: '로컬에서 완전히 다시 작성',
      strategy: 'local-wins',
    })
  })
})
