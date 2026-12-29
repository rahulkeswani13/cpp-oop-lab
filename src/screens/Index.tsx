import { Link } from 'react-router-dom'
import { getLesson } from '../lessons/load'
import { TOPICS as REGISTRY_TOPICS, getTopic, isBuiltTopic } from '../curriculum/registry'
import { getTopicRuntime } from '../curriculum/topic-runtime'
import {
  TOPIC_PAGES,
  buildLearningUnits,
  buildPracticeUnits,
} from '../curriculum/topic'
import { countUnitsDone, useQuizProgress } from '../progress'

import './Index.css'

const levels = TOPIC_PAGES.filter((page) => page !== 'practice')
const levelNames = { l1: 'Understand', l2: 'Trace', l3: 'Diagnose', l4: 'Defend' }

export interface TopicEntry {
  slug: string
  title: string
  order: number
  built: boolean
  /** Curriculum order of the prerequisite topic; 0 when there is none. */
  needs: number
}

/** All twenty curriculum topics in order. Built topics link to their
 *  five-page screens; the rest render gray until they ship. */
export const TOPICS: TopicEntry[] = [...REGISTRY_TOPICS]
  .sort((a, b) => a.order - b.order)
  .map((t) => {
    const first = t.prerequisites[0]
    return {
      slug: t.slug,
      title: t.title,
      order: t.order,
      built: isBuiltTopic(t.slug),
      needs: first === undefined ? 0 : (getTopic(first)?.order ?? 0),
    }
  })

function percent(ids: string[]): number {
  return ids.length === 0 ? 0 : Math.floor(100 * countUnitsDone(ids) / ids.length)
}

// Practice contributes to the topic ring only. Each step uses its own unit count.
function topicProgress(slug: string) {
  const runtime = getTopicRuntime(slug)
  const lesson = getLesson(slug)
  if (!runtime || !lesson) return { total: 0, steps: [] }
  const { learning } = buildLearningUnits(lesson)
  const steps = levels.map((page) => {
    const ids = learning.filter((unit) => unit.page === page).map((unit) => runtime.unitId(page, unit.id))
    return { page, ids, value: percent(ids) }
  })
  const practice = buildPracticeUnits(runtime.exercises).units.map((unit) => runtime.unitId(unit.page, unit.id))
  return { total: percent([...steps.flatMap((step) => step.ids), ...practice]), steps }
}

export function blendedPercent(slug: string): number {
  return topicProgress(slug).total
}

/** Blended RAII curriculum completion (0–100): based on the current authored units. */
export function raiiBlendedPercent(): number {
  return blendedPercent('raii')
}

/** Blended reading-primer curriculum completion (0–100): based on the current authored units. */
export function primerBlendedPercent(): number {
  return blendedPercent('reading-primer')
}

/** Blended control-flow curriculum completion (0–100): based on the current authored units. */
export function controlFlowBlendedPercent(): number {
  return blendedPercent('control-flow')
}

/** Blended functions curriculum completion (0–100): based on the current authored units. */
export function functionsBlendedPercent(): number {
  return blendedPercent('functions')
}

/** Blended headers curriculum completion (0–100): based on the current authored units. */
export function headersBlendedPercent(): number {
  return blendedPercent('headers')
}

function TopicLink({ slug, title, order, built, needs }: TopicEntry): React.JSX.Element {
  if (!built) {
    return (
      <div
        aria-disabled="true"
        className="block min-h-[44px] rounded-[var(--radius)] border border-line bg-raised p-4 opacity-60"
      >
        {title}
        <span className="mt-1 block text-sm text-mid">
          Topic {order} of {TOPICS.length} · Coming soon{needs > 0 ? ` · After Topic ${needs}` : ''}
        </span>
      </div>
    )
  }
  const { total, steps } = topicProgress(slug)
  const number = String(order).padStart(2, '0')
  const detail = steps.map(({ page, value }) => `${page.toUpperCase()} ${value}%`).join(', ')
  return (
    <Link
      to={`/t/${slug}/l1`}
      className="course-topic"
      aria-label={`Topic ${number}. ${title}`}
      aria-describedby={`${slug}-progress`}
    >
      <span id={`${slug}-progress`} className="sr-only">{total}% complete. {detail}.</span>
      <span className="topic-ring" aria-hidden="true" data-progress={total}>
        <svg aria-hidden="true" viewBox="0 0 64 64" fill="none" strokeWidth="3">
          <circle cx="32" cy="32" r="30" stroke="var(--track)" />
          <circle cx="32" cy="32" r="30" stroke="var(--accent)" pathLength="100"
            strokeLinecap={total > 0 ? 'round' : 'butt'} strokeDasharray={`${total} 100`} transform="rotate(-90 32 32)" />
        </svg>
        <span>{number}</span>
        <small>{total}%</small>
      </span>
      <span className="topic-title">{title}</span>
      <span className="topic-steps" aria-hidden="true">
        {steps.map(({ page, value }) => (
          <span key={page} className="topic-step" title={`${levelNames[page]} · ${value}% complete`}>
            <span className="step-meter">
              <span className="step-fill" style={{ height: `${value}%` }} />
            </span>
            <span>{page.toUpperCase()}</span>
          </span>
        ))}
      </span>
    </Link>
  )
}

export default function Index(): React.JSX.Element {
  useQuizProgress()
  return (
    <section aria-labelledby="index-heading">
      <div className="course-intro">
        <h1 id="index-heading">Learn <span className="text-accent">C++ OOPs</span>,<br /> one topic at a time</h1>
        <p>Explore {TOPICS.length} topics in order or start anywhere. Rings show overall progress, including practice. Steps show progress by level.</p>
      </div>
      <div className="course-key">
        {levels.map((page) => (
          <span key={page}><span className="font-mono text-accent">{page.toUpperCase()}</span> {levelNames[page]}</span>
        ))}
      </div>
      {TOPICS.length === 0 ? (
        <p className="mt-8 rounded-[var(--radius)] border border-line bg-raised p-6 text-mid">
          No topics yet — lessons are on the way. Check back after the first
          content batch lands.
        </p>
      ) : (
        <ol className="course-path">
          {TOPICS.map((t) => (
            <li key={t.slug}>
              <TopicLink {...t} />
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
