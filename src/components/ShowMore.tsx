// Long lists draw a page at a time, so phones aren't asked to lay out thousands of rows at once.
import { useEffect, useState } from 'react';

export const PAGE = 50;

/** How many rows to show; back to one page whenever `reset` changes (other filters, another sort). */
export function usePaged(reset: string) {
  const [n, setN] = useState(PAGE);
  useEffect(() => setN(PAGE), [reset]);
  return { n, more: () => setN((x) => x + PAGE) };
}

export function ShowMore({ shown, total, onMore }: { shown: number; total: number; onMore: () => void }) {
  if (shown >= total) return null;
  return (
    <div className="show-more">
      <button type="button" className="btn" onClick={onMore}>
        Show {Math.min(PAGE, total - shown)} more
      </button>
      <span className="faint small num">
        {shown} of {total}
      </span>
    </div>
  );
}
