import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import PracticeLab from '../src/components/PracticeLab'
import { LAB_DISABLED, labRecipeFor, labTerminalNote } from '../src/practice/lab-recipes'
import { raiiFiles } from '../src/practice/raii'
import { compileArguments, validateSubmission } from '../dev/practice-lab/runner'
import { clearDrafts, draftKey, loadDraft, saveDraft } from '../src/practice/lab-drafts'

describe('labRecipeFor', () => {
  it('defaults to the single starter file', () => {
    expect(labRecipeFor('primer', 'repair-shop')).toEqual({
      files: ['practice/primer/repair-shop/starter.cpp'],
      compile: ['practice/primer/repair-shop/starter.cpp'],
    })
  })

  it('disables the creation-based cmake exercise', () => {
    expect(LAB_DISABLED.has('project-engineering/cmake-build')).toBe(true)
    expect(labRecipeFor('project-engineering', 'cmake-build')).toBeNull()
  })

  it('ships the raii support headers and the README include path', () => {
    const recipe = labRecipeFor('raii', 'guard-basics')
    expect(recipe?.files).toEqual([
      'practice/raii/guard-basics/starter.cpp',
      'practice/raii/support/checks.hpp',
      'practice/raii/support/fake_resource.hpp',
    ])
    expect(recipe?.compile).toEqual(['practice/raii/guard-basics/starter.cpp'])
    expect(recipe?.flags).toEqual(['-I', 'practice/raii/support'])
  })

  it('compiles the multi-file headers sets together and keeps them editable', () => {
    const recipe = labRecipeFor('headers', 'split-project')
    expect(recipe?.compile).toEqual([
      'practice/headers/split-project/calc.cpp',
      'practice/headers/split-project/starter.cpp',
    ])
    expect(recipe?.editable).toHaveLength(3)
  })

  it('compiles the link-error starter alone so the link defect stays visible', () => {
    const recipe = labRecipeFor('headers', 'link-error')
    // Joining calc.cpp would define parcels::fee_for and mask the exercise.
    expect(recipe?.compile).toEqual(['practice/headers/link-error/starter.cpp'])
    expect(recipe?.files).toHaveLength(3)
    expect(recipe?.editable).toHaveLength(3)
  })

  it('adds the flags the exercise READMEs use', () => {
    expect(labRecipeFor('threads', 'locked-total')?.flags).toEqual(['-pthread'])
    expect(labRecipeFor('project-engineering', 'debug-trace')?.flags).toEqual(['-g'])
    expect(labRecipeFor('project-engineering', 'sanitizer-sweep')?.flags).toEqual([
      '-fsanitize=address,undefined',
    ])
  })

  it('keeps a terminal-step note only on the cards that need one', () => {
    expect(labTerminalNote('primer', 'repair-shop')).toContain('terminal')
    expect(labTerminalNote('project-engineering', 'change-request')).toContain('terminal')
    expect(labTerminalNote('project-engineering', 'debug-trace')).toContain('terminal')
    expect(labTerminalNote('raii', 'guard-basics')).toBeNull()
  })
})

describe('validateSubmission', () => {
  const recipe = {
    files: ['practice/threads/report/starter.cpp'],
    compile: ['practice/threads/report/starter.cpp'],
  }

  it('accepts an exact submission', () => {
    expect(
      validateSubmission(recipe, { 'practice/threads/report/starter.cpp': 'int main() {}' }),
    ).toBeNull()
  })

  it('rejects extra files', () => {
    expect(
      validateSubmission(recipe, {
        'practice/threads/report/starter.cpp': '',
        'practice/threads/report/extra.cpp': '',
      }),
    ).toMatch(/unexpected/)
  })

  it('rejects missing files', () => {
    expect(validateSubmission(recipe, {})).toMatch(/missing/)
  })

  it('rejects traversal and absolute paths', () => {
    const traversal = {
      files: ['practice/../escape.cpp'],
      compile: ['practice/../escape.cpp'],
    }
    expect(validateSubmission(traversal, { 'practice/../escape.cpp': '' })).toMatch(/unsupported/)
    const absolute = { files: ['/etc/hosts'], compile: ['/etc/hosts'] }
    expect(validateSubmission(absolute, { '/etc/hosts': '' })).toMatch(/unsupported/)
  })

  it('rejects an oversized submission', () => {
    const big = { files: ['practice/big/main.cpp'], compile: ['practice/big/main.cpp'] }
    expect(validateSubmission(big, { 'practice/big/main.cpp': 'x'.repeat(1024 * 1024 + 1) })).toMatch(
      /too large/,
    )
  })
})

