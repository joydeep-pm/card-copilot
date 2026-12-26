import { useEffect, useState } from 'react';

const CONNECTIVITY_CHECK_URL = 'https://clients3.google.com/generate_204';

async function checkOnline(): Promise<boolean> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3500);
  try {
    const response = await fetch(CONNECTIVITY_CHECK_URL, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    return response.status >= 200 && response.status < 500;
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}

export function useOnlineStatus(pollMs: number = 20_000) {
  const [isOnline, setIsOnline] = useState(true);
  const [isChecking, setIsChecking] = useState(true);

  useEffect(() => {
    let mounted = true;

    const runCheck = async () => {
      const online = await checkOnline();
      if (!mounted) return;
      setIsOnline(online);
      setIsChecking(false);
    };

    runCheck();
    const interval = setInterval(runCheck, pollMs);

    return () => {
      mounted = false;
      clearInterval(interval);
    };
  }, [pollMs]);

  return { isOnline, isChecking };
}
