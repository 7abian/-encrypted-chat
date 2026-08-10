import type { DecryptedMessage } from '../crypto/session'

function formatTime(ts: number): string {
  const d = new Date(ts)
  return d.getHours().toString().padStart(2, '0') + ':' +
         d.getMinutes().toString().padStart(2, '0')
}

export function MessageBubble({ msg }: { msg: DecryptedMessage }) {
  return (
    <div className={`mb-2 flex ${msg.from === 'me' ? 'justify-end' : 'justify-start'}`}>
      <div className={`max-w-[75%] flex flex-col ${
        msg.from === 'me' ? 'items-end' : 'items-start'
      }`}>
        <div
          className={`rounded-2xl px-4 py-2 text-sm ${
            msg.from === 'me'
              ? 'bg-indigo-600 text-white rounded-br-md'
              : 'bg-gray-100 text-gray-800 rounded-bl-md'
          }`}
        >
          {msg.text}
        </div>
        {msg.timestamp && (
          <span className={`mt-1 text-[10px] text-gray-400 ${
            msg.from === 'me' ? 'text-right' : 'text-left'
          }`}>
            {formatTime(msg.timestamp)}
          </span>
        )}
      </div>
    </div>
  )
}
