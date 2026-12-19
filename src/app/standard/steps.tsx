"use client"

import { useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from "react"
import s from "./standard.module.css"

export function Steps({ steps, busy, finish, clear, submit, restart }: {
  restart?: Ref<() => void>
  steps: { title: string; fields: ReactNode }[]
  busy: boolean
  finish: string
  clear: () => void
  submit: (data: FormData) => void
}) {
  const [index, setIndex] = useState(0)
  const heading = useRef<HTMLHeadingElement>(null)
  const last = index === steps.length - 1
  function move(next: number) {
    clear()
    setIndex(next)
    requestAnimationFrame(() => {
      heading.current?.focus({preventScroll:true})
      heading.current?.scrollIntoView({block:"start"})
    })
  }
  useImperativeHandle(restart, () => () => move(0))
  return <form onChange={clear} onSubmit={event => {
    event.preventDefault()
    if (busy) return
    if (last) submit(new FormData(event.currentTarget))
    else move(index + 1)
  }}>
    <h3 ref={heading} tabIndex={-1} className={s.stepTitle}>
      <span>Step {index + 1} of {steps.length}</span>{steps[index]?.title}
    </h3>
    {steps.map(({title, fields}, i) =>
      <fieldset key={title} disabled={busy || i > index} hidden={i !== index} className={s.questions} aria-label={title}>
        {fields}
      </fieldset>)}
    <div className={s.links}>
      {index > 0 && <button type="button" className={s.secondary} disabled={busy} onClick={() => move(index - 1)}>Back</button>}
      <button type="submit" disabled={busy}>{last ? finish : "Continue"}</button>
    </div>
  </form>
}

export function RevealLinks() {
  useEffect(() => {
    function reveal() {
      const target = document.getElementById(location.hash.slice(1))
      if (!target) return
      let parent = target.closest("details")
      if (!parent) return
      while (parent) {
        parent.open = true
        parent = parent.parentElement?.closest("details") ?? null
      }
      const heading = target.previousElementSibling
      const start = heading?.tagName === "SUMMARY" ? heading : target
      start.scrollIntoView({block:"start"})
    }
    reveal()
    window.addEventListener("hashchange", reveal)
    return () => window.removeEventListener("hashchange", reveal)
  }, [])
  return null
}
