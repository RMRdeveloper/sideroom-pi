import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { appendPersonaPrompt } from './prompt.ts';

export default function registerPersona(pi: ExtensionAPI): void {
  pi.on('before_agent_start', (event) => {
    const systemPrompt = appendPersonaPrompt(event.systemPrompt);
    if (systemPrompt === event.systemPrompt) {
      return;
    }
    return { systemPrompt };
  });
}
