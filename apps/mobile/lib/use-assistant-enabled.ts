import { useEffect, useState } from 'react';
import { ASSISTANT_PATHS, type AssistantAccessDto } from '@barbercue/shared';
import { apiFetch } from './api';

/** Menu lines for the FastQue Assistant show only while the server has it switched on for this user (ASSISTANT_MODE). */
export function useAssistantEnabled(): boolean {
  const [enabled, setEnabled] = useState(false);
  useEffect(() => {
    let active = true;
    // The async wrapper also turns a call that throws at once into "off".
    void (async () => {
      const on = await apiFetch<AssistantAccessDto>(`${ASSISTANT_PATHS.assistant}/${ASSISTANT_PATHS.access}`)
        .then((access) => access?.enabled === true);
      if (active) setEnabled(on);
    })().catch(() => { if (active) setEnabled(false); });
    return () => { active = false; };
  }, []);
  return enabled;
}
