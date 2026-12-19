/**
 * Opens the browser file picker without rendered markup. Resolves with the chosen files, or an empty array
 * when the picker is cancelled (where the browser reports it) or there is no document.
 */
export function pickFiles(accept: string, multiple = false): Promise<File[]> {
  if (typeof document === 'undefined') return Promise.resolve([])
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.multiple = multiple
    input.hidden = true

    const done = () => {
      input.remove()
      resolve(Array.from(input.files ?? []))
    }
    input.addEventListener('change', done, { once: true })
    input.addEventListener('cancel', done, { once: true })

    document.body.appendChild(input)
    input.click()
  })
}
