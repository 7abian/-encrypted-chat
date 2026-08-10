interface Props {
  safetyNumber: string
  label: string
  verified?: boolean
}

/** 安全号码显示为 4 列 × 3 行的十六进制网格 */
export function IdentityCard({ safetyNumber, label, verified }: Props) {
  const blocks = safetyNumber ? safetyNumber.split(' ') : Array(12).fill('----')
  const rows: string[][] = []
  for (let i = 0; i < 3; i++) {
    rows.push(blocks.slice(i * 4, i * 4 + 4))
  }

  return (
    <div className="rounded-xl border border-gray-200 bg-gray-50 p-3 sm:p-4 text-center shadow-sm">
      <div className="mb-2 text-xs font-medium uppercase tracking-wide text-gray-400">
        {label}
      </div>
      <div className="font-mono text-xs sm:text-sm leading-relaxed tracking-wider text-gray-700 identity-safety-number">
        {rows.map((row, ri) => (
          <div key={ri} className="flex justify-center gap-1 sm:gap-1.5">
            {row.map((block, bi) => (
              <span key={bi} className={block === '----' ? 'text-gray-300' : 'text-gray-800'}>
                {block}
              </span>
            ))}
          </div>
        ))}
      </div>
      {verified !== undefined && safetyNumber && (
        <div
          className={`mt-3 inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium ${
            verified
              ? 'bg-green-100 text-green-700'
              : 'bg-gray-200 text-gray-500'
          }`}
        >
          {verified ? '✓ 已验证' : '○ 未验证'}
        </div>
      )}
    </div>
  )
}
