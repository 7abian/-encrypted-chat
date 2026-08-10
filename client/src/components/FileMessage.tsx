import { isImageType, formatFileSize, type FileTransferProgress } from '../file/transfer'

interface Props {
  progress: FileTransferProgress
  from: 'me' | 'peer'
}

export function FileMessage({ progress, from }: Props) {
  const isMine = from === 'me'
  const isImage = isImageType(progress.mimeType)
  const isComplete = progress.status === 'complete'
  const isReceiving = progress.status === 'receiving'
  const isError = progress.status === 'error'

  const percent = progress.totalChunks > 0
    ? Math.round((progress.receivedChunks / progress.totalChunks) * 100)
    : 0

  return (
    <div className={`my-1 flex ${isMine ? 'justify-end' : 'justify-start'}`}>
      <div
        className={`file-msg-bubble max-w-[75%] rounded-2xl px-4 py-2 text-sm ${
          isMine
            ? 'rounded-br-md bg-indigo-600 text-white'
            : 'rounded-bl-md bg-gray-100 text-gray-800'
        }`}
      >
        {isComplete && isImage && progress.url && (
          <a href={progress.url} target="_blank" rel="noreferrer" className="block">
            <img
              src={progress.url}
              alt={progress.name}
              className="max-h-60 max-w-full rounded-lg object-contain"
            />
          </a>
        )}

        {isComplete && !isImage && progress.url && (
          <a
            href={progress.url}
            download={progress.name}
            className={`flex items-center gap-2 ${isMine ? 'text-white' : 'text-indigo-600'}`}
          >
            <svg className="h-5 w-5 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m.75 12l3 3m0 0l3-3m-3 3v-6m-1.5-9H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z" />
            </svg>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{progress.name}</p>
              <p className={`text-xs ${isMine ? 'text-white/70' : 'text-gray-400'}`}>{formatFileSize(progress.size)}</p>
            </div>
          </a>
        )}

        {isReceiving && (
          <div className="min-w-[160px]">
            <div className="flex items-center gap-2">
              <svg className="h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
              </svg>
              <span className="text-xs">{progress.name}</span>
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-black/10">
              <div
                className={`h-full rounded-full transition-all ${isMine ? 'bg-white/70' : 'bg-indigo-500'}`}
                style={{ width: `${percent}%` }}
              />
            </div>
            <p className={`mt-1 text-xs ${isMine ? 'text-white/60' : 'text-gray-400'}`}>
              {percent}% — {formatFileSize(progress.size)}
            </p>
          </div>
        )}

        {isError && (
          <div className="flex items-center gap-2 text-xs text-red-400">
            <span>文件接收失败: {progress.name}</span>
          </div>
        )}
      </div>
    </div>
  )
}