describe('compileArguments', () => {
  it('keeps the standard flag order and appends recipe flags before sources', () => {
    const recipe = {
      files: ['practice/threads/report/starter.cpp'],
      compile: ['practice/threads/report/starter.cpp'],
      flags: ['-pthread'],
    }
    expect(compileArguments(recipe, '/tmp/x/a.out')).toEqual([
      '-std=c++20',
      '-Wall',
      '-Wextra',
      '-Wpedantic',
      '-pthread',
      'practice/threads/report/starter.cpp',
      '-o',
      '/tmp/x/a.out',
    ])
  })
})

function memoryStorage(): Storage {
  const map = new Map<string, string>()
  return {
    get length(): number {
      return map.size
    },
    clear: () => {
      map.clear()
    },
    getItem: (key: string) => map.get(key) ?? null,
    key: (index: number) => [...map.keys()][index] ?? null,
    removeItem: (key: string) => {
      map.delete(key)
    },
    setItem: (key: string, value: string) => {
      map.set(key, String(value))
    },
  }
}

describe('draft storage', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('round-trips drafts and clears one exercise at a time', () => {
    vi.stubGlobal('window', { localStorage: memoryStorage() })
    const guardStarter = 'practice/raii/guard-basics/starter.cpp'
    const acquireStarter = 'practice/raii/acquire-fail/starter.cpp'
    expect(loadDraft('raii', 'guard-basics', guardStarter)).toBeNull()
    saveDraft('raii', 'guard-basics', guardStarter, 'int x;')
    saveDraft('raii', 'acquire-fail', acquireStarter, 'int y;')
    expect(loadDraft('raii', 'guard-basics', guardStarter)).toBe('int x;')
    clearDrafts('raii', 'guard-basics')
    expect(loadDraft('raii', 'guard-basics', guardStarter)).toBeNull()
    expect(loadDraft('raii', 'acquire-fail', acquireStarter)).toBe('int y;')
  })

  it('builds the documented key shape', () => {
    expect(draftKey('raii', 'guard-basics', 'practice/raii/guard-basics/starter.cpp')).toBe(
      'raii/guard-basics/practice/raii/guard-basics/starter.cpp',
    )
  })

  it('degrades to null and no-ops when storage is blocked', () => {
    vi.stubGlobal('window', {
      get localStorage(): Storage {
        throw new Error('storage blocked')
      },
    })
    expect(loadDraft('raii', 'guard-basics', 'x')).toBeNull()
    expect(() => saveDraft('raii', 'guard-basics', 'x', 'y')).not.toThrow()
    expect(() => clearDrafts('raii', 'guard-basics')).not.toThrow()
  })
})

describe('PracticeLab hosted vs dev rendering', () => {
  it('shows an immediate local setup message when the local runner is unavailable', () => {
    const html = renderToStaticMarkup(
      createElement(PracticeLab, {
        topic: 'raii',
        exerciseDirectory: 'guard-basics',
        title: 'Guard basics',
        files: raiiFiles,
        localRunnerAvailable: false,
      }),
    )
    expect(html).toContain('In-browser Compile &amp; Run is available only when running the local dev server')
    expect(html).toContain('npm run dev')
    expect(html).not.toContain('Practice lab — run')
    expect(html).not.toContain('Checking the local lab')
  })

  it('renders the interactive lab summary when the local runner is available', () => {
    const html = renderToStaticMarkup(
      createElement(PracticeLab, {
        topic: 'raii',
        exerciseDirectory: 'guard-basics',
        title: 'Guard basics',
        files: raiiFiles,
        localRunnerAvailable: true,
      }),
    )
    expect(html).toContain('Practice lab — run “Guard basics” here')
  })
})
