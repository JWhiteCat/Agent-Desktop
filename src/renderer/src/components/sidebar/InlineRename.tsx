import { useEffect, useRef, useState } from 'react'

export function InlineRename({
  value,
  placeholder,
  onDone
}: {
  value: string
  placeholder?: string
  onDone: (v: string | null) => void
}) {
  const [text, setText] = useState(value)
  const ref = useRef<HTMLInputElement>(null)
  const doneRef = useRef(false)
  useEffect(() => {
    ref.current?.focus()
    ref.current?.select()
  }, [])
  const finish = (next: string | null) => {
    if (doneRef.current) return
    doneRef.current = true
    onDone(next)
  }
  return (
    <input
      ref={ref}
      className="inline-rename"
      value={text}
      placeholder={placeholder}
      onChange={(e) => setText(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onBlur={() => finish(text.trim() && text.trim() !== value ? text.trim() : null)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          finish(text.trim() && text.trim() !== value ? text.trim() : null)
        }
        if (e.key === 'Escape') {
          e.preventDefault()
          setText(value)
          finish(null)
        }
      }}
    />
  )
}
