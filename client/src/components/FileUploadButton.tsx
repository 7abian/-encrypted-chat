import { useRef, useState } from 'react'
import { MAX_FILE_SIZE, formatFileSize } from '../file/transfer'

interface Props {
  onFileSelect: (file: File) => void
  disabled: boolean
}

export function FileUploadButton({ onFileSelect, disabled }: Props) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')

  const handleClick = () => {
    inputRef.current?.click()
  }

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setError('')

    if (file.size > MAX_FILE_SIZE) {
      setError(`文件过大，最大 ${formatFileSize(MAX_FILE_SIZE)}`)
      return
    }

    onFileSelect(file)
    if (inputRef.current) inputRef.current.value = ''
  }

  return (
    <div className="relative">
      <input
        ref={inputRef}
        type="file"
        className="hidden"
        onChange={handleChange}
        accept="image/*,.pdf,.doc,.docx,.txt,.zip,.rar"
      />
      <button
        onClick={handleClick}
        disabled={disabled}
        className="flex items-center justify-center rounded-lg border border-gray-200 px-3 py-2 text-gray-500 transition hover:bg-gray-50 hover:text-indigo-600 disabled:opacity-40 disabled:hover:bg-transparent"
        title="发送文件"
      >
        <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M18.375 12.739l-7.693 7.693a4.5 4.5 0 01-6.364-6.364l10.94-10.94A3 3 0 1119.5 7.372L8.552 18.32m.009-.01l-.01.01m5.699-9.941l-7.81 7.81a1.5 1.5 0 002.112 2.13" />
        </svg>
      </button>
      {error && (
        <div className="absolute bottom-full left-0 mb-2 whitespace-nowrap rounded-lg bg-red-50 px-3 py-1 text-xs text-red-600">
          {error}
        </div>
      )}
    </div>
  )
}
