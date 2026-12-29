import { afterEach, expect, it } from 'vitest'
import { getLesson } from '../src/lessons/load'
import { buildLearningUnits } from '../src/curriculum/topic'
import { primerExercises } from '../src/practice/primer'
import { clearProgress, primerUnitId, setUnitDone } from '../src/progress'
import { blendedPercent } from '../src/screens/Index'

afterEach(clearProgress)

it('requires every current lesson and practice checkmark for a full ring', () => {
  const lesson = getLesson('reading-primer')
  if (!lesson) throw new Error('Missing primer')
  const percent = () => blendedPercent('reading-primer')
  setUnitDone(primerUnitId('l1', 'retired-unit'), true)
  expect(percent()).toBe(0)
  for (const unit of buildLearningUnits(lesson).learning) {
    setUnitDone(primerUnitId(unit.page, unit.id), true)
  }
  expect(percent()).toBeLessThan(100)
  for (const exercise of primerExercises) {
    setUnitDone(primerUnitId('practice', exercise.directory), true)
  }
  expect(percent()).toBe(100)
  setUnitDone(primerUnitId('practice', primerExercises[0].directory), false)
  expect(percent()).toBeLessThan(100)
})
