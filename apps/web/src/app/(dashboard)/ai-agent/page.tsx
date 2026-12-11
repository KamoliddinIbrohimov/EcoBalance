import { redirect } from 'next/navigation';

/** AI agent endi «PedResearch Lab chat»dagi AI yordamchi ichida. */
export default function AiAgentPage() {
  redirect('/chat?chat=ai');
}
