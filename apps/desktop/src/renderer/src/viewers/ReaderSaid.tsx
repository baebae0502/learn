import { useEffect, useState } from 'react';
import { useReaderScope } from './readerScope';

/**
 * A reader's polite live region (the PDF's `pdf-said`, the video's and the audio's `video-said`): what `scope.say` is told — the keyboard's pick, a
 * mark made, a check question's fold — is said once. An alternating tail lets the same words be said twice in a row.
 */
export function ReaderSaid({ testId }: { testId: string }) {
  const scope = useReaderScope();
  const [said, setSaid] = useState('');
  useEffect(() => {
    let flip = false;
    scope.say.current = (text) => setSaid(text + ((flip = !flip) ? '' : ' '));
    return () => {
      scope.say.current = null;
    };
  }, [scope]);
  return (
    <div className="visually-hidden" role="status" aria-live="polite" data-testid={testId}>
      {said}
    </div>
  );
}
