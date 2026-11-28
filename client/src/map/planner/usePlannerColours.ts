import { useEffect, useRef, useState } from 'react'
import { requestColours, saveColourCoefficient } from '../../booths/colourApi'
import type { ColourPriority } from '../../booths/colourApi'

export function invalidCoefficient(value: string) {
  const number = Number(value)
  return !value.trim() || !Number.isFinite(number) || (number !== 0 && (number < 0.01 || number > 1000))
}

export function usePlannerColours(userId?: string) {
  const [attempt, setAttempt] = useState(0)
  const [plannerColours, setPlannerColours] = useState<{ userId: string; colours: ColourPriority[]; error?: string } | null>(null)
  const [draft, setDraft] = useState<{ userId: string; values: ReadonlyMap<string, string> } | null>(null)
  const [saveErrors, setSaveErrors] = useState<{ userId: string; values: ReadonlyMap<string, string> } | null>(null)
  const saveScope = useRef<AbortSignal | null>(null)
  const saves = useRef(new Map<string, Promise<void>>())
  const colourConfig = plannerColours?.userId === userId ? plannerColours : null
  const drafts = draft?.userId === userId ? draft?.values : undefined

  useEffect(() => {
    const controller = new AbortController()
    saveScope.current = controller.signal
    return () => controller.abort()
  }, [userId])

  function persistCoefficient(owner: string, colour: string, coefficient: number) {
    const scope = saveScope.current
    const key = `${owner}:${colour}`
    async function save() {
      if (!scope || scope.aborted) return
      let error: string | undefined
      try {
        await saveColourCoefficient(colour, coefficient)
      } catch (reason) {
        console.error('Planner coefficient saving failed:', reason)
        error = reason instanceof Error ? reason.message : '颜色系数保存失败'
      }
      if (scope.aborted) return
      setSaveErrors(previous => {
        const values = new Map(previous?.userId === owner ? previous.values : [])
        if (error) values.set(colour, error)
        else values.delete(colour)
        return { userId: owner, values }
      })
    }
    const previous = saves.current.get(key)
    const pending = previous ? previous.then(save) : save()
    saves.current.set(key, pending)
    void pending.then(() => {
      if (saves.current.get(key) === pending) saves.current.delete(key)
    })
  }

  useEffect(() => {
    if (!userId) return
    const controller = new AbortController()
    void requestColours(controller.signal).then(entries => {
      if (!controller.signal.aborted) setPlannerColours({ userId, colours: entries })
    }).catch((reason: unknown) => {
      if (!controller.signal.aborted) {
        console.error('Planner colour preferences loading failed:', reason)
        setPlannerColours({ userId, colours: [], error: reason instanceof Error ? reason.message : '颜色配置加载失败' })
      }
    })
    return () => controller.abort()
  }, [userId, attempt])

  return {
    colourConfig, drafts, saveErrors, setDraft, persistCoefficient,
    retry: () => { setPlannerColours(null); setAttempt(value => value + 1) },
  }
}
