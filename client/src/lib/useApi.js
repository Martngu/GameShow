import { useCallback, useState } from 'react';

/** Runs API calls and turns a missing login into a login prompt. */
export function useApi() {
  const [error, setError] = useState('');
  const [needsPin, setNeedsPin] = useState(false);
  const [version, setVersion] = useState(0);
  const run = useCallback(async (call) => {
    try {
      setError('');
      return await call();
    } catch (problem) {
      setError(problem.message);
      if (problem.pinRequired) setNeedsPin(true);
      return undefined;
    }
  }, []);
  const submitPin = useCallback(() => {
    setNeedsPin(false);
    setVersion((v) => v + 1);
  }, []);
  return { run, error, needsPin, submitPin, version };
}
